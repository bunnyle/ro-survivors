// Ninja's Mirror Image (分身術): a clone takes the Ninja's place. Every monster that
// would go for the Ninja goes for the clone instead, and its hits land on the clone,
// until the clone's time is up or it runs out of life. Bosses are not fooled.
//
// The clone is the Ninja's stand-in target: the battle asks decoyFor() whenever a
// monster picks the player (or a party member) to chase. In a party the Ninja's
// position updates carry the clone (decoyPayload), so the host steers monsters to it
// and teammates see it; its hits are still taken on the Ninja's own game, where the
// player's hits are taken too.

export const MIRROR_IMAGE_ID = "mirror_image";
export const MIRROR_IMAGE = Object.freeze({
  cooldown: 14,
  maxLevel: 6,
  secs: 4,
  secsPerLevel: 0.5,
  // Clone life, as a share of the Ninja's max HP.
  hp: 1,
  hpPerLevel: 0.2,
  // Needs a monster this close to be worth casting.
  castRange: 400,
  fadeMs: 250,
  flashMs: 120,
  alpha: 0.6,
  tint: 0xa8c8ff,
  offset: 18,
  // A teammate's clone is dropped if their position updates stop mentioning it.
  remoteStaleMs: 1500,
});

// The card uses the Ninja's clone, but has fixed stats and its own cooldown.
export const MARIONETTE_MIRROR = Object.freeze({ secs: 2, cooldown: 8 });

// Effect rows for the skill's level-up cards: a tougher clone.
export const MIRROR_IMAGE_EFFECTS = Object.freeze([
  { key: "hp", label: "Vida del clon", base: MIRROR_IMAGE.hp, step: 0.1, byRarity: [1, 1, 2, 2, 3], fmt: "pct" },
]);

const comma = n => String(n).replace(".", ",");
const pct = n => Math.round(n * 100);

export function mirrorImageDesc(level) {
  const m = MIRROR_IMAGE;
  return level === 1
    ? `Un clon ocupa tu lugar durante ${comma(m.secs)} s: los monstruos que iban a por ti van a por él y sus golpes le dan a él. Tiene un ${pct(m.hp)}% de tu vida máxima; los jefes no se dejan engañar.`
    : `+${comma(m.secsPerLevel)} s y +${pct(m.hpPerLevel)}% de vida del clon.`;
}

// hp is the effect value (base plus card upgrades); levels add on top.
export function mirrorImageStats(level, { hp = MIRROR_IMAGE.hp, maxHp = 100, durationMult = 1 } = {}) {
  const m = MIRROR_IMAGE, extra = Math.max(0, level - 1);
  return {
    secs: (m.secs + m.secsPerLevel * extra) * durationMult,
    hp: Math.max(1, Math.round(maxHp * (hp + m.hpPerLevel * extra))),
  };
}

// The battle's hook: who a monster chases instead of `target` (the player or a party
// member's avatar). Bosses always go for the real one.
export function decoyFor(enemy, target) {
  const decoy = target?.mirrorDecoy;
  return decoy && !decoy.dead && !enemy?.def?.boss ? decoy : null;
}

// What the Ninja's position update says about the clone, if one is out.
export function decoyPayload(player) {
  const decoy = player?.mirrorDecoy;
  return decoy && !decoy.dead && !decoy.remote ? [Math.round(decoy.x), Math.round(decoy.y)] : undefined;
}

// Builders the battle code provides: makeClone(character) for a character that looks
// like it, view() for an empty effect-layer view, puff(world, x, y) for the puff when a
// clone appears or vanishes, and sound() for the cast.
let builders = null;
export function setMirrorImageBuilders(value) { builders = value; }

// Cast from the skill: returns false (no cast, no cooldown) with no monster around,
// or while a clone is still out.
export function castMirrorImage(world, level, skill, deps = builders) {
  if (!canSummon(world.player) || !world.nearestEnemy(MIRROR_IMAGE.castRange)) return false;
  const stats = mirrorImageStats(level, { hp: skill.eff("hp"), maxHp: world.stats.maxHp, durationMult: skill.dur(world) });
  summonMirrorImage(world, stats, deps);
  return true;
}

// An actual dodge supplies the trigger, even if the attacker was outside the
// skill's search range. A blocked attempt never spends or extends the cooldown.
export function castMarionetteOnDodge(world, deps = builders) {
  if (!world.stats.ext.marionette || world.marionetteReadyAt > world.time || !canSummon(world.player)) return false;
  summonMirrorImage(world, { hp: world.stats.maxHp, secs: MARIONETTE_MIRROR.secs }, deps);
  world.marionetteReadyAt = world.time + MARIONETTE_MIRROR.cooldown;
  return true;
}

function canSummon(player) {
  return player && !player.dead && !player.mirrorDecoy;
}

function summonMirrorImage(world, stats, deps) {
  const player = world.player;
  player.cast();
  deps.sound?.();
  world.addFx(createMirrorImage(world, deps.makeClone(player), player, stats, deps));
}

// Where a character faces, as a unit vector; standing still with no facing reads as
// facing the camera.
function facing(character) {
  const x = character.facingX || 0, y = character.facingY || 0, len = Math.hypot(x, y);
  return len ? [x / len, y / len] : [0, 1];
}

function placeClone(world, clone, from, x, y, deps) {
  [clone.facingX, clone.facingY] = facing(from);
  clone.x = x;
  clone.y = y;
  clone.sprite.alpha = MIRROR_IMAGE.alpha;
  clone.sprite.tint = MIRROR_IMAGE.tint;
  world.entityLayer.addChild(clone.view);
  clone.update(0, 0, 0);
  deps.puff?.(world, x, y);
}

// Fade the clone out, then report done (true) so the battle drops the effect.
function fadeStep(clone, fading, ms) {
  clone.sprite.alpha = MIRROR_IMAGE.alpha * Math.max(0, 1 - fading / MIRROR_IMAGE.fadeMs);
  if (fading < MIRROR_IMAGE.fadeMs) { clone.update(ms / 1000, 0, 0); return false; }
  clone.view.destroy?.({ children: true });
  return true;
}

// Both the skill and the card use this one local decoy slot and the same
// party synchronization. The clone stays a step behind the cast position.
export function createMirrorImage(world, clone, player, stats, deps = builders) {
  const m = MIRROR_IMAGE;
  const [fx, fy] = facing(player);
  placeClone(world, clone, player, player.x - fx * m.offset, player.y - fy * m.offset, deps);

  let flash = 0, fading = -1, age = 0;
  const decoy = {
    x: clone.x,
    y: clone.y,
    dead: false,
    mirror: true,
    hp: stats.hp,
    maxHp: stats.hp,
    // A monster's hit on the clone, with the damage it would have done to the Ninja.
    hit(damage) {
      if (decoy.dead) return;
      decoy.hp -= Math.max(0, damage || 0);
      flash = m.flashMs;
      if (decoy.hp <= 0) end();
    },
  };
  const end = () => {
    if (decoy.dead) return;
    decoy.dead = true;
    if (player.mirrorDecoy === decoy) player.mirrorDecoy = null;
    fading = 0;
    deps.puff?.(world, clone.x, clone.y);
  };
  player.mirrorDecoy = decoy;

  return {
    // The battle puts every effect's view on its effect layer; the clone itself
    // stands on the entity layer so it sorts with the characters.
    view: deps.view(),
    decoy,
    update(ms) {
      age += ms;
      if (!decoy.dead && (age >= stats.secs * 1000 || player.dead || player.mirrorDecoy !== decoy)) end();
      if (fading >= 0) return fadeStep(clone, (fading += ms), ms);
      flash = Math.max(0, flash - ms);
      clone.update(ms / 1000, 0, 0);
      clone.sprite.tint = flash > 0 ? 0xffffff : m.tint;
      return false;
    },
  };
}

// A teammate's position update: show, keep or drop their clone. avatar is the
// teammate's figure in this battle (avatar.player is the character drawn).
export function syncRemoteDecoy(world, avatar, payload, now = performance.now(), deps = builders) {
  const valid = Array.isArray(payload) && payload.length === 2 && payload.every(n => typeof n === "number" && Number.isFinite(n));
  const current = avatar.mirrorDecoy;
  if (!valid) {
    if (current) current.dead = true, avatar.mirrorDecoy = null;
    return null;
  }
  if (current && !current.dead) {
    current.seenAt = now;
    return current;
  }
  const source = avatar.player;
  if (!source || !deps) return null;
  const decoy = { x: payload[0], y: payload[1], dead: false, mirror: true, remote: true, seenAt: now };
  avatar.mirrorDecoy = decoy;
  const clone = deps.makeClone(source);
  placeClone(world, clone, source, decoy.x, decoy.y, deps);
  let fading = -1;
  world.addFx({
    view: deps.view(),
    decoy,
    update(ms, at = performance.now()) {
      if (fading < 0 && (decoy.dead || avatar.mirrorDecoy !== decoy || at - decoy.seenAt > MIRROR_IMAGE.remoteStaleMs)) {
        decoy.dead = true;
        if (avatar.mirrorDecoy === decoy) avatar.mirrorDecoy = null;
        fading = 0;
        deps.puff?.(world, clone.x, clone.y);
      }
      if (fading >= 0) return fadeStep(clone, (fading += ms), ms);
      clone.update(ms / 1000, 0, 0);
      return false;
    },
  });
  return decoy;
}
