import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createTownArea, sampleMotion, validateMotion, validateLook, cleanText, parsePeer, TOWN_VERSION, TOWN_MAP } from "../ro-survivors-frontend-2026-12-02/standalone-town-protocol.js";
import { terrainCameraBounds, cameraTargetForFootprint } from "../ro-survivors-frontend-2026-12-02/standalone-town-camera.js";

const openArea = () => createTownArea({ w: 16, h: 16, mask: new Uint8Array(256).fill(1) }, 10,
  { x0: 2, y0: 2, x1: 14, y1: 14 }, { x: 4, y: 4 });

test("town restricts the original collision map to one connected bounded region", () => {
  const mask = new Uint8Array(256).fill(1), original = mask.slice();
  for (let y = 0; y < 16; y++) mask[y * 16 + 8] = 0;
  const area = createTownArea({ w: 16, h: 16, mask }, 10, { x0: 2, y0: 2, x1: 14, y1: 14 }, { x: 4, y: 4 });
  assert.equal(area.contains(45, 45), true);
  assert.equal(area.contains(15, 45), false);
  assert.equal(area.contains(95, 45), false, "disconnected ground cannot become a spawn or destination");
  assert.equal(area.contains(area.nearest(10000, -10000).x, area.nearest(10000, -10000).y), true);
  assert.equal(mask[4 * 16 + 2], original[4 * 16 + 2], "source map must remain available to single-player mode");
});

test("remote movement cannot cross bounds, water, or accept malformed coordinates", () => {
  const area = openArea();
  const base = { type: "path", x: 45, y: 45, seq: 1, at: Date.now(), f: 0 };
  assert.equal(validateMotion({ ...base, points: [{ x: 1000, y: 45 }] }, area), null);
  assert.equal(validateMotion({ ...base, x: NaN, points: [{ x: 55, y: 55 }] }, area), null);
  assert.equal(validateMotion({ ...base, type: "velocity", vx: area.speed * 10, vy: 0 }, area), null);
  const mask = new Uint8Array(256).fill(1); mask[4 * 16 + 6] = 0;
  const obstructed = createTownArea({ w: 16, h: 16, mask }, 10, { x0: 2, y0: 2, x1: 14, y1: 14 }, { x: 4, y: 4 });
  assert.equal(validateMotion({ ...base, points: [{ x: 85, y: 45 }] }, obstructed), null);
  const velocity = { ...base, type: "velocity", vx: area.speed, vy: 0 };
  const future = sampleMotion(velocity, 100000, area);
  assert.equal(area.contains(future.x, future.y), true);
});

test("long walking paths finish and stop at the last reachable point", () => {
  const area = createTownArea({ w: 120, h: 10, mask: new Uint8Array(1200).fill(1) }, 10,
    { x0: 1, y0: 1, x1: 119, y1: 9 }, { x: 2, y: 2 });
  const motion = validateMotion({ type: "path", x: 25, y: 25, points: [{ x: 1105, y: 25 }], seq: 3, at: 1, f: 0 }, area);
  assert.ok(motion);
  assert.deepEqual(sampleMotion(motion, 20, area), { x: 1105, y: 25 });
});

test("guild invitations require a positive signal and a valid town contact, even without a badge", () => {
  const id = crypto.randomUUID(), area = openArea(), jobs = new Set(["swordsman"]);
  const base = {v:TOWN_VERSION, map:TOWN_MAP, id, name:"乙", friendContact:crypto.randomUUID(),
    look:{job:"swordsman", gender:"m"}, motion:{type:"stop", x:45, y:45, at:1, seq:0, f:0}};
  const eligible = extra => parsePeer({...base,...extra},id,area,jobs).guildInvites;
  assert.equal(eligible({guildInvites:1}),true);
  assert.equal(eligible({}),false,"hidden membership, old clients and loading snapshots");
  assert.equal(eligible({guildInvites:"1"}),false);
  assert.equal(eligible({guildInvites:1,friendContact:"invalid"}),false);
  assert.equal(eligible({guildInvites:1,guild:{name:"星光旅團",emblem:0}}),false);
});

test("remote avatar assets and chat strings are bounded", () => {
  const jobs = new Set(["swordsman"]), equipment = new Set([1101]);
  assert.equal(validateLook({ job: "../../remote", gender: "m" }, jobs, equipment), null);
  assert.deepEqual(validateLook({ job: "swordsman", gender: "f", hair: 1, equip: { weapon: 1101, headTop: 99999 } }, jobs, equipment).equip, { weapon: 1101 });
  assert.equal(cleanText("\u202ehello\u0000"), "hello");
  assert.equal(Array.from(cleanText("南".repeat(1000))).length, 160);
});

test("guild nameplates accept legacy peers and show only a bounded, optional title", () => {
  const id = crypto.randomUUID();
  const peer = {
    v:TOWN_VERSION, map:TOWN_MAP, id, name:"官方測試員", look:{job:"swordsman",gender:"m"},
    motion:{type:"stop",x:45,y:45,f:0,at:1,seq:0},
  };
  const read = guild => parsePeer({...peer,guild}, id, openArea(), new Set(["swordsman"])).guild;
  const badge = {name:"TEST工會UI",emblem:1};
  assert.deepEqual(read(badge), badge);
  assert.deepEqual(read({...badge,title:"\n會長\u202e"}), {...badge,title:"會長"});
  assert.deepEqual(read({...badge,title:42}), badge);
  assert.deepEqual(read({...badge,title:"甲".repeat(13),invite:true}), {...badge,title:"甲".repeat(12)});
  assert.equal(read({title:"會長",emblem:1}), undefined);
});

test("cosmetic hats use the renderable headgear catalog rather than the combat item list", () => {
  const jobs = new Set(["swordsman"]);
  const equipment = { items: new Set([1101]), headgear: new Set([5528, 19998, 400745]), cartCount: 5 };
  for (const id of [5528, 19998, 400745]) {
    assert.equal(equipment.items.has(id), false);
    const look = validateLook({ job: "swordsman", gender: "f", equip: { headTop: id, weapon: 1101, cart: 0 } }, jobs, equipment);
    assert.deepEqual(look.equip, { headTop: id, weapon: 1101, cart: 0 });
  }
  const bad = validateLook({ job: "swordsman", gender: "m", equip: { headTop: 99999, headMid: "../../image", cart: 5 } }, jobs, equipment);
  assert.deepEqual(bad.equip, {});
});

test("town appearance keeps only archived pets and their supported accessory variants", () => {
  const jobs = new Set(["swordsman"]), equipment = {
    items: new Set([1101]), pets: new Set(["poring", "poporing", "poporing_acc"]),
  };
  const base = { job: "swordsman", gender: "m" };
  for (const pet of equipment.pets) assert.equal(validateLook({ ...base, pet }, jobs, equipment).pet, pet);
  for (const pet of [undefined, null, 123, {}, "../../remote", "https://invalid/pet", "unarchived_pet", "poring_acc"]) {
    assert.equal(Object.hasOwn(validateLook({ ...base, pet }, jobs, equipment), "pet"), false);
  }
  assert.equal(Object.hasOwn(validateLook({ ...base, pet: "poring" }, jobs, new Set()), "pet"), false);
});

test("shipped town configuration contains a public browser key only", async () => {
  const config = JSON.parse(await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-config.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(config).sort(), ["chatRelay", "publishableKey", "room", "roomsUrl", "supabaseUrl"]);
  assert.match(config.roomsUrl, /^wss:\/\//);
  assert.match(config.publishableKey, /^sb_publishable_/);
  assert.match(config.supabaseUrl, /^https:\/\//);
  assert.equal(config.chatRelay.publicKey.d,undefined);
  assert.deepEqual(Object.keys(config.chatRelay.publicKey).sort(),["crv","kty","x","y"]);
});

test("camera bounds exclude untextured terrain rows without shrinking walking bounds", () => {
  const cells = new Float32Array(20 * 20 * 8);
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
    if (y < 2 || x >= 18) cells[(y * 20 + x) * 8] = NaN;
  }
  const bounds = { x0: 10, y0: 10, x1: 20, y1: 20 };
  assert.deepEqual(terrainCameraBounds({ width: 20, height: 20, cells }, { bounds, cellSize: 5 }, 10), { x0: 10, y0: 30, x1: 170, y1: 190 });
  assert.deepEqual(bounds, { x0: 10, y0: 10, x1: 20, y1: 20 });
});

test("camera stops following at the terrain edge and detects an oversized frustum", () => {
  const terrain = { x0: 64, y0: 192, x1: 12000, y1: 12000 };
  const x = 5000, y = 700;
  const footprint = [{ x: x - 400, y: y - 1100 }, { x: x + 400, y: y - 1100 }, { x: x + 400, y: y + 600 }, { x: x - 400, y: y + 600 }];
  const result = cameraTargetForFootprint(x, y, footprint, terrain);
  assert.equal(result.fits, true);
  assert.equal(result.y, 1292);
  assert.equal(y, 700, "camera correction does not move the player");
  assert.equal(cameraTargetForFootprint(0, 0, [{ x: -20000, y: -20000 }, { x: 20000, y: 20000 }], terrain).fits, false);
});
