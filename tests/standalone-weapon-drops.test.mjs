import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { MONK_ASSASSIN_WEAPON_DROPS, registerMonkAssassinWeaponDrops } from "../ro-survivors-frontend-2026-12-02/standalone-weapon-drops.js";
import { registerGeffenDungeonGearDrops } from "../ro-survivors-frontend-2026-12-02/standalone-geffen-dungeon.js";
import { STANDALONE_GEAR_IDS } from "../ro-survivors-frontend-2026-12-02/standalone-content.js";

const game = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const soul = readFileSync(new URL("build/soul_linker-JI7_ZzFw.js", game), "utf8");
const manifest = JSON.parse(readFileSync(new URL("assets/manifest.json", game), "utf8"));

// Run the actual job expansion, including inherited first-job gear and exceptions.
const jobDefinitions = soul.slice(soul.indexOf("const kickJobs ="), soul.indexOf('ae(1803,"weapon"'));
const jobRules = soul.slice(soul.indexOf("const OO={활:"), soul.indexOf("const Vr=(t,e,a="));
const weapon = id => {
  const match = soul.match(new RegExp(`ae\\(${id},"weapon",\\d,\\[[^\\]]*\\],(\\{[^}]*\\})\\)`));
  assert.ok(match, `weapon ${id} is defined`);
  const def = runInNewContext(`${jobDefinitions}\n${jobRules}\nconst item=${match[1]}; ({...item, jobs:PP(item)})`, {
    sc: [{ id: "star_gladiator", base: "taekwon" }, { id: "soul_linker", base: "taekwon" }],
  });
  return { ...def, jobs: [...def.jobs], rare: !!def.rare };
};
const added = Object.values(MONK_ASSASSIN_WEAPON_DROPS).flat();
const knuckles = [1803, 1805, 1809, 1812, 1813];
const katars = [1252, 1254, 1256, 1258, 1262];

test("every collectible knuckle and katar drops and allows the right jobs", () => {
  assert.match(soul, /eddga:\[[^\]]*\{id:1258,rate:500\}/);
  const dropped = new Set([...added.map(entry => entry.id), 1258]);
  for (const id of [...knuckles, ...katars]) assert.ok(dropped.has(id), `${id} drops`);
  for (const { id } of added) {
    const def = weapon(id);
    assert.equal(def.wtype, knuckles.includes(id) ? "너클" : "카타르");
    assert.deepEqual(def.jobs, knuckles.includes(id) ? ["monk", "taekwon", "star_gladiator"] : ["assassin"]);
    assert.ok(STANDALONE_GEAR_IDS.includes(id));
    const job = knuckles.includes(id) ? "monk" : "assassin";
    for (const gender of ["m", "f"]) assert.ok(manifest.equipment.weapons[job][gender][id], `${id} has a ${job} sprite`);
  }
});

test("Geffen adds common and rare knuckles without changing earlier drop tables", () => {
  const table = Object.fromEntries(["whisper","hunter_fly","skel_soldier","sohee","baphomet_jr","nine_tail","ghostring"]
    .map(id => [id, [{ id: 2302, rate: 20 }]]));
  registerGeffenDungeonGearDrops(table);
  assert.deepEqual(table.skel_soldier, [{ id: 2302, rate: 20 }]);
  assert.deepEqual(table.geffen_ghoul, [...table.skel_soldier, { id: 1809, rate: 50 }]);
  assert.equal(weapon(1809).rare, false);
  assert.deepEqual(table.doppelganger.filter(item => knuckles.includes(item.id)), [{ id: 1813, rate: 100 }]);
  assert.equal(weapon(1813).rare, true);
});

test("rare pieces come from MVPs and the drop sources appear in stages", () => {
  const mvps = new Set([...soul.matchAll(/Q\(\{id:"([a-z_]+)",[^}]*boss:"mvp"/g)].map(m => m[1]));
  for (const [monster, entries] of Object.entries(MONK_ASSASSIN_WEAPON_DROPS)) {
    assert.match(soul, new RegExp(`[{,]${monster}:\\[\\{id:\\d+,rate:`), `${monster} already has a drop list`);
    for (const { id } of entries) assert.equal(weapon(id).rare, mvps.has(monster), `${id} from ${monster}`);
  }
});

test("the drops register before the cosmetic registry and the stage-copy hooks read the table", () => {
  const register = soul.indexOf("registerMonkAssassinWeaponDrops(Ff);");
  assert.ok(register > soul.indexOf("dark_snake_lord:[{id:2986,rate:300}]})"));
  assert.ok(register < soul.indexOf("for(const[t,e]of Object.entries(Ff))for(const{id:a}of e)"));
  assert.ok(register > soul.indexOf("Lo[t]&&(Lo[t].bonuses=[])"), "the weapons keep their own bonuses");
  assert.match(soul, /^import \{ registerMonkAssassinWeaponDrops \} from "\.\.\/standalone-weapon-drops\.js";/m);
});

// Monsters and bosses of each stage, read from the bundled stage scripts.
function stageMonsters(stage) {
  const block = soul.slice(soul.indexOf(`${stage}:{map:`)).slice(0, 3000);
  const waves = block.match(/waves:([\w$]+)/)[1];
  const start = soul.search(new RegExp(`[,; ]${waves.replace(/\$/g, "\\$")}=\\[\\{from:`));
  const table = soul.slice(start, soul.indexOf("}]", start) + 2);
  return new Set([
    ...[...table.matchAll(/pool:\[([^\]]*)\]/g)].flatMap(m => [...m[1].matchAll(/"([a-z_0-9]+)"/g)].map(n => n[1])),
    ...[...block.match(/bosses:\[([^\]]*)\]/)[1].matchAll(/id:"([a-z_0-9]+)"/g)].map(m => m[1]),
  ]);
}

test("katars drop in the Sewers, Byalan, Payon, Geffen, the Goblin Throne and the Pyramid", () => {
  const katarStages = monster => ["prontera", "sewer", "sunken", "byalan", "payon", "payon_cave", "geffen", "goblin_camp", "goblin_throne", "pyramid"]
    .filter(stage => stageMonsters(stage).has(monster));
  const sources = Object.entries(MONK_ASSASSIN_WEAPON_DROPS).filter(([, entries]) => entries.some(({ id }) => katars.includes(id)));
  assert.deepEqual(Object.fromEntries(sources.map(([monster]) => [monster, katarStages(monster)])), {
    thief_bug_female: ["sewer"], marse: ["byalan"], wolf: ["payon"], kobold: ["geffen", "goblin_throne"], osiris: ["pyramid"],
  });
});

test("registering appends without duplicating or sharing entries", () => {
  const table = Object.fromEntries(Object.keys(MONK_ASSASSIN_WEAPON_DROPS).map(id => [id, [{ id: 1, rate: 5 }]]));
  registerMonkAssassinWeaponDrops(table);
  registerMonkAssassinWeaponDrops(table);
  for (const [monster, entries] of Object.entries(MONK_ASSASSIN_WEAPON_DROPS)) {
    assert.deepEqual(table[monster], [{ id: 1, rate: 5 }, ...entries]);
    assert.notEqual(table[monster][1], entries[0]);
  }
  assert.throws(() => registerMonkAssassinWeaponDrops({}), /Missing weapon drop source/);
});
