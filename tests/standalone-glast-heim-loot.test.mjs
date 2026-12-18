import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const gameRoot = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const main = readFileSync(new URL("build/main-B5fPZH1M.js", gameRoot), "utf8");
const data = readFileSync(new URL("build/soul_linker-JI7_ZzFw.js", gameRoot), "utf8");
const challengeKeys = ["bossUp", "revenge", "totem", "caster"];
let random = () => 0, draws = 0;
const scope = vm.createContext({
  ge: () => { draws++; return random(); },
  Yv() {}, Br: challengeKeys.map(key => ({ key })), hh: [1, 2, 3],
});
const from = main.indexOf("rollT3GearQuality(minimum){");
const to = main.indexOf("\ndropJewel(", from);
assert.ok(from >= 0 && to > from);
const rollQuality = vm.runInContext(`({${main.slice(from, to)}}).rollT3GearQuality`, scope);
vm.runInContext(main.slice(main.indexOf("const _2="), main.indexOf("const hn=78")), scope);

const settings = (stageId, enemy, easy = 0, checks = 0, discovery = 0) => ({
  stageId, enemy, difficulty: { easy }, t3n: checks, stats: { discovery },
});
function distribution(game) {
  let previous = 0;
  return Array.from({ length: 6 }, (_, tier) => {
    let low = 0, high = 1;
    for (let step = 0; step < 48; step++) {
      const sample = (low + high) / 2;
      random = () => sample;
      if (rollQuality.call(game, game.enemy) <= tier) low = sample;
      else high = sample;
    }
    const chance = low - previous;
    previous = low;
    return chance;
  });
}
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≈ ${expected}`);

test("Glast Heim normal gear starts at Rare with the promised baseline distribution", () => {
  const expected = [
    [0, 0, 25 / 70, 20 / 70, 15 / 70, 10 / 70],
    [0, 0, .30, .28, .24, .18],
    [0, 0, 0, .38, .35, .27],
  ];
  for (let enemy = 0; enemy < 3; enemy++) {
    distribution(settings("glast_heim", enemy)).forEach((chance, tier) => close(chance, expected[enemy][tier]));
  }
});

test("both modes remove low qualities while preserving all remaining ratios at every challenge count and discovery", () => {
  for (const easy of [0, 1]) for (let checks = 0; checks <= 4; checks++) {
    for (const discovery of [0, .5, 1, 3]) for (let enemy = 0; enemy < 3; enemy++) {
      const original = distribution(settings("pyramid", enemy, easy, checks, discovery));
      const remaining = original.slice(2).reduce((sum, chance) => sum + chance, 0);
      const actual = distribution(settings("glast_heim", enemy, easy, checks, discovery));
      close(actual[0], 0); close(actual[1], 0);
      close(actual.reduce((sum, chance) => sum + chance, 0), 1);
      for (let tier = 2; tier < 6; tier++) close(actual[tier], original[tier] / remaining);
      if (easy) close(actual[5], 0);
    }
  }
});

test("other T3 stages retain their normal baseline quality distributions", () => {
  const expected = [[0, .30, .25, .20, .15, .10], [0, 0, .30, .28, .24, .18], [0, 0, 0, .38, .35, .27]];
  for (const stage of ["geffen", "pyramid", "orc_village", "labyrinth"]) for (let enemy = 0; enemy < 3; enemy++) {
    distribution(settings(stage, enemy)).forEach((chance, tier) => close(chance, expected[enemy][tier]));
  }
});

test("each quality roll still consumes exactly one random draw, including boundary samples", () => {
  for (const easy of [0, 1]) for (const checks of [0, 4]) for (let enemy = 0; enemy < 3; enemy++) {
    for (const sample of [0, .5, 1 - Number.EPSILON]) {
      random = () => sample; draws = 0;
      const quality = rollQuality.call(settings("glast_heim", enemy, easy, checks, .5), enemy);
      assert.ok(quality >= 2 && quality <= (easy ? 4 : 5));
      assert.equal(draws, 1);
    }
  }
});

test("Easy mode clears all four challenge flags, including saved or manually supplied combinations", () => {
  for (let mask = 0; mask < 16; mask++) {
    const flags = Object.fromEntries(challengeKeys.map((key, bit) => [key, (mask >> bit) & 1]));
    const easy = scope.Sn({ count: 1, damage: 1, hp: 1, speed: 1, events: 1, easy: 1, ...flags }, true);
    const normal = scope.Sn({ ...easy, easy: 0, ...flags }, true);
    for (const key of challengeKeys) { assert.equal(easy[key], 0); assert.equal(normal[key], flags[key]); }
  }
});

// Execute the shipped gear-drop loop with its real tables and chance function.
// Comparing the same seeds against an unfiltered T3 stage checks that the quality
// floor never consumes retries, changes item selection, or changes later drops.
const definitions = {};
for (const match of data.matchAll(/te\((\d+),"([^"]+)",(\d+),(\{[^{}]*\})/g)) {
  definitions[match[1]] = { base: vm.runInNewContext(`(${match[4]})`) };
}
scope.Lo = definitions;
vm.runInContext(data.slice(data.indexOf("const cw=Math.log(2)"), data.indexOf("async function eV(")), scope);
const tableStart = data.indexOf("const Ff={"), tableEnd = data.indexOf(";for(const{id:t}of Object.values(Ff)", tableStart);
scope.qi = vm.runInContext(`(${data.slice(tableStart + "const Ff=".length, tableEnd)})`, scope);
scope.ry = scope.QX;
scope.Fl = vm.runInContext("XX", scope);
const pickerStart = data.indexOf("function TJ(");
scope.bP = vm.runInContext(`(${data.slice(pickerStart, data.indexOf("const CU=", pickerStart))})`, scope);
const gearStart = main.indexOf("dropEnemyGear(enemy,");
const dropEnemyGear = vm.runInContext(`({${main.slice(gearStart, main.indexOf("\nrollGearQuality(", gearStart))}}).dropEnemyGear`, scope);
const loopStart = main.indexOf("const rolls=this.localStageLoot&&f?"), loopEnd = main.indexOf("    if(this.localStageLoot&&f&&this.itemTier()>=L5)", loopStart);
assert.ok(loopStart >= 0 && loopEnd > loopStart);
const dropGear = vm.runInContext(`(function(e,m,f,i){${main.slice(loopStart, loopEnd)}})`, scope);

test("Dark Lord rolls twice independently even when Bone Helm alone guarantees a drop", () => {
  const enemy = { x: 0, y: 0, def: { id: "dark_lord", boss: "mvp", lootRolls: 2 } };
  const drops = [];
  const game = {
    localStageLoot: true, dropEnemyGear, rollGearQuality: minimum => minimum,
    dropPickup(kind, x, y, value, id) { drops.push(id); },
  };
  // Each successful roll draws for the drop, the item, then two coordinates.
  const samples = [.99, 0, .5, .5, .99, .99, .5, .5];
  random = () => samples.shift();
  dropGear.call(game, enemy, 2, true, 2.5);
  assert.deepEqual(drops, [5017, 2255]);
  assert.equal(samples.length, 0);

  // At ×1 the first roll can miss without suppressing the second one.
  drops.length = 0;
  samples.push(.99, 0, .65, .5, .5);
  dropGear.call(game, enemy, 2, true, 1);
  assert.deepEqual(drops, [1613]);
});

function runDrops(stageId, easy, multiplier) {
  let seed = 371;
  random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  draws = 0;
  const drops = [], qualities = [];
  const game = {
    ...settings(stageId, 0, easy, easy ? 0 : 4, .5), localStageLoot: true, t3Loot: true, mobLoot: 0,
    dropEnemyGear, rollT3GearQuality: rollQuality,
    dropPickup(kind, x, y, value, ref, quality, source) { drops.push({ kind, x, y, value, ref, source }); qualities.push(quality); },
  };
  for (const id of ["skeleton", "zombie", "whisper", "skel_archer", "skel_soldier", "ghoul", "wraith", "khalitzburg", "abysmal_knight", "skeleton_general", "dark_lord"]) {
    const boss = id === "dark_lord" ? "mvp" : ["abysmal_knight", "skeleton_general"].includes(id) ? "mini" : undefined;
    const enemy = { x: 40, y: 60, def: { id, boss, lootRolls: id === "dark_lord" ? 2 : 1 } };
    for (let kill = 0; kill < 1000; kill++) dropGear.call(game, enemy, boss === "mvp" ? 2 : boss ? 1 : 0, !!boss, multiplier);
  }
  return { drops, draws, mobLoot: game.mobLoot, qualities };
}

test("Glast Heim preserves gear counts, item IDs, positions and RNG state at all difficulty multipliers in both modes", () => {
  for (const easy of [0, 1]) for (const multiplier of [1, 2, 2.5]) {
    const original = runDrops("pyramid", easy, multiplier), actual = runDrops("glast_heim", easy, multiplier);
    assert.ok(actual.drops.length > 0 && actual.mobLoot > 0);
    assert.deepEqual(actual.drops, original.drops);
    assert.equal(actual.draws, original.draws);
    assert.equal(actual.mobLoot, original.mobLoot);
    assert.ok(actual.qualities.every(quality => quality >= 2));
  }
});
