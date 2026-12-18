import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  MIRROR_IMAGE, MIRROR_IMAGE_EFFECTS, mirrorImageDesc, mirrorImageStats, decoyFor, decoyPayload,
  castMirrorImage, castMarionetteOnDodge, syncRemoteDecoy,
} from "../ro-survivors-frontend-2026-12-02/standalone-mirror-image.js";
import { validateBattleData } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const linker = readFileSync(new URL("build/soul_linker-JI7_ZzFw.js", root), "utf8");
const main = readFileSync(new URL("build/main-B5fPZH1M.js", root), "utf8");

const enemy = (extra = {}) => ({ x: 0, y: 0, dead: false, def: { boss: false }, ...extra });

function fakeClone() {
  const clone = {
    x: 0, y: 0, facingX: 0, facingY: 1, updates: 0, destroyed: false,
    sprite: { alpha: 1, tint: 0xffffff },
    view: { destroy() { clone.destroyed = true; } },
    update() { clone.updates++; },
  };
  return clone;
}

function fakeDeps() {
  const deps = { clones: [], puffs: 0, view: () => ({}), puff() { deps.puffs++; } };
  deps.makeClone = () => { const c = fakeClone(); deps.clones.push(c); return c; };
  return deps;
}

function fakeWorld({ near = true } = {}) {
  const world = {
    fx: [], added: [],
    player: { x: 100, y: 100, facingX: 1, facingY: 0, dead: false, casts: 0, mirrorDecoy: null, cast() { this.casts++; } },
    time: 0, stats: { maxHp: 200, ext: {} },
    entityLayer: { addChild: v => world.added.push(v) },
    nearestEnemy: () => (near ? enemy() : null),
    addFx: f => world.fx.push(f),
  };
  return world;
}

const skill = { eff: () => MIRROR_IMAGE.hp, dur: () => 1 };

test("Ninja learns Mirror Image from its Stealth tree, with its icon, effects and translations", () => {
  // Learned from the Stealth tree in Illusion's old cell, as 2nd jobs learn theirs; not drawn before that.
  assert.match(linker, /ninja:\["shuriken","kunai","huuma","flaming_petals","lightning_strike"\]/);
  assert.ok(linker.includes('P(2,3,"mirror",Ta("ninja","mirror_image")),'));
  assert.ok(!linker.includes('"illusion",se("Ilusión"'), "Illusion is gone; Mirror Image took its place");
  // Below it, three points lengthen the clone, then three more cut its cooldown; Tatami Gaeshi
  // moved one column left on its row.
  assert.ok(linker.includes('P(3,3,"mirror_time",wo("Clon persistente","nj_bunsinjyutsu","mirror_image",{duration:.15},t=>`Mirror Image dura un +${15*t}%.`),"mirror"),'));
  assert.ok(linker.includes('P(4,2,"tatami",se("Tatami Gaeshi","nj_tatamigaeshi",na(.02))),P(4,3,"mirror_cd",K(Na("Clon veloz","mirror_image",.08),"ko_meikyousisui"),"mirror_time"),'));
  assert.equal(linker.split('"Clon veloz":').length - 1, 4);
  assert.equal(linker.split('"Clon persistente":').length - 1, 4);
  assert.equal(linker.split('"Mirror Image dura un +{0}%.":').length - 1, 4);
  assert.match(linker, /Ye\("mirror_image","Mirror Image","nj_bunsinjyutsu",mirrorDesc\$/);
  assert.match(linker, /mirrorBuilders\$\(\{makeClone:p=>new cJ\(p\.def,p\.sprite\.sheets\)/);
  assert.ok(existsSync(new URL("assets/icons/nj_bunsinjyutsu.png", root)));
  assert.match(linker, /mirror_image:\["buff"\]/);
  assert.match(linker, /mirror_image:"buff"/);
  assert.match(linker, /mirror_image:MIRROR\$\.cooldown/);
  for (const name of ["分身術", "分身の術", "Imagen espejo", "Imagem Espelhada"]) assert.ok(linker.includes(`"Mirror Image":"${name}"`), name);
  const key = mirrorImageDesc(1).replace(/\d+(,\d+)?/g, "{#}");
  const keys = [...linker.matchAll(/"(Un clon ocupa tu lugar[^"]*)":"/g)].map(m => m[1].replace(/\{\d\}/g, "{#}"));
  assert.deepEqual(keys, [key, key, key, key], "one description per translated language");
  assert.equal(linker.split('"+{0} s y +{1}% de vida del clon.":').length - 1, 4);
  for (const e of MIRROR_IMAGE_EFFECTS) assert.equal(linker.split(`"${e.label}":`).length - 1, 4, e.label);
});

test("the battle chases, hits and shares the clone in place of the player", () => {
  assert.match(main, /e\.netTo=this\.coop\.midOf\(s\)\),mirrorDecoyFor\$\(e,s\)\?\?s\}/);
  assert.match(main, /v\?this\.hurtPlayer\(p\.damage,p\):b\.mirror&&!b\.remote&&b\.hit\(p\.damage\)/);
  assert.match(main, /const c=mirrorDecoyFor\$\(e,this\.player\)\?\?this\.player/);
  assert.match(main, /c\.mirror\?c\.hit\(e\.damage\):this\.hurtPlayer\(e\.damage,e\)/);
  assert.match(main, /\.\.\.mirrorPayload\$\(t\)\?\{dc:mirrorPayload\$\(t\)\}:\{\}/);
  assert.match(main, /s\.avatar\.push\(t\.x,t\.y,t\.f\),mirrorSync\$\(n,s\.avatar,t\.dc\)/);
});

test("each level lasts longer and gives the clone more life", () => {
  assert.deepEqual(mirrorImageStats(1, { maxHp: 200 }), { secs: 4, hp: 200 });
  assert.deepEqual(mirrorImageStats(6, { hp: 1.3, maxHp: 200, durationMult: 1.2 }), { secs: 6.5 * 1.2, hp: 460 });
  assert.equal(mirrorImageDesc(2), "+0,5 s y +20% de vida del clon.");
});

test("monsters go for the clone instead of whoever it stands in for, bosses excepted", () => {
  const player = { mirrorDecoy: null }, decoy = { x: 5, y: 5, dead: false };
  assert.equal(decoyFor(enemy(), player), null);
  player.mirrorDecoy = decoy;
  assert.equal(decoyFor(enemy(), player), decoy);
  assert.equal(decoyFor(enemy({ def: { boss: true } }), player), null);
  decoy.dead = true;
  assert.equal(decoyFor(enemy(), player), null);
  assert.equal(decoyFor(enemy(), null), null);
});

test("the clone takes the hits meant for the Ninja until its life runs out", () => {
  const world = fakeWorld(), deps = fakeDeps();
  assert.equal(castMirrorImage(world, 1, skill, deps), true);
  assert.equal(world.player.casts, 1);
  const fx = world.fx[0], decoy = world.player.mirrorDecoy, clone = deps.clones[0];
  assert.equal(decoy, fx.decoy);
  assert.equal(world.added[0], clone.view);
  assert.deepEqual([clone.x, clone.y], [100 - MIRROR_IMAGE.offset, 100], "the clone stands a step behind the Ninja");
  assert.deepEqual([clone.facingX, clone.facingY], [1, 0], "facing the same way");
  assert.equal(decoy.hp, 200);
  assert.deepEqual(decoyPayload(world.player), [Math.round(decoy.x), 100]);
  decoy.hit(150);
  assert.equal(fx.update(16), false);
  assert.equal(clone.sprite.tint, 0xffffff, "it flashes when hit");
  assert.equal(world.player.mirrorDecoy, decoy);
  decoy.hit(60);
  assert.equal(decoy.dead, true);
  assert.equal(world.player.mirrorDecoy, null, "monsters turn back to the Ninja");
  assert.equal(decoyPayload(world.player), undefined);
  assert.equal(fx.update(16), false);
  assert.equal(fx.update(MIRROR_IMAGE.fadeMs), true);
  assert.equal(clone.destroyed, true);
  assert.equal(deps.puffs, 2, "a puff when it appears and when it vanishes");
});

test("the clone also ends when its time is up or the Ninja falls", () => {
  const world = fakeWorld();
  castMirrorImage(world, 1, skill, fakeDeps());
  const fx = world.fx[0];
  assert.equal(fx.update(3900), false);
  assert.ok(world.player.mirrorDecoy);
  fx.update(200);
  assert.equal(world.player.mirrorDecoy, null);

  const world2 = fakeWorld();
  castMirrorImage(world2, 1, skill, fakeDeps());
  world2.player.dead = true;
  world2.fx[0].update(16);
  assert.equal(world2.player.mirrorDecoy, null);
});

test("no cast with no monster around or while a clone is still out", () => {
  assert.equal(castMirrorImage(fakeWorld({ near: false }), 1, skill, fakeDeps()), false);
  const world = fakeWorld();
  assert.equal(castMirrorImage(world, 1, skill, fakeDeps()), true);
  assert.equal(castMirrorImage(world, 1, skill, fakeDeps()), false);
  assert.equal(world.fx.length, 1);
});

test("Marionette triggers on a dodge, has full max HP and shares one 8 s cooldown across copies", () => {
  const world = fakeWorld({ near: false }), deps = fakeDeps();
  world.hp = 17;
  const dodge = () => castMarionetteOnDodge(world, deps);
  assert.equal(dodge(), false, "no card equipped");
  world.stats.ext.marionette = 2;
  assert.equal(dodge(), true);
  const clone = world.player.mirrorDecoy;
  assert.equal(clone.hp, world.stats.maxHp);
  assert.equal(clone.maxHp, world.stats.maxHp);
  assert.equal(decoyFor(enemy(), world.player), clone);
  assert.equal(decoyFor(enemy({ def: { boss: "mvp" } }), world.player), null);
  assert.ok(decoyPayload(world.player));
  world.time = 1.999;
  world.fx[0].update(1999);
  assert.equal(dodge(), false);
  assert.equal(world.player.mirrorDecoy, clone);
  world.time = 2;
  world.fx[0].update(1);
  assert.equal(world.player.mirrorDecoy, null);
  world.time = 7.999;
  assert.equal(dodge(), false);
  world.time = 8;
  world.stats.maxHp = 320;
  assert.equal(dodge(), true);
  assert.equal(world.player.mirrorDecoy.hp, 320);
  world.player.mirrorDecoy.hit(320);
  assert.equal(world.player.mirrorDecoy, null);
  assert.equal(dodge(), false, "early death does not reset cooldown");
  world.time = 16;
  world.player.dead = true;
  assert.equal(dodge(), false);
  assert.equal(deps.clones.length, 2);
});

test("Ninja and Marionette cannot replace or extend each other's clone", () => {
  const world = fakeWorld(), deps = fakeDeps();
  world.stats.ext.marionette = 1;
  const ninja = () => castMirrorImage(world, 6, skill, deps);
  const dodge = () => castMarionetteOnDodge(world, deps);
  assert.equal(ninja(), true);
  const first = world.player.mirrorDecoy;
  assert.equal(first.hp, 400);
  world.time = 6;
  world.fx[0].update(6000);
  assert.equal(dodge(), false);
  assert.equal(world.player.mirrorDecoy, first);
  assert.equal(deps.clones.length, 1);
  world.time = 6.5;
  world.fx[0].update(500);
  assert.equal(dodge(), true, "blocked dodge did not spend the card cooldown");
  const second = world.player.mirrorDecoy;
  assert.equal(second.hp, 200);
  assert.equal(ninja(), false);
  assert.equal(world.player.mirrorDecoy, second);
  assert.equal(deps.clones.length, 2);
  world.time = 8.5;
  world.fx[1].update(2000);
  assert.equal(ninja(), true, "the card's cooldown does not lock the Ninja skill");
  assert.equal(world.player.casts, 3);
});

test("a teammate's clone follows their position updates and is dropped when they stop", () => {
  const world = fakeWorld(), deps = fakeDeps();
  const avatar = { player: { facingX: 0, facingY: 1 }, mirrorDecoy: null };
  const decoy = syncRemoteDecoy(world, avatar, [300, 400], 1000, deps);
  assert.deepEqual([decoy.x, decoy.y, decoy.remote], [300, 400, true]);
  assert.equal(avatar.mirrorDecoy, decoy);
  assert.equal(decoyFor(enemy(), avatar), decoy, "the host steers monsters to it");
  assert.equal(decoyPayload(avatar), undefined, "a teammate's clone is not sent on again");
  assert.equal(syncRemoteDecoy(world, avatar, [300, 400], 1500, deps), decoy, "repeated updates keep the same clone");
  assert.equal(deps.clones.length, 1);
  const fx = world.fx[0];
  assert.equal(fx.update(16, 2000), false);
  // The next update without the clone drops it.
  assert.equal(syncRemoteDecoy(world, avatar, undefined, 2100, deps), null);
  assert.equal(avatar.mirrorDecoy, null);
  assert.equal(fx.update(16, 2100), false);
  assert.equal(fx.update(MIRROR_IMAGE.fadeMs, 2400), true);
  // Updates that stop altogether (a dropped connection) also drop it.
  const again = syncRemoteDecoy(world, avatar, [1, 2], 5000, deps);
  world.fx[1].update(16, 5000 + MIRROR_IMAGE.remoteStaleMs + 1);
  assert.equal(again.dead, true);
  assert.equal(avatar.mirrorDecoy, null);
  assert.equal(syncRemoteDecoy(world, avatar, ["x", 2], 9000, deps), null, "malformed updates are ignored");
});

test("the party protocol accepts a clone in a position update, and nothing malformed", () => {
  const me = { k: "me", x: 1, y: 2, f: 0, hp: 10, mhp: 20 };
  assert.equal(validateBattleData(me), true);
  assert.equal(validateBattleData({ ...me, dc: [300, 400] }), true);
  assert.equal(validateBattleData({ ...me, dc: [300] }), false);
  assert.equal(validateBattleData({ ...me, dc: [300, "x"] }), false);
  assert.equal(validateBattleData({ ...me, dc: [3e6, 0] }), false);
});
