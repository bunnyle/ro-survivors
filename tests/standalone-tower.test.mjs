import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  createStandaloneTowerStore, STANDALONE_TOWER_RESUME_WINDOW,
  STANDALONE_TOWER_MAX_REPLAY_TICKS,
} from "../ro-survivors-frontend-2026-12-02/standalone-tower.js";

// Use the shipped reward function, so the persistence layer is checked against
// the game's balance rather than a replacement formula in this module.
const main = readFileSync(new URL(
  "../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url,
), "utf8");
const rewardStart = "function mA(", rewardEnd = "function Xn(";
assert.equal(main.split(rewardStart).length - 1, 1);
const from = main.indexOf(rewardStart), to = main.indexOf(rewardEnd, from);
assert.ok(to > from);
const rules = vm.createContext({ ya: 10 });
vm.runInContext(main.slice(from, to), rules);
const floorPoints = rules.mA;

function fixture(overrides = {}) {
  let character = {
    id: "hero", job: "knight", promotion: "knight", floorLimit: 60,
    inventory: [{ uid: "existing", itemId: 1101 }], cards: { 4001: 2 },
    equipped: { weapon: "existing" }, record: { wins: 10 },
    endless: {
      reached: 5, best: 4, earned: 100, spent: 40,
      ups: { damage: 2 }, skills: ["bash"], legacy: "preserve",
    },
  };
  let standalone = true, writes = 0, time = 1_000, sequence = 100;
  const store = createStandaloneTowerStore({
    isStandalone: () => standalone,
    getCharacter: (id) => id === character.id ? character : null,
    saveCharacter: (next) => { character = structuredClone(next); writes++; },
    maxFloor: (current) => current.floorLimit,
    floorPoints, now: () => time, seed: () => ++sequence,
    ...overrides,
  });
  return {
    store, read: () => character, writes: () => writes,
    replace: (next) => { character = next; }, mode: (value) => { standalone = value; },
    time: (value) => { time = value; },
  };
}
const fails = (fn, code) => assert.throws(fn, (error) => error.code === code);
const card = (name) => ({ id: name, upgrade: { aspect: "damage", amount: 0.1, text: name } });
const preset = (name = "one") => ({ deity: "bash", cards: [card(name)] });
const replay = (ticks = 20, score = 25) => ({
  runs: [1024, 0, ticks], picks: [0, 0, ticks, 1], ticks, score,
});

test("viewing local progress preserves legacy balances and makes no writes", () => {
  const f = fixture(), original = structuredClone(f.read());
  const info = f.store.info("hero");
  assert.equal(info.progress.earned, 100);
  assert.equal(info.progress.spent, 40);
  assert.deepEqual(info.progress.ups, { damage: 2 });
  assert.deepEqual(info.progress.skills, ["bash"]);
  assert.equal(info.progress.legacy, "preserve");
  assert.deepEqual(info.floors, { next: 1, cards: 0 });
  assert.deepEqual(f.read(), original);
  assert.equal(f.writes(), 0);
});

test("new score sessions freeze the initial build without recursively embedding prior sessions", () => {
  const f = fixture(), first = f.store.start("hero");
  f.replace({ ...f.read(), jobLevel: 9, endless: { ...f.read().endless, skills: ["magnum"] } });
  const second = f.store.start("hero");
  assert.notEqual(first.run, second.run);
  assert.equal(second.wave, 1);
  assert.equal(second.last, 60);
  assert.equal(second.preset, null);
  assert.equal(second.char.standaloneTower, undefined);
  assert.deepEqual(first.char.endless.skills, ["bash"]);
  assert.deepEqual(second.char.endless.skills, ["magnum"]);
  first.char.inventory[0].itemId = 999;
  assert.equal(f.read().inventory[0].itemId, 1101);
});

test("preloading a frozen tower character is read-only and the actual resume revalidates the run", () => {
  const f = fixture();
  f.replace({ ...f.read(), jobLevel: 50 });
  const { run } = f.store.start("hero");
  f.store.saveCheckpoint("hero", run, replay());
  f.store.suspend("hero", run);
  f.replace({ ...f.read(), jobLevel: 12 });
  const writes = f.writes();
  const frozen = f.store.resumeCharacter("hero", run);
  assert.equal(frozen.jobLevel, 50);
  frozen.jobLevel = 1;
  assert.equal(f.store.resumeCharacter("hero", run).jobLevel, 50);
  assert.equal(f.writes(), writes);
  assert.equal(f.store.info("hero").suspended.run, run);
  f.store.resume("hero", run);
  fails(() => f.store.resumeCharacter("hero", run), "resume");
  fails(() => f.store.resume("hero", run), "resume");
});

test("each cleared floor commits its original points once per session, including replay and finish", () => {
  const f = fixture(), run = f.store.start("hero").run;
  for (let floor = 1; floor <= 10; floor++) {
    const result = f.store.clearFloor("hero", run, floor, floorPoints(floor));
    assert.equal(result.credited, true);
  }
  const earned = f.read().endless.earned, writes = f.writes();
  assert.equal(f.store.clearFloor("hero", run, 5, floorPoints(5)).credited, false);
  assert.equal(f.writes(), writes);
  f.store.finish("hero", run, 900);
  f.store.finish("hero", run, 100_000);
  assert.equal(f.read().endless.earned, earned);
  assert.equal(f.store.info("hero").bestScore, 900);
  const next = f.store.start("hero");
  f.store.clearFloor("hero", next.run, 1, floorPoints(1));
  assert.equal(f.read().endless.earned, earned + floorPoints(1), "a fresh run can earn points again");
});

test("skipped floors, forged point amounts and stale sessions cannot change balances", () => {
  const f = fixture(), first = f.store.start("hero"), before = f.read().endless.earned;
  fails(() => f.store.clearFloor("hero", first.run, 2, floorPoints(2)), "sequence");
  fails(() => f.store.clearFloor("hero", first.run, 1, 999), "points");
  fails(() => f.store.clearFloor("hero", first.run, 61, floorPoints(61)), "floor");
  f.store.start("hero");
  fails(() => f.store.clearFloor("hero", first.run, 1, 1), "stale");
  assert.equal(f.read().endless.earned, before);
});

test("floor mode saves only cleared builds and reuses its seed after failure and rechoosing", () => {
  const f = fixture(), first = f.store.start("hero", { mode: "floors" });
  assert.deepEqual(first.preset, { deity: null, cards: [] });
  f.store.clearFloor("hero", first.run, 1, floorPoints(1), preset("cleared"));
  f.store.finish("hero", first.run);
  const second = f.store.start("hero", { mode: "floors" });
  assert.equal(second.wave, 2);
  assert.equal(second.seed, first.seed);
  assert.deepEqual(second.preset, preset("cleared"));
  f.store.finish("hero", second.run);
  const retry = f.store.start("hero", { mode: "floors", rechoose: true });
  assert.equal(retry.wave, 2);
  assert.equal(retry.seed, first.seed);
  assert.deepEqual(retry.preset, { rechoose: true });
  f.store.finish("hero", retry.run);
  assert.deepEqual(f.store.info("hero").floors, { next: 2, cards: 1 });
  assert.equal(f.store.info("hero").bestScore, 0);
});

test("60 cleared floors use the original 234-point total and leave a locked floor-61 sentinel", () => {
  const f = fixture(), first = f.store.start("hero", { mode: "floors" });
  for (let floor = 1; floor <= 60; floor++) {
    f.store.clearFloor("hero", first.run, floor, floorPoints(floor), preset(String(floor)));
  }
  f.store.finish("hero", first.run);
  assert.equal(f.read().endless.earned, 334);
  assert.equal(f.read().endless.best, 60);
  assert.equal(f.read().endless.reached, 60);
  assert.equal(f.store.info("hero").floors.next, 61);
  fails(() => f.store.start("hero", { mode: "floors" }), "floorslocked");
});

test("resetting floor mode preserves lifetime rewards and upgrades while renewing the seed", () => {
  const f = fixture(), first = f.store.start("hero", { mode: "floors" });
  fails(() => f.store.resetFloors("hero"), "busy");
  f.store.clearFloor("hero", first.run, 1, 1, preset());
  f.store.finish("hero", first.run);
  const progress = structuredClone(f.read().endless);
  f.store.resetFloors("hero");
  const second = f.store.start("hero", { mode: "floors" });
  assert.equal(second.wave, 1);
  assert.notEqual(second.seed, first.seed);
  assert.deepEqual(f.read().endless, progress);
});

test("score resume preserves exact replay cut, initial character and choices at the cut tick", () => {
  const f = fixture(), started = f.store.start("hero");
  f.store.clearFloor("hero", started.run, 1, 1, { score: 20 });
  const packet = { ...replay(), seed: 9999, char: { id: "other" }, wave: 50 };
  f.store.saveCheckpoint("hero", started.run, packet);
  assert.equal(f.store.suspend("hero", started.run), true);
  f.replace({ ...f.read(), inventory: [{ uid: "new-gear" }], endless: { ...f.read().endless, ups: { damage: 9 } } });
  const resumed = f.store.resume("hero", started.run);
  assert.equal(resumed.started.wave, 1);
  assert.equal(resumed.restore.wave, 1);
  assert.equal(resumed.restore.seed, started.seed);
  assert.equal(resumed.restore.char.id, "hero");
  assert.deepEqual(resumed.restore.char.inventory, started.char.inventory);
  assert.deepEqual(resumed.restore.char.endless.ups, { damage: 2 });
  assert.deepEqual(resumed.restore.picks, [0, 0, 20, 1]);
  assert.deepEqual(resumed.restore.runs, [1024, 0, 20]);
  const earned = f.read().endless.earned;
  f.store.clearFloor("hero", started.run, 1, 1);
  assert.equal(f.read().endless.earned, earned);
  f.store.saveCheckpoint("hero", started.run, replay(30, 40));
  assert.equal(f.store.suspend("hero", started.run), false, "second exit settles the run");
  assert.equal(f.store.info("hero").suspended, null);
  assert.equal(f.store.info("hero").bestScore, 40);
});

test("score saves expire after seven days and malformed replay is rejected without writes", () => {
  const f = fixture(), run = f.store.start("hero").run, writes = f.writes();
  fails(() => f.store.saveCheckpoint("hero", run, { ...replay(), picks: [21, 0] }), "invalid");
  fails(() => f.store.saveCheckpoint("hero", run, { ...replay(), runs: [0, 0] }), "invalid");
  assert.equal(f.writes(), writes);
  f.store.saveCheckpoint("hero", run, replay());
  f.store.suspend("hero", run);
  f.time(1_001 + STANDALONE_TOWER_RESUME_WINDOW);
  assert.equal(f.store.info("hero").suspended, null);
  fails(() => f.store.resume("hero", run), "expired");
});

test("replay validation enforces the exact bounded RLE length and quantized movement", () => {
  const f = fixture(), run = f.store.start("hero").run, writes = f.writes();
  for (const payload of [
    { ...replay(), runs: [1024, 0, 19] },
    { ...replay(), runs: [1024, 0, 21] },
    { ...replay(), runs: [0.5, 0, 20] },
    { ...replay(), runs: [-1025, 0, 20] },
    { ...replay(), runs: [0, 1025, 20] },
    { ...replay(), runs: [0, 0, STANDALONE_TOWER_MAX_REPLAY_TICKS + 1], ticks: STANDALONE_TOWER_MAX_REPLAY_TICKS + 1 },
  ]) fails(() => f.store.saveCheckpoint("hero", run, payload), "invalid");
  assert.equal(f.writes(), writes);
  f.store.saveCheckpoint("hero", run, { runs: [], picks: [0, 0, 0, 1], ticks: 0 });
  const restored = f.store.resume("hero", run).restore;
  assert.deepEqual(restored.runs, []);
  assert.deepEqual(restored.picks, [0, 0, 0, 1]);
});

test("resume revalidates corrupted imported checkpoints before consuming the resume", () => {
  for (const corrupt of [
    (packet) => { packet.runs[2]++; },
    (packet) => { packet.runs[0] = 0.5; },
    (packet) => { packet.runs[1] = 2048; },
    (packet) => { packet.ticks = packet.runs[2] = STANDALONE_TOWER_MAX_REPLAY_TICKS + 1; },
  ]) {
    const f = fixture(), run = f.store.start("hero").run;
    f.store.saveCheckpoint("hero", run, replay());
    f.store.suspend("hero", run);
    const imported = structuredClone(f.read());
    corrupt(imported.standaloneTower.session.checkpoint);
    f.replace(imported);
    const writes = f.writes();
    fails(() => f.store.resume("hero", run), "invalid");
    assert.equal(f.writes(), writes);
    assert.equal(f.read().standaloneTower.session.status, "suspended");
    assert.equal(f.read().standaloneTower.session.resumed, false);
  }
});

test("an active checkpoint survives a crash but only offers one recovery", () => {
  const f = fixture(), run = f.store.start("hero").run;
  assert.equal(f.store.info("hero").suspended, null);
  f.store.saveCheckpoint("hero", run, replay());
  const saved = structuredClone(f.read());
  assert.equal(saved.standaloneTower.session.status, "active");
  // Reloading the saved character does not require suspend/pagehide to run.
  f.replace(saved);
  assert.equal(f.store.info("hero").suspended.run, run);
  assert.equal(f.store.resume("hero", run).restore.ticks, 20);
  assert.equal(f.store.info("hero").suspended, null);
  fails(() => f.store.resume("hero", run), "resume");
  f.store.saveCheckpoint("hero", run, replay(30));
  assert.equal(f.store.info("hero").suspended, null);
  assert.equal(f.store.suspend("hero", run), false);
});

test("empty runs never submit a score, while partial final-floor kills retain their score", () => {
  const f = fixture(), empty = f.store.start("hero");
  assert.equal(f.store.finish("hero", empty.run, 999).status, "empty");
  assert.equal(f.store.info("hero").bestScore, 0);
  const run = f.store.start("hero").run;
  f.store.clearFloor("hero", run, 1, 1, { score: 20 });
  f.store.finish("hero", run, 37);
  assert.equal(f.store.info("hero").bestScore, 37);
});

test("locked characters, live mode and asynchronous adapters cannot write local progress", () => {
  const f = fixture();
  f.replace({ ...f.read(), floorLimit: 0 });
  fails(() => f.store.start("hero"), "locked");
  f.mode(false);
  fails(() => f.store.info("hero"), "standalone");
  fails(() => f.store.start("hero"), "standalone");
  assert.equal(f.writes(), 0);
  const asynchronous = fixture({ getCharacter: async () => ({ id: "hero" }) });
  fails(() => asynchronous.store.info("hero"), "invalid");
});

test("each operation rereads the current progress instead of overwriting newer upgrades", () => {
  const f = fixture(), run = f.store.start("hero").run;
  const current = f.read();
  f.replace({ ...current, endless: { ...current.endless, spent: 60, ups: { damage: 3 } } });
  f.store.clearFloor("hero", run, 1, 1);
  assert.equal(f.read().endless.spent, 60);
  assert.deepEqual(f.read().endless.ups, { damage: 3 });
  assert.equal(current.endless.earned, 100, "previously returned data stays immutable");
});
