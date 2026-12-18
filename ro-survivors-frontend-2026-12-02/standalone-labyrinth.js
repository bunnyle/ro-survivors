import { addGearDrops } from "./extensions/gear.js";

// Native Labyrinth Forest (prt_maze03) residents, as listed in the client's
// navigation data. Each takes over the combat budget of the role it replaces
// in the stage's earlier waves, so the difficulty curve is unchanged.
export const LABYRINTH_MONSTERS = Object.freeze([
  { id: "stem_worm", name: "Stem Worm", level: 23, hp: 1650, speed: 55, damage: 20, exp: 10, radius: 20 },
  { id: "side_winder", name: "Side Winder", level: 25, hp: 2100, speed: 125, damage: 27, exp: 14, radius: 18 },
  { id: "hunter_fly", name: "Hunter Fly", level: 30, hp: 1890, speed: 140, damage: 30, exp: 16, radius: 13 },
  { id: "mantis", name: "Mantis", level: 26, hp: 2650, speed: 130, damage: 28, exp: 15, radius: 16 },
  { id: "killer_mantis", name: "Killer Mantis", level: 29, hp: 3775, speed: 95, damage: 34, exp: 19, radius: 18 },
].map(def => Object.freeze(def)));

// Labyrinth Forest is a Lv 48–52 stage, but its residents keep their low native
// levels (Stem Worm 23 to Hunter Fly 30). Base EXP halves for every level the
// character is above the monster, so these levels apply only to kills on this
// stage, in the order of the native levels. They do not change monster
// strength, which comes from the stage's own scaling.
export const LABYRINTH_MOB_LEVELS = Object.freeze({
  stem_worm: 48, side_winder: 49, mantis: 50, killer_mantis: 51, hunter_fly: 52, baphomet_jr: 52,
});

// zh-TW names from the client's own navigation table.
export const LABYRINTH_NAMES_ZH = Object.freeze({
  "Stem Worm": "灰森靈", "Side Winder": "黑蛇", "Hunter Fly": "赤蒼蠅", Mantis: "螳螂", "Killer Mantis": "狂暴螳螂",
});

// Keep the replaced roles' gear rewards. Cards are not aliased.
export const LABYRINTH_GEAR_SOURCES = Object.freeze({
  stem_worm: "elder_willow", side_winder: "nine_tail", hunter_fly: "horong", mantis: "the_paper", killer_mantis: "sohee",
});

export function registerLabyrinthGearDrops(table) {
  addGearDrops(table, LABYRINTH_GEAR_SOURCES);
}

// Only monsters that live in the original prt_maze03.
export const LABYRINTH_WAVES = Object.freeze([
  { from: 0, to: 90, pool: ["stem_worm", "side_winder", "hunter_fly"], perSecond: 1.2, maxAlive: 55 },
  { from: 90, to: 180, pool: ["stem_worm", "side_winder", "hunter_fly", "mantis"], perSecond: 2, maxAlive: 97 },
  { from: 180, to: 330, pool: ["hunter_fly", "mantis", "side_winder", "killer_mantis"], perSecond: 2.8, maxAlive: 138 },
  { from: 330, to: 480, pool: ["mantis", "killer_mantis", "hunter_fly", "side_winder", "baphomet_jr"], perSecond: 3.6, maxAlive: 193 },
  { from: 480, to: 600, pool: ["killer_mantis", "mantis", "side_winder", "baphomet_jr", "hunter_fly"], perSecond: 4.6, maxAlive: 248 },
  { from: 600, to: 720, pool: ["killer_mantis", "mantis", "baphomet_jr", "hunter_fly", "side_winder"], perSecond: 5.6, maxAlive: 300 },
].map(wave => Object.freeze({ ...wave, pool: Object.freeze(wave.pool) })));
