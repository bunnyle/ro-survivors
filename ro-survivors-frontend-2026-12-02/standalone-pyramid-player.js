// Run-scoped player state that ordinary weapon upgrade records do not include.
const finite = value => Number.isFinite(value);
const positive = value => finite(value) && value >= 0 ? value : 0;
const left = (until, now) => positive(until - now);
const text = value => typeof value === "string" ? value : undefined;
const validKey = key => typeof key === "string" && key.length > 0 && !Object.hasOwn(Object.prototype, key);

export function capturePyramidPlayer(game) {
  if (game.stageId !== "pyramid") return;
  const buffs = [];
  for (const [key, buff] of game.buffs) {
    if (!validKey(key) || !finite(buff.value) || !(buff.until > game.time)) continue;
    buffs.push({ key, value: buff.value, charges: buff.charges === true,
      permanent: buff.until === Infinity, remaining: left(buff.until, game.time),
      total: finite(buff.total) ? buff.total : undefined, skill: text(buff.skill),
      stacks: finite(buff.stacks) ? buff.stacks : undefined });
  }
  const occurrences = new Map();
  const weapons = game.weapons.flatMap(weapon => {
    const ordinal = occurrences.get(weapon.id) ?? 0;
    occurrences.set(weapon.id, ordinal + 1);
    if (!finite(weapon.timer)) return [];
    return [{ id: weapon.id, ordinal, timer: Math.max(0, weapon.timer),
      cdTotal: finite(weapon.cdTotal) ? weapon.cdTotal : undefined,
      cdExtra: finite(weapon.cdExtra) ? weapon.cdExtra : undefined,
      casts: Number.isSafeInteger(weapon.casts) && weapon.casts >= 0 ? weapon.casts : undefined,
      waiting: typeof weapon.waiting === "boolean" ? weapon.waiting : undefined }];
  });
  return { v: 1, buffs, weapons,
    hidden: left(game.hiddenUntil, game.time), hideTotal: positive(game.hideTotal),
    pendingReveal: game.hiddenUntil > game.time && game.pendingReveal
      ? { ...game.pendingReveal } : undefined,
    charge: left(game.chargeUntil, game.time), chargeLevel: positive(game.chargeLevel),
    fire: left(game.fireUntil, game.time), shield: left(game.pickShieldUntil, game.time),
    deityOpen: game.pyramidDeityOpen === true && game.state === "levelup" };
}

export function restorePyramidPlayer(game, saved) {
  if (game.stageId !== "pyramid" || saved?.v !== 1) return;
  for (const buff of Array.isArray(saved.buffs) ? saved.buffs : []) {
    if (!validKey(buff?.key) || !finite(buff.value)) continue;
    const charges = buff.charges === true, permanent = buff.permanent === true;
    const duration = positive(buff.remaining);
    if (!permanent && !duration) continue;
    game.buffs.set(buff.key, { value: buff.value, until: permanent ? Infinity : game.time + duration,
      total: finite(buff.total) ? buff.total : permanent ? Infinity : duration,
      skill: text(buff.skill), stacks: finite(buff.stacks) ? buff.stacks : undefined,
      ...(charges ? { charges: true } : {}) });
  }
  const occurrences = new Map(), weapons = Array.isArray(saved.weapons) ? saved.weapons : [];
  for (const weapon of game.weapons) {
    const ordinal = occurrences.get(weapon.id) ?? 0;
    occurrences.set(weapon.id, ordinal + 1);
    const stored = weapons.find(entry => entry?.id === weapon.id && entry.ordinal === ordinal);
    if (!stored) continue;
    if (finite(stored.timer) && stored.timer >= 0) weapon.timer = stored.timer;
    for (const field of ["cdTotal", "cdExtra"]) if (finite(stored[field])) weapon[field] = stored[field];
    if (Number.isSafeInteger(stored.casts) && stored.casts >= 0) weapon.casts = stored.casts;
    if (typeof stored.waiting === "boolean") weapon.waiting = stored.waiting;
  }
  const hidden = positive(saved.hidden), charge = positive(saved.charge);
  const fire = positive(saved.fire), shield = positive(saved.shield);
  if (hidden) {
    game.hidePlayer(hidden);
    game.hideTotal = positive(saved.hideTotal) || hidden;
    if (saved.pendingReveal) {
      game.pendingReveal = {
        cloaking: saved.pendingReveal.cloaking === true,
        hiding: saved.pendingReveal.hiding === true,
      };
    }
  }
  if (charge) game.chargeWeapon(positive(saved.chargeLevel), charge);
  if (fire) game.igniteWeapon(fire);
  if (shield) game.pickShield(shield);
}

export function restorePyramidDeityChoice(game, saved, hand) {
  if (game.stageId !== "pyramid" || saved?.v !== 1 || saved.deityOpen !== true
      || game.state !== "playing" || game.player.dead || hand || !game.needsSkillDeity()) return false;
  return game.askSkillDeity();
}

export function finishPyramidDeityChoice(game) {
  if (game.stageId === "pyramid" && !game.banking && game.pendingLevelUps > 0) {
    game.state = "playing";
    game.openLevelUp();
  } else game.levelsDone();
}
