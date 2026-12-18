// Rebuild stats from the base boss on resume. Store remaining game seconds,
// never an already-multiplied damage, movement or attack speed.
export const BOSS_FURY_MULTIPLIER = 2;
export const FURY_SECONDS = .6;

// Cooldowns count down at this rate. Attacks scheduled against the game
// clock divide their delays by it, including wind-up, repeated hits and recovery.
export const bossAttackRate = enemy =>
  (enemy.tierFury ? BOSS_FURY_MULTIPLIER : 1) * (enemy.frenzyUntil > 0 ? 2 : 1);

// Attack skills recover faster, but Frenzy cannot accelerate its own recast.
// Use game time so pausing or changing playback speed affects all timers alike.
export const DOPPELGANGER_FRENZY = Object.freeze({
  name: "Furia",
  cd: 10,
  range: 350,
  duration: 5,
  can: (game, enemy) => enemy.def.id === "doppelganger" && !enemy.dead &&
    !enemy.removed && !inFuryBurst(game, enemy) && !(enemy.frenzyReadyAt > game.time),
  run(game, enemy) {
    if (!DOPPELGANGER_FRENZY.can(game, enemy)) return 0;
    enemy.frenzyUntil = game.time + DOPPELGANGER_FRENZY.duration;
    enemy.frenzyReadyAt = game.time + DOPPELGANGER_FRENZY.cd;
    game.passiveFx("increase_agi", enemy);
    game.events.onBosses(game.bosses);
    return 0;
  },
});

export function expireDoppelgangerFrenzy(game, enemy) {
  if (enemy.frenzyUntil > 0 && enemy.frenzyUntil <= game.time + 1e-9) {
    enemy.frenzyUntil = 0;
    game.events.onBosses(game.bosses);
  }
}

function eligible(game, enemy) {
  return (enemy.def.boss === "mini" || enemy.def.boss === "mvp") &&
    !game.endless && !game.isStory && !game.script.arena && game.itemTier() >= 4;
}

const halfHealth = enemy => Math.max(1, Math.floor(enemy.maxHp / 2));
export const inFuryBurst = (game, enemy) => enemy?.furyUntil > game.time + 1e-9;

// Clamp before kill checks, floating numbers, damage statistics and lifesteal.
// Multiple poisons share a single tick, so include the damage already pending.
export function limitFuryDamage(game, enemy, damage, pending = 0) {
  if (!enemy.def.boss) return damage;
  if (enemy.tierFury) return inFuryBurst(game, enemy) ? 0 : damage;
  const available = enemy.hp - pending - halfHealth(enemy);
  if (damage < available || !eligible(game, enemy)) return damage;
  return Math.max(0, available);
}

function doubleStats(enemy) {
  enemy.tierFury = true;
  enemy.damage *= BOSS_FURY_MULTIPLIER;
  enemy.speedMult *= BOSS_FURY_MULTIPLIER;
  // Vengeance and totems restore damage from this baseline when they expire.
  if (enemy.t3Dmg) enemy.t3Dmg *= BOSS_FURY_MULTIPLIER;
}

export function activateBossFury(game, enemy) {
  if (enemy.tierFury || enemy.dead || enemy.removed || !(enemy.maxHp > 0) ||
      enemy.hp > halfHealth(enemy) || !eligible(game, enemy)) return false;
  enemy.hp = halfHealth(enemy);
  doubleStats(enemy);
  enemy.furyUntil = game.time + FURY_SECONDS;
  // A cancelled phase-one cast must not keep the boss locked after the burst.
  enemy.busyUntil = enemy.furyUntil;
  if (enemy.basicStrike) enemy.basicStrike = null;
  return true;
}

export function captureBossFury(game, enemy) {
  const saved = enemy.tierFury
    ? {tierFury:true, furyLeft:inFuryBurst(game, enemy) ? enemy.furyUntil - game.time : 0}
    : {};
  if (enemy.def.bossMelee && enemy.attackCd > 0) saved.meleeCooldown = enemy.attackCd;
  if (enemy.frenzyReadyAt > game.time) {
    saved.frenzyCooldownLeft = enemy.frenzyReadyAt - game.time;
    if (enemy.frenzyUntil > game.time) saved.frenzyLeft = enemy.frenzyUntil - game.time;
  }
  return saved;
}

export function restoreBossFury(game, enemy, saved) {
  if (enemy.def.bossMelee && Number.isFinite(saved.meleeCooldown) && saved.meleeCooldown > 0)
    enemy.attackCd = Math.min(enemy.def.bossMelee.interval, saved.meleeCooldown);
  if (enemy.def.id === "doppelganger" && Number.isFinite(saved.frenzyCooldownLeft) && saved.frenzyCooldownLeft > 0) {
    const cooldown = Math.min(saved.frenzyCooldownLeft, DOPPELGANGER_FRENZY.cd);
    enemy.frenzyReadyAt = game.time + cooldown;
    if (Number.isFinite(saved.frenzyLeft) && saved.frenzyLeft > 0)
      enemy.frenzyUntil = game.time + Math.min(saved.frenzyLeft, cooldown, DOPPELGANGER_FRENZY.duration);
  }
  // Do not heal a pre-T4 save already below half, replay the sound, or grant
  // another full invulnerability window when reloading during the animation.
  if (enemy.tierFury || !eligible(game, enemy) ||
      (saved.tierFury !== true && enemy.hp > halfHealth(enemy))) return 0;
  doubleStats(enemy);
  const left = saved.tierFury === true && Number.isFinite(saved.furyLeft)
    ? Math.max(0, Math.min(FURY_SECONDS, saved.furyLeft)) : 0;
  enemy.furyUntil = game.time + left;
  return left;
}
