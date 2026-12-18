import { addGearDrops } from "./extensions/gear.js";

export const GEFFEN_DUNGEON_ID = "geffen_dungeon";

// The terrain is gef_dun01, but the entire combat roster comes from gef_dun02
// in navi_mob_tw.lub. Preserve the stats of the three sprites used in earlier stages.
const whisper = "geffen_whisper", fly = "geffen_hunter_fly";
// Match the boss's stopping distance. The sword sound starts on frame 3
// of its ten-frame attack, so damage is checked at that point in the swing.
const doppelgangerMelee = Object.freeze({ reach: 40, interval: 1.4, multiplier: .30, impact: .30 });
export const GEFFEN_DUNGEON_MONSTERS = [
  { id: whisper, name: "Dungeon Whisper", sprite: "whisper", level: 56, hp: 2080, speed: 108, damage: 28, exp: 14, radius: 15, undead: true },
  { id: fly, name: "Dungeon Hunter Fly", sprite: "hunter_fly", level: 57, hp: 1890, speed: 144, damage: 30, exp: 16, radius: 13 },
  { id: "geffen_ghoul", sprite: "ghoul", name: "Dungeon Ghoul", level: 57, hp: 3480, speed: 84, damage: 35, exp: 19, radius: 18, undead: true },
  { id: "marionette", name: "Marionette", level: 59, hp: 2340, speed: 112, damage: 31, exp: 16, radius: 16 },
  { id: "deviruchi", name: "Deviruchi", level: 60, hp: 2490, speed: 132, damage: 31, exp: 16, radius: 15 },
  { id: "nightmare", name: "Nightmare", level: 58, hp: 3050, speed: 138, damage: 34, exp: 18, radius: 22 },
  { id: "nightmare_lord", name: "Nightmare Lord", sprite: "nightmare", level: 58, hp: 1450000, speed: 115, damage: 96, exp: 1000, radius: 32, scale: 1.35, boss: "mini" },
  { id: "mighty_deviruchi", name: "Mighty Deviruchi", sprite: "deviruchi", level: 59, hp: 1850000, speed: 105, damage: 110, exp: 1400, radius: 28, scale: 1.65, boss: "mini" },
  { id: "doppelganger", name: "Doppelganger", level: 60, hp: 3800000, speed: 108, damage: 134, exp: 3600, radius: 31, scale: 1.5, boss: "mvp", lootRolls: 2, bossMelee: doppelgangerMelee },
];

// Skill AI runs first. A cast, phase change or loss of control can cancel a
// pending hit. The shared attackCd clock already scales with both speed buffs.
export function updateBossMelee(game, enemy, target, audio) {
  const melee = enemy.def.bossMelee;
  if (!melee) return;
  const now = game.time, pending = enemy.basicStrike;
  if (enemy.dead || enemy.removed || enemy.busyUntil >= now || enemy.furyUntil > now ||
      enemy.hiddenUntil > now || enemy.stopped(now) || enemy.blindUntil > now ||
      !target || target.dead || (target === game.player && game.hiddenUntil > now)) {
    enemy.basicStrike = null;
    return;
  }
  if (pending) {
    if (now + 1e-9 < pending.at) return;
    enemy.basicStrike = null;
    if (pending.target !== target || enemy.state !== "attack") return;
    const sound = Object.values(enemy.sprite.sheet.action("attack").sounds)[0];
    if (sound) audio.play(sound, .35, 3);
  } else if (enemy.attackCd > 1e-9 || enemy.state !== "move") return;

  const dx = target.x - enemy.x, dy = target.y - enemy.y;
  if (Math.hypot(dx, dy) > enemy.def.radius + melee.reach ||
      (game.walk && !game.walk.lineClear(enemy.x, enemy.y, target.x, target.y))) return;
  if (pending) {
    // Party members resolve their own incoming hits, just like ordinary melee.
    if (target === game.player) game.hurtPlayer(enemy.damage * melee.multiplier, enemy);
    return;
  }
  enemy.attackCd = melee.interval;
  enemy.basicStrike = { target, at: now + enemy.attackDuration * melee.impact / 1000 };
  enemy.face(dx, dy);
  enemy.setState("attack");
}

export const GEFFEN_DUNGEON_NAMES_ZH = {
  "Mazmorra de Geffen 2F": "吉芬地下密穴 2 樓", "Patio sureste": "東南庭院", "Geffen 2F": "吉芬密穴",
  "Dungeon Whisper": "白幽靈", "Dungeon Hunter Fly": "赤蒼蠅", "Dungeon Ghoul": "綠腐屍", Marionette: "傀儡娃娃",
  Deviruchi: "小惡魔", Nightmare: "夢魘", "Nightmare Lord": "夢魘領主", "Mighty Deviruchi": "雄壯小惡魔",
  Doppelganger: "死靈", "Paso de pesadilla": "夢魘瞬襲", "Noche sin luna": "無月之夜",
  "Tridente oscuro": "暗黑三叉戟", "Llamada infernal": "召喚小惡魔", "Tajo espectral": "幽冥斬",
  "Paso espectral": "死靈瞬襲", "Cruz espectral": "死靈十字斬",
};

export const GEFFEN_DUNGEON_STAGE = {
  map: "gef_dun01", bgm: GEFFEN_DUNGEON_ID, runLength: 720, mvpTime: 180, jobCap: 100, jobExp: 4, mobExp: 2.46,
  // Local GAT cells after removing the first 120 columns and 150 rows.
  start: [65, 96], mvpAt: [60, 66],
  waves: [
    { from: 0, to: 90, pool: [whisper, fly, "geffen_ghoul"], perSecond: 1.2, maxAlive: 55 },
    { from: 90, to: 180, pool: [whisper, "marionette", "geffen_ghoul", "nightmare"], perSecond: 1.9, maxAlive: 90 },
    { from: 180, to: 360, pool: ["marionette", fly, "deviruchi", "nightmare"], perSecond: 2.7, maxAlive: 132 },
    { from: 360, to: 540, pool: ["nightmare", "geffen_ghoul", "deviruchi", "marionette", "deviruchi"], perSecond: 3.5, maxAlive: 185 },
    { from: 540, to: 720, pool: [whisper, "deviruchi", "nightmare", "marionette"], perSecond: 4.1, maxAlive: 220 },
  ],
  bosses: [{ t: 180, id: "nightmare_lord" }, { t: 360, id: "mighty_deviruchi" }, { t: 540, id: "doppelganger" }],
  // Follow the same reference as Glast Heim, one 12% step above its curve.
  mobCurve: { like: "payon_cave", mult: 1.3 * 1.15 * 1.1 * 1.12 ** 5 },
  ramp: { hp: .104, damage: .3, gems: .25, full: 450, early: { hp: .24, until: 60 } },
  climb: 2.059, hpClimb: 2.091, mobHp: .791, mobAtk: .857, mobDmg: .75, gemExp: 1.38,
};

export const GEFFEN_DUNGEON_GEAR_SOURCES = Object.freeze({
  [whisper]: "whisper", [fly]: "hunter_fly", geffen_ghoul: "skel_soldier", marionette: "sohee",
  deviruchi: "baphomet_jr", nightmare: "nine_tail", nightmare_lord: "ghostring",
});
// Only the dungeon variant rolls a T4 Claw.
export const GEFFEN_DUNGEON_GEAR_EXTRAS = Object.freeze({ geffen_ghoul: [{ id: 1809, rate: 50 }] });
export const GEFFEN_DUNGEON_GEAR_DROPS = Object.freeze({
  mighty_deviruchi: [{ id: 5038, rate: 150 }, { id: 2255, rate: 100 }],
  doppelganger: [
    { id: 5017, rate: 250 }, { id: 1163, rate: 200 }, { id: 2511, rate: 150 }, { id: 1234, rate: 100 },
    { id: 1813, rate: 100 },
  ],
});

export function registerGeffenDungeonGearDrops(table) {
  addGearDrops(table, GEFFEN_DUNGEON_GEAR_SOURCES, GEFFEN_DUNGEON_GEAR_DROPS, GEFFEN_DUNGEON_GEAR_EXTRAS);
}
