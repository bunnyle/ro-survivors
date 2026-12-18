// Optional accelerators for the character's first trip. All combat sheets,
// terrain, and original texture files remain authoritative.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, readdir, mkdir, rm } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { paradeRoster, profilePortraits } from '../ro-survivors-frontend-2026-12-02/standalone-parade.js';
import { buildCharacterPreviews } from './build-character-previews.mjs';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Keep the first menu pack small. Other monster, NPC and pet portraits are
// discovered from the manifest, including future stages and sprite aliases.
const portraitIds = [
  'maya', 'maya_pet', 'andre', 'deniro', 'piere', 'soldier_andre', 'vitata', 'giearth', 'ant_egg',
  'mastering', 'golden_thief_bug', 'drake', 'kraken', 'eddga', 'moonlight',
  'high_orc', 'kobold_leader', 'goblin_king', 'osiris', 'orc_hero', 'baphomet',
  'dark_lord', 'doppelganger', 'timeholder', 'eclipse', 'toad', 'dragon_fly',
  'vocal', 'lunatic', 'fabre', 'drops', 'picky', 'roda_frog', 'condor',
  'savage_babe', 'creamy', 'hornet', 'mandragora', 'baby_desert_wolf', 'rocker', 'poring',
];

function lossless(file, crop = []) {
  return execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-m', '4', ...crop, file, '-o', '-'],
    { maxBuffer: 16 * 1024 * 1024 });
}

async function buildParade(assets, manifest) {
  const out = path.join(assets, 'parade');
  await mkdir(out, {recursive:true});
  for (const id of new Set([...paradeRoster.map(m => m.id), ...profilePortraits])) {
    const file = path.join(assets, manifest.sprites[id]);
    const sheet = JSON.parse(await readFile(file));
    const frames = [], images = [], actions = {}, seen = new Map();
    let x = 0;
    function frame(n) {
      if (seen.has(n)) return seen.get(n);
      const [left, top, width, height, ...rest] = sheet.frames[n];
      const crop = [left, top, width, height].map(String);
      images.push(lossless(path.join(path.dirname(file), sheet.image), ['-crop', ...crop]).toString('base64'));
      const index = frames.push([x, 0, width, height, ...rest]) - 1;
      seen.set(n, index);
      x += width;
      return index;
    }
    if (id === 'poring' || !profilePortraits.includes(id)) {
      const walk = sheet.actions.walk ?? sheet.actions.idle;
      const direction = id === 'poring' ? 0 : 6 % walk.dirs.length;
      actions.walk = { delay: walk.delay, dirs: [walk.dirs[direction].map(frame)] };
    }
    if (profilePortraits.includes(id)) {
      const area = n => sheet.frames[n][2] * sheet.frames[n][3];
      const idle = sheet.actions.idle.dirs[0].reduce((a,b) => area(b) > area(a) ? b : a);
      actions.idle = { dirs: [[frame(idle)]] };
    }
    await writeFile(path.join(out, id + '.json'), JSON.stringify({ frames, actions, images }) + '\n');
  }
}

export async function buildEntryMedia(game) {
  const assets = path.join(game,'assets');
  const manifest = JSON.parse(await readFile(path.join(assets, 'manifest.json')));
  await buildParade(assets, manifest);
  const out = path.join(assets, 'packs');
  await mkdir(out,{recursive:true});
  const keep = new Set();
  const data = { portraits: null, maps: {} };
  async function emit(type, entries) {
    const bytes = gzipSync(JSON.stringify(entries), { level: 9 });
    const sha256 = sha(bytes), name = `entry-${type}-${sha256.slice(0,16)}.bin`;
    await writeFile(path.join(out,name),bytes);
    keep.add(name);
    return {file:'packs/'+name, sha256, keys:Object.keys(entries)};
  }

  async function chunks(type, entries) {
    const packs = [];
    let batch = {}, size = 0;
    for (const [key, value] of Object.entries(entries)) {
      if (size && size + value.length > 176 * 1024) {
        packs.push(await emit(type, batch));
        batch = {};
        size = 0;
      }
      batch[key] = value;
      size += value.length;
    }
    if (size) packs.push(await emit(type, batch));
    return packs;
  }

  const portraits = {}, other = {};
  for (const id of Object.keys(manifest.sprites).sort()) {
    if (/^(fx|ui|chest)_/.test(id)) continue;
    const file = path.join(assets,manifest.sprites[id]);
    const { actions, frames, image } = JSON.parse(await readFile(file));
    const index = (actions.idle ?? Object.values(actions)[0]).dirs[0][0];
    const crop = frames[index].slice(0,4).map(String);
    const group = portraitIds.includes(id) ? portraits : other;
    group[id] = lossless(path.join(path.dirname(file),image),['-crop',...crop]).toString('base64');
  }
  data.portraits = await emit('faces',portraits);
  data.morePortraits = await chunks('faces',other);

  // Item icons are already small, and some items share the same icon.
  // Keep the original PNG bytes so combat can reuse them without a second pack.
  const items = {};
  for (const icon of new Set(Object.values(manifest.items).map(item => item.icon))) {
    items[icon] = (await readFile(path.join(assets,icon))).toString('base64');
  }
  const cards = {};
  for (const { image } of Object.values(manifest.cards)) {
    cards[image] = execFileSync('cwebp', ['-quiet','-resize','96','128','-q','84',
      path.join(assets,image),'-o','-']).toString('base64');
  }
  // The two special dungeon tabs can open before the larger catalogs arrive.
  const rewards = {};
  for (const key of ['items/9009.png','items/2234.png','items/2235.png','items/2615.png','cards/4146.png','cards/4147.png']) {
    const source = key.startsWith('items/') ? items : cards;
    if (!source[key]) throw Error("Missing special dungeon preview: " + key);
    rewards[key] = source[key];
    delete source[key];
  }
  data.rewards = await emit('rewards',rewards);
  data.items = await emit('items',items);
  data.cards = await chunks('cards',cards);
  // The default expedition and both special dungeon tabs use just these
  // two backgrounds. Keep their original aspect ratios for narrow screens.
  const banners = {};
  for (const key of ['stages/prontera.jpg','stages/ant_hell.jpg']) {
    banners[key] = execFileSync('cwebp', ['-quiet','-resize','800','0','-q','70',
      path.join(assets,key),'-o','-']).toString('base64');
  }
  data.banners = await emit('banners',banners);
  data.selection = await buildCharacterPreviews(assets,emit);
  for (const id of ['prontera_plaza','prt_fild08']) {
    const dir = path.dirname(path.join(assets,manifest.maps[id]));
    const map = JSON.parse(await readFile(path.join(dir,'map.json')));
    const info = JSON.parse(await readFile(path.join(dir,map.models)));
    const files = [map.atlas,map.light,map.shadow,...info.textures,
      ...Array.from({length:info.water?.frames??0},(_,i)=>'water/w'+i+'.jpg')];
    const list = data.maps[id] = [];
    let size = 0, chunk = {};
    async function flush() {
      if (!size) return;
      list.push(await emit(id,chunk));
      size = 0; chunk = {};
    }
    let input = 0, output = 0;
    for (const file of new Set(files)) {
      const image = path.join(dir,file), source = await readFile(image);
      const webp = file.endsWith('.png') ? lossless(image) : null;
      const best = webp && webp.length < source.length ? webp : source;
      // Don't wrap a large original that the browser can request directly.
      if (source === best && source.length > 128 * 1024) continue;
      if (size + best.length > 380 * 1024) await flush();
      chunk[file] = (best === webp ? 'webp' : file.endsWith('.jpg') ? 'jpeg' : 'png') + ':' + best.toString('base64');
      size += best.length; input += source.length; output += best.length;
    }
    await flush();
    console.log(id, input, output, list.length);
  }
  for (const file of await readdir(out)) {
    if (/^entry-[a-z0-9_]+-[0-9a-f]{16}\.bin$/.test(file) && !keep.has(file)) await rm(path.join(out,file));
  }
  return data;
}
