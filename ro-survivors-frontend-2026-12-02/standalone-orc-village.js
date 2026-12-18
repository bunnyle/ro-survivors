import { addGearDrops } from "./extensions/gear.js";

// Native Orc Village residents. Orc Baby and Orc Archer take over the combat
// budget of the Kobold and Goblin/Kobold Archer roles they replace, so the
// stage's difficulty curve is unchanged.
export const ORC_VILLAGE_MONSTERS = Object.freeze([
  { id: "orc_baby", name: "Orc Baby", level: 34, hp: 4800, speed: 105, damage: 42, exp: 23, radius: 15 },
  { id: "orc_archer", name: "Orc Archer", level: 35, hp: 5250, speed: 60, damage: 45, exp: 25, radius: 16,
    ranged: { range: 380, cd: 4.3, warn: 0, windup: .3, radius: 0, fx: "fx_arrow", arrow: 560 } },
].map(def => Object.freeze(def.ranged ? { ...def, ranged: Object.freeze(def.ranged) } : def)));

export const ORC_VILLAGE_NAMES_ZH = Object.freeze({ "Orc Baby": "獸人寶寶", "Orc Archer": "獸人弓箭手" });

// Orc Village is a Lv 44–48 stage, but most of its residents keep the low
// levels they have elsewhere (Prontera Castle uses the same orcs). Base EXP
// halves for every level the character is above the monster, so these levels
// apply only to kills on this stage. They do not change monster strength,
// which comes from the stage's own scaling.
export const ORC_VILLAGE_MOB_LEVELS = Object.freeze({
  orc_skeleton: 44, orc_warrior: 45, orc_lady: 46, orc_baby: 47, orc_archer: 48,
});

// Keep the replaced roles' gear rewards. Cards are not aliased.
export const ORC_VILLAGE_GEAR_SOURCES = Object.freeze({ orc_baby: "kobold_3", orc_archer: "goblin_archer" });

export function registerOrcVillageGearDrops(table) {
  addGearDrops(table, ORC_VILLAGE_GEAR_SOURCES);
}

// Only monsters that live in the original gef_fild10 / Orc Dungeon.
export const ORC_VILLAGE_WAVES = Object.freeze([
  { from: 0, to: 90, pool: ["orc_warrior", "orc_lady", "orc_baby"], perSecond: 1.2, maxAlive: 55 },
  { from: 90, to: 180, pool: ["orc_warrior", "orc_lady", "orc_archer", "orc_skeleton"], perSecond: 2, maxAlive: 97 },
  { from: 180, to: 330, pool: ["orc_warrior", "orc_lady", "orc_skeleton", "orc_archer"], perSecond: 2.8, maxAlive: 138 },
  { from: 330, to: 480, pool: ["orc_warrior", "orc_lady", "orc_archer", "orc_skeleton", "orc_baby"], perSecond: 3.6, maxAlive: 193 },
  { from: 480, to: 600, pool: ["orc_warrior", "orc_lady", "orc_skeleton", "orc_archer", "orc_baby"], perSecond: 4.6, maxAlive: 248 },
  { from: 600, to: 720, pool: ["orc_warrior", "orc_lady", "orc_skeleton", "orc_archer"], perSecond: 5.6, maxAlive: 300 },
].map(wave => Object.freeze({ ...wave, pool: Object.freeze(wave.pool) })));
