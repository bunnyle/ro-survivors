import { createEntryMedia } from "./standalone-entry-media.js";
import { fetchAsset } from "./standalone-asset-timeout.js";

// Only these HUD / pickup icons are used by the renderer. DOM images retain
// their original URLs and the browser fetches them as they become visible.
export const battleIcons = Object.freeze([
  "gem_blue", "gem_yellow", "gem_red", "meat", "card", "jewel_g", "crit_burst",
]);
export const eagerSheet = id => /^(ui|npc|chest)_/.test(id);

async function hash(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, "0")).join("");
}

async function forEachLimited(items, limit, run) {
  // Stop scheduling on failure, then drain started work before permitting a retry.
  let next = 0;
  const worker = async () => {
    try {
      while (next < items.length) await run(items[next++]);
    } catch (error) {
      next = items.length;
      throw error;
    }
  };
  const results = await Promise.allSettled(Array.from({ length: Math.min(limit, items.length) }, worker));
  const failure = results.find(result => result.status === "rejected");
  if (failure) throw failure.reason;
}

function reader(fetcher, timeout) {
  return async (url, cache = "default") => {
    const response = await fetchAsset(fetcher, url, { cache, priority: "high" }, timeout);
    if (!response.ok) throw Error(`Startup asset HTTP ${response.status}`);
    return response;
  };
}

async function unpack(pack, assets, get, compressed) {
  const pattern = compressed ? /^packs\/startup-[a-f0-9]{16}\.bin$/ : /^packs\/startup-[a-f0-9]{16}\.json$/;
  if (!pattern.test(pack.file)) throw Error("Invalid startup pack");
  if (compressed && pack.file !== `packs/startup-${pack.sha256.slice(0, 16)}.bin`) throw Error("Invalid pack hash");
  const bytes = await (await get(new URL(pack.file, assets))).arrayBuffer();
  if (await hash(bytes) !== pack.sha256) throw Error("Startup pack content mismatch");
  const body = new Response(bytes);
  return compressed ? new Response(body.body.pipeThrough(new DecompressionStream("gzip"))).json() : body.json();
}

// Both generations of the index are supported during a rolling deployment.
// A bad pack is discarded as a unit. The original files remain authoritative.
export async function loadStartupAssets(manifest, {
  base = document.baseURI, fetcher = fetch, maxConcurrent = 4, timeout = 90000,
  phase = "startup", index, verified,
} = {}) {
  const assets = new URL("assets/", base);
  const get = reader(fetcher, timeout);
  const entries = new Map();
  try {
    // An explicitly supplied null is a broken response, not a request to refetch.
    if (index === undefined) index = await (await get(new URL("startup-packs.json", assets))).json();
    if (!index || typeof index !== "object") throw Error("Invalid startup pack index");
    const compressed = index.version === 2;
    const group = compressed ? index[phase] : index;
    if ((!compressed && index.version !== 1) ||
        !Array.isArray(group?.packs) || group.packs.length > 32 ||
        !Number.isSafeInteger(group.entries) || group.entries < 0 ||
        index.manifestHash !== await hash(new TextEncoder().encode(JSON.stringify(manifest)))) {
      throw Error("Startup pack manifest mismatch");
    }
    if (compressed && typeof DecompressionStream === "undefined") throw Error("gzip unavailable");
    let failed = 0;
    await forEachLimited(group.packs, Math.max(1, Math.min(8, Math.floor(maxConcurrent) || 1)), async pack => {
      try {
        const data = verified?.get(pack) ?? await unpack(pack, assets, get, compressed);
        const batch = Object.entries(data).map(([file, value]) => {
          const url = new URL(file, assets).href;
          if (!/^[\w./-]+$/.test(file) || file.split("/").some(s => !s || s === "." || s === "..") ||
              entries.has(url) || !(file.endsWith(".json") ? value?.json && typeof value.json === "object" :
                file.endsWith(".png") && value?.type === "image/png" && typeof value.base64 === "string")) {
            throw Error("Invalid startup entry");
          }
          return [url, value];
        });
        if (entries.size + batch.length > group.entries) throw Error("Invalid startup pack count");
        for (const [url, value] of batch) entries.set(url, value);
        verified?.set(pack, data);
      } catch { failed++; }
    });
    if (failed || entries.size !== group.entries) {
      console.warn("[startup assets] Keeping verified packs; unavailable files use original URLs:", failed);
    }
  } catch (error) {
    console.warn("[startup assets] Using bounded original-file downloads:", error.name);
  }
  const entry = url => entries.get(new URL(url, base).href);
  return {
    image(url) {
      const value = entry(url);
      return value?.type === "image/png" ? `data:image/png;base64,${value.base64}` : url;
    },
    json: async url => entry(url)?.json ?? (await get(new URL(url, base))).json(),
    packed: entries.size,
  };
}

// The adapter supplies only renderer primitives. Scene transitions share one
// in-flight battle load. Failed loads can be retried without reloading the page.
export async function prepareAssets(scene, { manifestUrl, loadTexture, createSheet, progress,
  base = document.baseURI, fetcher = fetch }) {
  const get = reader(fetcher, 30000);
  const [manifest, index] = await Promise.all([
    get(new URL(manifestUrl, base), "no-cache").then(response => response.json()),
    get(new URL("assets/startup-packs.json", base), "no-cache").then(response => response.json()).catch(() => ({})),
  ]);
  scene.manifest = manifest;
  for (const name of ["icons", "sounds", "bgm"]) {
    for (const [id, file] of Object.entries(manifest[name])) scene[name].set(id, "assets/" + file);
  }
  const catalog = await loadStartupAssets(manifest, { base, fetcher, index });
  scene.entryMedia = catalog.packed && index?.version === 2
    ? createEntryMedia(index.media, base, fetcher) : null;
  scene.silentMaps = new Set(catalog.packed && index?.version === 2 && Array.isArray(index.silentMaps)
    ? index.silentMaps : []);
  const sprites = Object.entries(manifest.sprites);
  let completed = 0;
  await forEachLimited(sprites, 8, async ([id, file]) => {
    const path = "assets/" + file;
    const data = await catalog.json(path);
    const url = path.slice(0, path.lastIndexOf("/") + 1) + data.image;
    const source = eagerSheet(id) ? await loadTexture(catalog.image(url)) : url;
    scene.sheets.set(id, createSheet(id, source, data));
    progress?.(++completed / sprites.length);
  });

  // Only start battle preparation at launch. The item icon pack may already
  // be available from the plaza, or still in flight on a quick departure.
  const legacy = index?.version === 1 ? catalog : null;
  const verified = new Map();
  let pending, battleCatalog;
  const battleAssets = () => {
    if (legacy) return Promise.resolve(legacy);
    if (!battleCatalog) {
      battleCatalog = loadStartupAssets(manifest, { base, fetcher, index, phase: "battle", verified });
    }
    return battleCatalog;
  };
  return () => pending ??= prepareBattle(scene, loadTexture, battleAssets()).then(() => {
    verified.clear();
    battleCatalog = null;
  }).catch(error => {
    battleCatalog = null;
    pending = null;
    throw error;
  });
}

async function prepareBattle(scene, loadTexture, assets) {
  const manifest = scene.manifest;
  const [catalog] = await Promise.all([assets, scene.entryMedia?.loadItems()]);
  const textures = [
    ...battleIcons.map(id => [scene.iconTextures, id, manifest.icons[id]]),
    ...Object.entries(manifest.items ?? {}).map(([id, item]) => [scene.itemTextures, Number(id), item.icon]),
    ...Object.entries(manifest.fxTextures ?? {}).map(([id, file]) => [scene.fxTextures, id, file]),
  ];
  await forEachLimited(textures, 8, async ([target, id, file]) => {
    if (target.has(id)) return;
    const url = "assets/" + file;
    const source = scene.entryMedia?.thumbnail(url) ?? url;
    const texture = await loadTexture(source === url ? catalog.image(url) : source);
    if (target !== scene.fxTextures) texture.source.scaleMode = "nearest";
    target.set(id, texture);
  });
  await forEachLimited(Object.entries(manifest.str ?? {}), 8, async ([id, file]) => {
    const url = "assets/" + file;
    const folder = url.slice(0, url.lastIndexOf("/") + 1);
    const { fps, layers } = await catalog.json(url);
    scene.strs.set(id, {
      data: { fps, layers: layers.map(layer => ({ keys: layer.keys, frames: layer.tex.length, tex: [] })), ready: false },
      urls: layers.map(layer => layer.tex.map(name => folder + name)),
      loading: null,
    });
  });
}
