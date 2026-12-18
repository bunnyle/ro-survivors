// Glast Heim Castle (Lv 52–56): the stage after Labyrinth Forest. It plays on the
// client's own Glast Heim Churchyard (gl_chyard), Dark Lord's floor, with its BGM.
// Skeletons and zombies from earlier stages open the waves; Ghoul, Wraith and
// Khalitzburg, with their own client sprites and sounds, take over in the later ones.
export const GLAST_HEIM_WAVES = Object.freeze([
  { from: 0, to: 90, pool: ["skeleton", "zombie", "whisper"], perSecond: 1.2, maxAlive: 55 },
  { from: 90, to: 180, pool: ["skeleton", "skel_soldier", "zombie", "ghoul"], perSecond: 2, maxAlive: 97 },
  { from: 180, to: 330, pool: ["skel_soldier", "skel_archer", "ghoul", "wraith"], perSecond: 2.8, maxAlive: 138 },
  { from: 330, to: 480, pool: ["ghoul", "wraith", "skel_archer", "khalitzburg", "skel_soldier"], perSecond: 3.6, maxAlive: 193 },
  { from: 480, to: 600, pool: ["khalitzburg", "wraith", "ghoul", "skel_archer", "whisper"], perSecond: 4.6, maxAlive: 248 },
  { from: 600, to: 720, pool: ["khalitzburg", "wraith", "ghoul", "skel_archer", "skel_soldier"], perSecond: 5.6, maxAlive: 300 },
].map(wave => Object.freeze({ ...wave, pool: Object.freeze(wave.pool) })));

// Base EXP halves for every level the character is above the monster. Whisper
// (Lv 14) and the skeletons and zombies (Lv 26–27) keep those native levels on
// other stages, so here they count at the stage's Lv 52–56, in the order of
// their native levels. Monster strength comes from the stage's own scaling.
export const GLAST_HEIM_MOB_LEVELS = Object.freeze({
  whisper: 52, zombie: 52, skeleton: 53, skel_archer: 53, skel_soldier: 54, ghoul: 54, wraith: 55, khalitzburg: 56,
});

// Use the 3- and 6-minute encounter stats before difficulty scaling. HP here
// already includes the expedition adjustment. Shared monsters on other maps
// retain their native stats, skills and drops.
export const GLAST_HEIM_MINI_STATS = Object.freeze({
  skeleton_general: Object.freeze({ level: 54, hp: 1_400_000, damage: 94 }),
  abysmal_knight: Object.freeze({ level: 55, hp: 1_700_000, damage: 97 }),
});
