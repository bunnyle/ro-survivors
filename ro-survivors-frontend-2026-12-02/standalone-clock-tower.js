export const CLOCK_TOWER_ID = "clock_tower";
export const CLOCK_TOWER_NAME = "Torre del Reloj de Al De Baran";

// Clock and Elder inhabit c_tower2. The other sprites come from the adjoining
// Clock Tower floors. The enraged variant shares Clock's directional actions.
export const CLOCK_TOWER_MONSTERS = [
  { id: "punk", name: "Punk", level: 60, hp: 2288, speed: 135, damage: 32, exp: 16, radius: 14 },
  { id: "rideword", name: "Rideword", level: 61, hp: 2519, speed: 146, damage: 33, exp: 17, radius: 15 },
  { id: "clock", name: "Clock", level: 62, hp: 3960, speed: 86, damage: 38, exp: 20, radius: 22 },
  { id: "alarm", name: "Alarm", level: 63, hp: 3432, speed: 115, damage: 36, exp: 19, radius: 20 },
  { id: "elder", name: "Elder", level: 64, hp: 3091, speed: 104, damage: 39, exp: 19, radius: 18 },
  { id: "angry_clock", name: "Angry Clock", sprite: "clock", level: 62, hp: 1782000, speed: 108, damage: 107, exp: 1100, radius: 32, scale: 1.4, boss: "mini" },
  { id: "c_tower_manager", name: "Clock Tower Manager", level: 63, hp: 2277000, speed: 110, damage: 122, exp: 1500, radius: 30, scale: 1.25, boss: "mini" },
  { id: "timeholder", name: "Timeholder", level: 64, hp: 4675000, speed: 112, damage: 148, exp: 4000, radius: 40, boss: "mvp", lootRolls: 2 },
];

export const CLOCK_TOWER_TRAITS = {
  punk: ["plant", "wind", "small"], rideword: ["formless", "neutral", "small"],
  clock: ["formless", "earth", "medium"], angry_clock: ["formless", "earth", "medium"],
  alarm: ["formless", "neutral", "medium"], elder: ["demihuman", "neutral", "large"],
  c_tower_manager: ["formless", "neutral", "large"], timeholder: ["demon", "neutral", "large"],
};

export const CLOCK_TOWER_STAGE = {
  map: "c_tower2", bgm: CLOCK_TOWER_ID, runLength: 720, mvpTime: 180, jobCap: 100, jobExp: 4, mobExp: 2.6,
  // Local GAT cells. Start on the eastern dial. Timeholder enters from the north.
  start: [107, 68], mvpAt: [72, 34],
  waves: [
    { from: 0, to: 90, pool: ["punk", "rideword", "clock"], perSecond: 1.3, maxAlive: 58 },
    { from: 90, to: 180, pool: ["clock", "rideword", "alarm", "punk"], perSecond: 2, maxAlive: 92 },
    { from: 180, to: 360, pool: ["clock", "elder", "rideword", "clock"], perSecond: 2.8, maxAlive: 135 },
    { from: 360, to: 540, pool: ["alarm", "punk", "elder", "clock", "alarm"], perSecond: 3.6, maxAlive: 190 },
    { from: 540, to: 720, pool: ["rideword", "clock", "alarm", "elder"], perSecond: 4.2, maxAlive: 225 },
  ],
  bosses: [{ t: 180, id: "angry_clock" }, { t: 360, id: "c_tower_manager" }, { t: 540, id: "timeholder" }],
  // Wave normalization cancels a uniform change to base HP. Raise the reference
  // HP by the same 10%, without increasing the shared damage multiplier.
  mobCurve: { like: "payon_cave", mult: 1.3 * 1.15 * 1.1 * 1.12 ** 6, hpMult: 1.1 },
  ramp: { hp: .104, damage: .3, gems: .25, full: 450, early: { hp: .24, until: 60 } },
  climb: 2.059, hpClimb: 2.091, mobHp: .791, mobAtk: .857, mobDmg: .75, gemExp: 1.38,
};

export const CLOCK_TOWER_GEAR = {
  punk: [{ id: 2504, rate: 24 }, { id: 2253, rate: 5 }],
  rideword: [{ id: 2260, rate: 12 }, { id: 2607, rate: 15 }],
  clock: [{ id: 2329, rate: 30 }, { id: 2246, rate: 5 }],
  alarm: [{ id: 2411, rate: 18 }, { id: 2607, rate: 20 }],
  elder: [{ id: 1612, rate: 30 }, { id: 2252, rate: 8 }],
  angry_clock: [{ id: 2246, rate: 150 }, { id: 2114, rate: 100 }],
  c_tower_manager: [{ id: 2108, rate: 150 }, { id: 2615, rate: 100 }],
  timeholder: [{ id: 2235, rate: 250 }, { id: 1648, rate: 200 }, { id: 2509, rate: 150 }, { id: 2616, rate: 100 }],
};

const names = {
  [CLOCK_TOWER_NAME]: ["Al De Baran Clock Tower", "艾爾帕蘭鐘塔", "Torre do Relógio de Al De Baran", "アルデバラン時計塔"],
  "Sala central": ["Central Hall", "中央大廳", "Salão Central", "中央ホール"],
  Punk: ["Punk", "朽魔", "Punk", "パンク"],
  Rideword: ["Rideword", "飛行魔書", "Rideword", "ライドワード"],
  Clock: ["Clock", "古鐘魔", "Relógio", "クロック"],
  Alarm: ["Alarm", "鐘怪", "Alarme", "アラーム"],
  Elder: ["Elder", "邪靈魔導士", "Ancião", "エルダー"],
  "Angry Clock": ["Angry Clock", "憤怒古鐘魔", "Relógio Furioso", "怒りのクロック"],
  "Clock Tower Manager": ["Clock Tower Manager", "鐘塔守護者", "Gerente da Torre", "時計塔管理者"],
  Timeholder: ["Timeholder", "時間支配者", "Guardião do Tempo", "タイムホルダー"],
  "Golpe de péndulo": ["Pendulum Strike", "鐘擺重擊", "Golpe do Pêndulo", "振り子の一撃"],
  "Campanada": ["Chime", "整點鐘聲", "Badalada", "時の鐘"],
  "Alarma general": ["Sound the Alarm", "召喚鐘怪", "Alarme Geral", "アラーム召喚"],
  "Engranajes": ["Grinding Gears", "齒輪碾壓", "Engrenagens", "歯車の圧砕"],
  "Detener el tiempo": ["Time Stop", "時間暫停", "Parar o Tempo", "時間停止"],
  "Petrificación (3 s)": ["Petrified (3s)", "暫停", "Petrificação (3 s)", "石化（3秒）"],
  "Doble péndulo": ["Double Pendulum", "鐘擺連擊", "Pêndulo Duplo", "振り子連撃"],
  "Medianoche": ["Midnight", "午夜十二刻", "Meia-noite", "真夜中の十二針"],
};
const languages = { en: 0, "zh-TW": 1, "pt-BR": 2, ja: 3 };
export function clockTowerText(lang, key) {
  return Object.hasOwn(names, key) ? names[key][languages[lang]] : undefined;
}
