import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeInspectProfile, validTownInspectMessage, inspectProfileHash } from "../ro-survivors-frontend-2026-12-02/standalone-town-inspect-protocol.js";
import { createTownInspect } from "../ro-survivors-frontend-2026-12-02/standalone-town-inspect.js";
import { createWhisperIdentity, createWhisperTransport } from "../ro-survivors-frontend-2026-12-02/standalone-town-whisper.js";
import { parsePeer, createTownArea, TOWN_VERSION, TOWN_MAP } from "../ro-survivors-frontend-2026-12-02/standalone-town-protocol.js";

const profile = () => ({
  level: 42, jobLevel: 17, stats: { str: 30, agi: 20, vit: 10, int: 1, dex: 15, luk: 5 }, talents: { "swordsman.0.bash_dmg": 3, "knight.1.spear_mastery": 5 },
  gear: [
    { slot: "weapon", itemId: 1116, cards: [4004, null], quality: 3, refine: 7, affixes: [{ stat: "str", value: 2 }, { stat: "skill", value: 0.15, skill: "bash" }, { stat: "cd", value: 0.02 }], ilvl: 40, tier: 4 },
    { slot: "head_top", itemId: 5528, cards: [], quality: 0 },
  ],
  record: { stage: 5, bestLevel: 41, wins: 12, runs: 20, totalKills: 9001, mvps: 4 }, gs: 312.4,
});

test("an equipment profile from another player keeps only bounded, typed fields", () => {
  const clean = sanitizeInspectProfile(profile());
  assert.equal(clean.advancedJob, undefined);
  assert.equal(sanitizeInspectProfile({ ...profile(), advancedJob: "<b>paladin</b>" }).advancedJob, undefined);
  assert.deepEqual(clean.gear[0], { slot: "weapon", itemId: 1116, cards: [4004, null], quality: 3, refine: 7, ilvl: 40, tier: 4,
    affixes: [{ stat: "str", value: 2 }, { stat: "skill", value: 0.15, skill: "bash" }, { stat: "cd", value: 0.02 }] });
  assert.deepEqual(clean.talents, { "swordsman.0.bash_dmg": 3, "knight.1.spear_mastery": 5 }, "the game's dotted talent ids are kept");
  assert.equal(clean.gs, 312);
  assert.deepEqual(clean.record, { stage: 5, bestLevel: 41, wins: 12, runs: 20, totalKills: 9001, mvps: 4 });
  const hostile = sanitizeInspectProfile({ ...profile(), gs: "<img src=x onerror=alert(1)>", extra: "dropped",
    stats: { str: "<b>", agi: 1e9, luk: 5 }, talents: { "<x>": 2, "a..b": 1, ".lead": 1, ["__proto__"]: 1, "swordsman.0.ok": "3", "swordsman.0.bash_dmg": 2 },
    gear: [
      { slot: "weapon", itemId: 1116, cards: [4004, "<script>", 1.5], affixes: ["g.str.2", 7, { stat: "<img>", value: 1 }, { stat: "str", value: "9" }, { stat: "str", value: 1e9 }, { stat: "skill", value: 0.1, skill: "<b>" }, { stat: "dex", value: 3, extra: "<i>" }], refine: 99, quality: -1 },
      { slot: "weapon", itemId: 1117, cards: [] },
      { slot: "../../x", itemId: 1, cards: [] },
      { slot: "armor", itemId: "2301", cards: [] },
    ],
    record: { stage: "<i>", wins: -3, runs: Infinity } });
  assert.equal(hostile.gs, undefined);
  assert.equal(hostile.extra, undefined);
  assert.deepEqual(hostile.stats, { luk: 5 });
  assert.deepEqual(hostile.talents, { "swordsman.0.bash_dmg": 2 });
  assert.deepEqual(hostile.gear, [{ slot: "weapon", itemId: 1116, cards: [4004, null, null], affixes: [{ stat: "dex", value: 3 }] }], "one item per slot, no unknown slot or string ids, only well-formed affixes");
  assert.deepEqual(hostile.record, { stage: 0, bestLevel: 0, wins: 0, runs: 0, totalKills: 0, mvps: 0 });
  for (const broken of [null, [], { ...profile(), level: 0 }, { ...profile(), gear: "x" }, { ...profile(), stats: null }, { ...profile(), gear: Array(11).fill(profile().gear[0]) }]) {
    assert.equal(sanitizeInspectProfile(broken), null);
  }
  const huge = profile(); for (let i = 0; i < 400; i++) huge.talents[`knight.${i % 3}.talent_${i}_${"x".repeat(20)}`] = 1;
  assert.ok(JSON.stringify(sanitizeInspectProfile(huge)).length <= 12000, "talent count is capped before the size check");
  const requestId = crypto.randomUUID();
  assert.deepEqual(validTownInspectMessage({ type: "request", requestId, profile: profile() }), { type: "request", requestId });
  assert.equal(validTownInspectMessage({ type: "profile", requestId, profile: null }), null);
  assert.equal(validTownInspectMessage({ type: "request", requestId: "x" }), null);
  const have = "0123456789abcdef0123456789abcdef";
  assert.deepEqual(validTownInspectMessage({ type: "request", requestId, have }), { type: "request", requestId, have });
  assert.deepEqual(validTownInspectMessage({ type: "request", requestId, have: [have] }), { type: "request", requestId });
  assert.deepEqual(validTownInspectMessage({ type: "same", requestId, hash: have, profile: profile() }), { type: "same", requestId, hash: have });
  assert.equal(validTownInspectMessage({ type: "same", requestId, hash: "nope" }), null);
});

test("both sides fingerprint the same profile alike, and any change moves the fingerprint", async () => {
  const once = sanitizeInspectProfile(profile()), twice = sanitizeInspectProfile(JSON.parse(JSON.stringify(once)));
  assert.equal(JSON.stringify(twice), JSON.stringify(once), "sanitizing what arrived reproduces what was sent");
  assert.equal(await inspectProfileHash(twice), await inspectProfileHash(once));
  assert.match(await inspectProfileHash(once), /^[0-9a-f]{32}$/);
  const changed = profile(); changed.talents["swordsman.0.bash_dmg"] = 4;
  assert.notEqual(await inspectProfileHash(sanitizeInspectProfile(changed)), await inspectProfileHash(once));
  const advanced = sanitizeInspectProfile({ ...profile(), advancedJob: "lord_knight" });
  assert.equal(advanced.advancedJob, "lord_knight");
  assert.notEqual(await inspectProfileHash(advanced), await inspectProfileHash(once), "a newly advanced job invalidates the old profile");
});

test("only peers advertising inspect support, with a whisper key, are asked", () => {
  const area = createTownArea({ w: 3, h: 3, mask: new Uint8Array(9).fill(1) }, 10, { x0: 0, y0: 0, x1: 3, y1: 3 }, { x: 1, y: 1 });
  const id = crypto.randomUUID(), whisperKey = "A".repeat(87);
  const base = { v: TOWN_VERSION, map: TOWN_MAP, id, name: "乙", look: { job: "swordsman", gender: "m" }, motion: { type: "stop", x: 15, y: 15, at: 1, seq: 0, f: 0 } };
  const jobs = new Set(["swordsman"]);
  assert.equal(parsePeer({ ...base, whisperKey, inspect: 1 }, id, area, jobs).inspect, true);
  assert.equal(parsePeer({ ...base, whisperKey }, id, area, jobs).inspect, false, "an older client is not asked");
  assert.equal(parsePeer({ ...base, inspect: 1 }, id, area, jobs).inspect, false, "no encrypted inbox, no request");
});

const [alice, bob, eve] = await Promise.all([createWhisperIdentity(), createWhisperIdentity(), createWhisperIdentity()]);
const room = "inspect-unit-test";
const peers = new Map([[alice.id, { id: alice.id, name: "甲", whisperKey: alice.publicKey, inspect: true, look: { job: "knight" } }],
  [bob.id, { id: bob.id, name: "乙", whisperKey: bob.publicKey, inspect: true, look: { job: "crusader", gender: "m" } }],
  [eve.id, { id: eve.id, name: "丙", whisperKey: eve.publicKey, inspect: true, look: { job: "thief" } }]]);

function town() {
  const inboxes = new Map(), wire = [], shown = [], notes = [], served = [];
  const make = (identity, readProfile, options = {}) => {
    let controller;
    const transport = createWhisperTransport({ id: identity.id, room, identity, getPeer: key => peers.get(key), online: () => true,
      sendInbox: async (to, packet) => { wire.push(packet); queueMicrotask(() => void inboxes.get(to)?.receive(packet)); return true; },
      onWhisper() {}, onParty() {}, onInspect: message => controller.receive(message) });
    const network = { online: true, peer: key => peers.get(key), sendInspect: (key, data) => transport.send(peers.get(key), data, "inspect") };
    controller = createTownInspect({ getNetwork: () => network, readProfile: () => { served.push(identity.id); return readProfile(); }, timeout: 300, ...options,
      show: (name, look, value) => shown.push({ viewer: identity.id, name, look, value }), system: text => notes.push({ viewer: identity.id, text }) });
    inboxes.set(identity.id, transport);
    return { controller, transport };
  };
  return { make, wire, shown, notes, served, inboxes };
}

test("查看裝備 asks one player through the encrypted inbox and opens that player's profile", async () => {
  const world = town();
  const left = world.make(alice, () => null), right = world.make(bob, () => ({ ...profile(), jobLevel: 50, advancedJob: "paladin" })), third = world.make(eve, profile);
  assert.equal(await left.controller.request(bob.id), true);
  while (!world.shown.length) await new Promise(resolve => setTimeout(resolve, 2));
  assert.deepEqual(world.shown.map(({ viewer, name, look }) => ({ viewer, name, look })), [{ viewer: alice.id, name: "乙", look: { job: "crusader", gender: "m" } }]);
  assert.equal(world.shown[0].value.gear[0].itemId, 1116);
  assert.equal(world.shown[0].value.advancedJob, "paladin");
  assert.deepEqual(world.served, [bob.id]);
  assert.ok(world.wire.every(packet => !JSON.stringify(packet).includes("1116")), "the profile is encrypted on the wire");
  assert.ok(world.wire.some(packet => packet.kind === "inspect-ack"));
  // A copied answer replayed to the viewer, or to a third player, opens nothing.
  const answer = world.wire.filter(packet => packet.kind === "inspect" && packet.from === bob.id).at(-1);
  await world.inboxes.get(alice.id).receive(answer);
  await world.inboxes.get(eve.id).receive(answer);
  assert.equal(world.shown.length, 1);
  // Reopening right away uses the kept profile and sends nothing.
  const sent = world.wire.length;
  assert.equal(await left.controller.request(bob.id), true);
  assert.equal(world.shown.length, 2);
  assert.equal(world.shown[1].value, world.shown[0].value);
  assert.equal(world.wire.length, sent);
  world.shown.pop();
  // A different player cannot answer for the one who was asked.
  left.controller.forget(bob.id);
  await left.controller.request(bob.id);
  const forged = await eve.seal(alice.publicKey, { from: eve.id, to: alice.id, messageId: crypto.randomUUID(), kind: "inspect" }, room,
    { type: "profile", requestId: crypto.randomUUID(), profile: profile() });
  await world.inboxes.get(alice.id).receive(forged);
  assert.equal(world.shown.length, 1, "a forged or unrequested answer opens nothing");
  for (const transport of world.inboxes.values()) transport.close();
  third.controller.destroy(); right.controller.destroy(); left.controller.destroy();
});

test("answers are rate limited, a silent player times out, and old clients get a clear message", async () => {
  const world = town();
  const left = world.make(alice, () => null, { fresh: 0 }), right = world.make(bob, profile);
  await left.controller.request(bob.id);
  while (!world.shown.length) await new Promise(resolve => setTimeout(resolve, 2));
  await left.controller.request(bob.id);
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(world.shown.length, 1, "a second request within the interval is not answered");
  assert.equal(world.notes.at(-1).text, "對方沒有回應，請稍後再試。");
  assert.deepEqual(world.served, [bob.id]);
  peers.get(bob.id).inspect = false;
  try {
    assert.equal(await left.controller.request(bob.id), false);
    assert.equal(world.notes.at(-1).text, "對方的版本還不能查看裝備，請對方更新遊戲。");
  } finally { peers.get(bob.id).inspect = true; }
  assert.deepEqual(await world.inboxes.get(alice.id).send(peers.get(bob.id), { type: "profile", requestId: crypto.randomUUID(), profile: { level: "x" } }, "inspect"), { ok: false, reason: "invalid" });
  for (const transport of world.inboxes.values()) transport.close();
  right.controller.destroy(); left.controller.destroy();
});

test("a kept profile is reused, then confirmed with a small same reply, and refreshed when it changes", async () => {
  const world = town();
  let current = profile();
  const left = world.make(alice, () => null, { fresh: 40 }), right = world.make(bob, () => current, { interval: 0 });
  const answers = () => world.wire.filter(packet => packet.kind === "inspect" && packet.from === bob.id);
  const open = async count => { while (world.shown.length < count) await new Promise(resolve => setTimeout(resolve, 2)); };
  await left.controller.request(bob.id); await open(1);
  const full = answers()[0].body.length;
  await left.controller.request(bob.id); await open(2);
  assert.equal(answers().length, 1, "within the fresh window nothing is asked");
  await new Promise(resolve => setTimeout(resolve, 60));
  await left.controller.request(bob.id); await open(3);
  assert.equal(answers().length, 2);
  assert.ok(answers()[1].body.length < 300 && full > 600, `an unchanged player answers "same" (${answers()[1].body.length} vs ${full})`);
  assert.deepEqual(world.shown[2].value, world.shown[0].value);
  current = profile(); current.gear[0].refine = 8;
  await new Promise(resolve => setTimeout(resolve, 60));
  await left.controller.request(bob.id); await open(4);
  assert.ok(answers()[2].body.length > 600, "a changed player sends the whole profile again");
  assert.equal(world.shown[3].value.gear[0].refine, 8);
  left.controller.forget(bob.id);
  assert.equal(left.controller.cached, 0);
  await left.controller.request(bob.id); await open(5);
  assert.ok(answers()[3].body.length > 600, "after the player left and came back nothing stale is assumed");
  assert.ok(!world.notes.length, JSON.stringify(world.notes));
  for (const transport of world.inboxes.values()) transport.close();
  right.controller.destroy(); left.controller.destroy();
});
