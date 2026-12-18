export const BIOLAB_ID = "biolab_b1";
export const BIOLAB_STORY_ID = "biolab_story";
export const BIOLAB_NAME = "Laboratorio de pruebas biológicas B1";
export const BIOLAB_PREREQUISITE = "timeholder";

const firstJobs = [
  { id: "ygnizem", name: "Dark Swordsman", level: 64, hp: 4370, speed: 110, damage: 42, exp: 21, radius: 18 },
  { id: "whikebain", name: "Dark Thief", level: 64, hp: 2480, speed: 154, damage: 35, exp: 17, radius: 15 },
  { id: "kavac", name: "Dark Archer", level: 65, hp: 2690, speed: 117, damage: 35, exp: 19, radius: 16,
    ranged: { range: 330, cd: 4.3, warn: 0, windup: .3, radius: 0, fx: "fx_arrow", arrow: 560 } },
  { id: "armaia", name: "Dark Merchant", level: 66, hp: 3940, speed: 107, damage: 41, exp: 20, radius: 18 },
  { id: "erend", name: "Dark Acolyte", level: 66, hp: 3480, speed: 116, damage: 37, exp: 20, radius: 16 },
  { id: "rawrel", name: "Dark Mage", level: 67, hp: 2810, speed: 103, damage: 39, exp: 21, radius: 16,
    ranged: { range: 315, cd: 4, warn: 1.4, windup: .35, radius: 48, fx: "fx_firepillar" } },
];

// Match the melee hit to the weapon sound in each monster's attack animation.
const labMelee = Object.freeze({ reach: 40, interval: 1.4, multiplier: .30, impact: 3/8 });
const labMvp = Object.freeze({ boss: "mvp", lootRolls: 2, gearRollChance: .40 });
const bosses = [
  { id: "lab_assassin", name: "Dark Assassin", level: 66, hp: 2500000, speed: 155, damage: 119, exp: 1400, radius: 25, scale: 1.45, ...labMvp, bossMelee: labMelee },
  { id: "lab_wizard", name: "Dark Wizard", level: 66, hp: 1800000, speed: 103, damage: 103, exp: 1200, radius: 25, scale: 1.45, ...labMvp,
    ranged: { minRange: 0, range: 420, cd: 2.9, warn: 0, windup: .3, radius: 0, fx: "fx_fireball", arrow: 440 } },
  { id: "lab_knight", name: "Dark Knight", level: 67, hp: 2850000, speed: 112, damage: 133, exp: 1700, radius: 28, scale: 1.45, ...labMvp, labHealTarget: true,
    bossMelee: { ...labMelee, impact: 4/9 } },
  { id: "lab_priest", name: "Dark Priest", level: 67, hp: 2200000, speed: 105, damage: 124, exp: 1500, radius: 25, scale: 1.45, ...labMvp, labHealTarget: true,
    ranged: { minRange: 0, range: 360, cd: 3, warn: 0, windup: .3, radius: 0, fx: "fx_magicbullet", arrow: 460 } },
  { id: "lab_blacksmith", name: "Dark Blacksmith", level: 66, hp: 4200000, speed: 106, damage: 119, exp: 1400, radius: 28, scale: 1.45, ...labMvp, bossMelee: labMelee },
  // The Hunter uses the same single arrow at point-blank range and at a distance.
  { id: "lab_hunter", name: "Dark Hunter", level: 68, hp: 3320000, speed: 128, damage: 156, exp: 4200, radius: 26, scale: 1.45, ...labMvp,
    ranged: { minRange: 0, range: 450, cd: 2.6, warn: 0, windup: .3, radius: 0, fx: "fx_arrow", arrow: 620 } },
];

export const BIOLAB_MONSTERS = [...firstJobs, ...bosses];
export const BIOLAB_TRAITS = {
  ygnizem: ["demihuman", "fire", "medium"], whikebain: ["demihuman", "poison", "medium"],
  kavac: ["demihuman", "wind", "medium"], armaia: ["demihuman", "earth", "medium"],
  erend: ["demihuman", "holy", "medium"], rawrel: ["demihuman", "ghost", "medium"],
  lab_knight: ["demihuman", "fire", "medium"], lab_priest: ["demihuman", "holy", "medium"],
  lab_wizard: ["demihuman", "ghost", "medium"],
  lab_blacksmith: ["demihuman", "earth", "medium"], lab_assassin: ["demihuman", "poison", "medium"],
  lab_hunter: ["demihuman", "wind", "medium"],
};

const pool = firstJobs.map(({ id }) => id);
export const BIOLAB_STAGE = {
  map: "lhz_dun01_arena", bgm: BIOLAB_ID, runLength: 720, mvpTime: 180, jobCap: 100, jobExp: 4, mobExp: 2.9,
  start: [64, 68],
  waves: [
    { from: 0, to: 90, pool, perSecond: 1.4, maxAlive: 65 },
    { from: 90, to: 270, pool, perSecond: 2.1, maxAlive: 100 },
    { from: 270, to: 450, pool, perSecond: 3, maxAlive: 155 },
    { from: 450, to: 720, pool, perSecond: 3.8, maxAlive: 210 },
  ],
  bosses: bosses.map(({ id }, i) => ({ id, t: (1 + Math.floor(i / 2)) * 180, paired: true })),
  mobCurve: { like: "payon_cave", mult: 1.3 * 1.15 * 1.1 * 1.12 ** 7, hpMult: 1.1 },
  ramp: { hp: .104, damage: .3, gems: .25, full: 450, early: { hp: .24, until: 60 } },
  climb: 2.059, hpClimb: 2.091, mobHp: .791, mobAtk: .857, mobDmg: .75, gemExp: 1.38,
};

// The director releases the Blacksmith only after the first two fights and the gate.
// Keep the chapter's three solo fights independent of expedition pair balancing.
const storyBosses = [
  { id: "lab_assassin", level: 67, hp: 2850000, damage: 133, exp: 1700 },
  { id: "lab_hunter", level: 68, hp: 5020000, damage: 156, exp: 4200 },
  { id: "lab_blacksmith", level: 66, hp: 2500000, damage: 119, exp: 1400 },
];
export const BIOLAB_STORY = {
  ...BIOLAB_STAGE, map: "lhz_dun01", story: "biolab", start: [92, 147],
  bosses: storyBosses.map(({ id }) => ({ id })),
  // Stage-specific HP already includes the standard 95% expedition adjustment.
  bossStats: Object.fromEntries(storyBosses.map(({ id, hp, level, damage, exp }) =>
    [id, { hp: Math.round(hp * .95 * .1), level, damage, exp }])),
  bossDmg: Object.fromEntries(storyBosses.map(({ id }) => [id, .45])),
  waves: [
    { from: 0, to: 35, pool, perSecond: 2.4, maxAlive: 55 },
    { from: 35, to: 720, pool, perSecond: 3.2, maxAlive: 85 },
  ],
};

// Only the Knight and Priest can receive Heal, even if other waves overlap them.
function healTarget(game, priest) {
  let target = null;
  for (const boss of game.bosses) {
    if (!boss.def.labHealTarget || boss.dead || boss.removed || boss.hp <= 0 || boss.hp >= boss.maxHp) continue;
    if (boss !== priest && (Math.hypot(boss.x - priest.x, boss.y - priest.y) > 620 ||
        (game.walk && !game.walk.lineClear(priest.x, priest.y, boss.x, boss.y)))) continue;
    if (!target || boss.hp / boss.maxHp < target.hp / target.maxHp) target = boss;
  }
  return target;
}

export function createLabHeal(showHeal) {
  return {
    name: "Heal", cd: 20, range: 620,
    can: (game, priest) => !!healTarget(game, priest),
    run(game, priest) {
      priest.setState("attack");
      // Replicas animate the cast and show the heal when the host confirms HP.
      if (game.coop?.replica) return .65;
      const target = healTarget(game, priest);
      if (!target) return 0;
      if (target !== priest) priest.face(target.x - priest.x, target.y - priest.y);
      const amount = Math.min(target.maxHp - target.hp, Math.max(1, Math.round(target.maxHp * .05)));
      target.hp += amount;
      showHeal(game, target, amount);
      game.events.onBosses(game.bosses);
      return .65;
    },
  };
}

// Reserve two distinct spots before spawning either MVP. Do not use the
// shared-loot "group" mechanic: both class drops and both kills must count.
export function spawnBiolabPair(game) {
  const first = game.spawnPoint();
  if (!first) return;
  const { walk, nextBoss, script } = game;
  const bearing = Math.atan2(first.y - game.player.y, first.x - game.player.x);
  for (const offset of [1, -1, 2, -2, 3, -3, 0, 4]) {
    const angle = bearing + offset * Math.PI / 4;
    const x = first.x + Math.cos(angle) * 160, y = first.y + Math.sin(angle) * 160;
    if (!game.spawnable(x, y) || !walk.lineClear(first.x, first.y, x, y)) continue;
    const a = game.spawnBoss(script.bosses[nextBoss].id, first.x, first.y, false);
    if (!a) return;
    const b = game.spawnBoss(script.bosses[nextBoss+1].id, x, y, false);
    if (!b) {
      game.vanishEnemy(a);
      return;
    }
    game.nextBoss += 2;
    if (game.nextBoss === script.bosses.length) {
      game.clearMobs();
      game.mvpUntil = game.time + script.mvpTime;
    }
    return [a, b];
  }
}

export function resumeBiolab(snapshot) {
  // Old saves use the full laboratory. Recenter the encounter once, keeping
  // nearby drops and bosses in formation and distant ones inside the clear floor.
  if (snapshot.biolabMap !== BIOLAB_STAGE.map && snapshot.player) {
    const [x, y] = BIOLAB_STAGE.start.map(cell => (cell + .5) * 32);
    const relocate = item => {
      const dx = item.x - snapshot.player.x, dy = item.y - snapshot.player.y;
      const scale = Math.max(1, Math.hypot(dx, dy) / (18 * 32));
      return { ...item, x: x + dx / scale, y: y + dy / scale };
    };
    snapshot = { ...snapshot, biolabMap: BIOLAB_STAGE.map, player: { x, y },
      bosses: snapshot.bosses.map(relocate), pickups: snapshot.pickups.map(relocate) };
  }
  if (!snapshot.nextBoss || snapshot.biolabBossCount === bosses.length) return snapshot;
  // The previous release counted one boss per milestone. Keep in-progress
  // fights intact and only start pairs at the next unplayed milestone.
  if (snapshot.biolabBossCount === 3) {
    return { ...snapshot, biolabBossCount: bosses.length, nextBoss: snapshot.nextBoss * 2 };
  }
  // The earliest preview used first-job monsters, one every 90 seconds.
  const previous = ["kavac", "erend", "ygnizem"];
  const replacements = ["lab_blacksmith", "lab_assassin", "lab_hunter"];
  return {
    ...snapshot,
    biolabBossCount: bosses.length,
    nextBoss: Math.floor(snapshot.nextBoss / 2) * 2,
    bosses: snapshot.bosses.flatMap(boss => {
      const index = previous.indexOf(boss.id);
      return index < 0 ? [] : [{ ...boss, id: replacements[index] }];
    }),
    mvpsKilled: (snapshot.mvpsKilled ?? []).map(id => id === "ygnizem" ? "lab_hunter" : id),
  };
}

// First jobs each drop one rare defensive item and one accessory. Both
// roll independently, regardless of the player's job.
export const BIOLAB_GEAR = {
  ygnizem: [{ id: 2353, rate: 20 }, { id: 2614, rate: 10 }],
  whikebain: [{ id: 2507, rate: 20 }, { id: 2678, rate: 10 }],
  kavac: [{ id: 2515, rate: 20 }, { id: 2678, rate: 10 }],
  armaia: [{ id: 2419, rate: 20 }, { id: 2614, rate: 10 }],
  erend: [{ id: 2418, rate: 20 }, { id: 2679, rate: 10 }],
  rawrel: [{ id: 2367, rate: 20 }, { id: 2679, rate: 10 }],
  lab_knight: [{ id: 1189, rate: 250 }, { id: 1166, rate: 200 }, { id: 1477, rate: 150 }],
  lab_priest: [{ id: 1528, rate: 250 }, { id: 1557, rate: 200 }, { id: 1525, rate: 150 },
    { id: 1812, rate: 150 }, { id: 1813, rate: 100 }],
  lab_wizard: [{ id: 1613, rate: 250 }, { id: 1648, rate: 200 }, { id: 1612, rate: 150 }],
  lab_blacksmith: [{ id: 1377, rate: 250 }, { id: 1370, rate: 200 }, { id: 1528, rate: 150 },
    { id: 13156, rate: 150 }, { id: 13160, rate: 100 }],
  lab_assassin: [{ id: 1254, rate: 250 }, { id: 1256, rate: 200 }, { id: 1258, rate: 150 }, { id: 1262, rate: 100 },
    { id: 1228, rate: 150 }, { id: 13046, rate: 100 }, { id: 13001, rate: 150 },
    { id: 13301, rate: 150 }, { id: 13303, rate: 100 }],
  // The two other Archer specializations share the Hunter's loot pool.
  lab_hunter: [{ id: 1718, rate: 250 }, { id: 1722, rate: 200 }, { id: 1734, rate: 150 }, { id: 1724, rate: 100 },
    { id: 1909, rate: 150 }, { id: 1913, rate: 100 }, { id: 1958, rate: 150 }, { id: 1964, rate: 100 }],
};

const labels = {
  [BIOLAB_NAME]: ["Biolabs B1", "活體實驗研究所 地下1樓"],
  "Un viejo conocido": ["An Old Acquaintance", "故人"],
  "Dark Thief": ["Dark Thief", "闇●盜賊"], "Dark Archer": ["Dark Archer", "闇●弓箭手"],
  "Dark Merchant": ["Dark Merchant", "闇●商人"], "Dark Acolyte": ["Dark Acolyte", "闇●服事"],
  "Dark Mage": ["Dark Mage", "闇●魔法師"], "Dark Swordsman": ["Dark Swordsman", "闇●劍士"],
  "Dark Knight": ["Dark Knight", "闇●騎士"], "Dark Priest": ["Dark Priest", "闇●祭司"],
  "Dark Wizard": ["Dark Wizard", "闇●巫師"],
  "Dark Blacksmith": ["Dark Blacksmith", "闇●鐵匠"], "Dark Assassin": ["Dark Assassin", "闇●刺客"],
  "Dark Hunter": ["Dark Hunter", "闇●獵人"],
  "Shadow Step": ["Shadow Step", "暗影步"], "Venom Slash": ["Venom Slash", "毒刃"],
  "Double Strafe": ["Double Strafe", "二連矢"], "Arrow Shower": ["Arrow Shower", "箭雨"],
  "Hammer Fall": ["Hammer Fall", "大地之擊"],
  "Axe Tornado": ["Axe Tornado", "旋風斧"], "Katar Rush": ["Katar Rush", "拳刃連擊"],
  "Hunter's Volley": ["Hunter's Volley", "獵人齊射"],
  "Knight's Charge": ["Knight's Charge", "騎士衝鋒"], "Knight's Slash": ["Knight's Slash", "騎士斬擊"],
  "Pillars of Light": ["Pillars of Light", "聖光柱"],
  "Fire Rain": ["Fire Rain", "火焰雨"],
  "Knight's Sweep": ["Knight's Sweep", "騎士橫掃"], "Sacred Judgment": ["Sacred Judgment", "神聖審判"],
  "Flame Nova": ["Flame Nova", "火焰新星"],
};

export function biolabText(lang, key) {
  if (!Object.hasOwn(labels, key)) return;
  if (lang === "zh-TW") return labels[key][1];
  return lang === "es" ? key : labels[key][0];
}
