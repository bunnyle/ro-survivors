// Awakening for the extended classes that have no 2nd job (Ninja, Gunslinger).
// Where other classes are promoted at the end of Prontera Castle, these awaken: the
// body of a 2nd job (more HP, the 2nd-job power growth, one more skill slot) and a
// Job Lv cap of 100, so they earn the same 100 talent points a 2nd job has (one
// point per Job Lv). Job Lv 51-100 cost the Job EXP of Job Lv 1-50 again, as a
// promoted character's 2nd job does.
//
// A character is awakened once it has cleared the castle, so characters that already
// had are awakened as they are; nothing new is saved.

export const AWAKENING_JOBS = Object.freeze(["ninja", "gunslinger"]);
export const AWAKENING = Object.freeze({
  stage: "prt_castle",
  firstCap: 50,
  jobCap: 100,
  // Base HP x2.5: Ninja 90 -> 225, Gunslinger 95 -> 238, in the range of 2nd jobs (205-380).
  hpMult: 2.5,
  // Counts as a 2nd job for power growth (x1.25) and skill slots (+1).
  rank: 2,
});

export const isAwakeningJob = job => AWAKENING_JOBS.includes(job);

export function isAwakened(character) {
  return !!character && isAwakeningJob(character.job) && !character.promotion
    && (character.stagesCleared ?? []).includes(AWAKENING.stage);
}

// The Job Lv cap for a character, given its class's own cap.
export function jobLevelCap(character, cap) {
  return isAwakened(character) ? AWAKENING.jobCap : cap;
}

// Only an awakened character repeats the earlier Job EXP curve above Job Lv 50.
export function jobExpLevel(level, character) {
  return isAwakened(character) && level > AWAKENING.firstCap ? level - AWAKENING.firstCap : level;
}

// A battle's look carries the awakening (see awakenedLook) for its stats.
export function awakenedLook(character) {
  return isAwakened(character);
}

export function awakenedRank(rank, look) {
  return look?.awakened ? Math.max(rank ?? 1, AWAKENING.rank) : rank ?? 1;
}

export function applyAwakenedBody(stats, look) {
  if (look?.awakened) stats.maxHp *= AWAKENING.hpMult;
  return stats;
}
