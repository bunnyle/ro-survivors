// Fury speeds up the dial and recharge. Only the player is stopped on hit.
export const TIME_STOP = Object.freeze({
  name: "Detener el tiempo", cooldown: 10, range: 680, radius: 128,
  warning: 2.4, duration: 3,
});

function showDial(game, boss, x, y, duration, remaining) {
  const dial = game.zoneDecal("clock");
  dial.x = x;
  dial.y = y;
  dial.w = dial.h = 2 * TIME_STOP.radius;
  dial.progress = 1 - remaining / duration;
  game.clockCast = { boss, dial, duration, until: game.time + remaining, fury: boss.tierFury };
}

export function startTimeStop(game, boss, target, rate) {
  const {x, y} = target.aim();
  boss.face(x - boss.x, y - boss.y);
  boss.setState("attack");
  const duration = TIME_STOP.warning / rate;
  showDial(game, boss, x, y, duration, duration);
  // The combat engine divides the returned action time by the same rate.
  return TIME_STOP.warning;
}

function petrify(game, remaining) {
  const player = game.player;
  game.timeStopUntil = game.time + remaining;
  game.movePath = null;
  player.moving = false;
  player.sprite.timeStopped = true;
  // Also cancel the basic attack, queued echoes and in-progress spells.
  for (const weapon of game.weapons) {
    weapon.echo = null;
    if (weapon.casting) weapon.endCast(game, false);
  }
}

// Resolve after movement, using the position at the last tick of the dial.
export function updateClockCast(game, hit) {
  const {boss, dial, duration, until, fury} = game.clockCast;
  const cancelled = boss.dead || boss.removed || boss.tierFury !== fury || game.player.dead;
  if (!cancelled && game.time + 1e-9 < until) {
    dial.progress = 1 - (until - game.time) / duration;
    return;
  }
  dial.dispose();
  game.clockCast = null;
  if (cancelled || game.buffValue("immune") > 0 || game.pickShieldUntil > game.time) return;
  if (Math.hypot(game.player.x - dial.x, game.player.y - dial.y) > TIME_STOP.radius) return;
  petrify(game, TIME_STOP.duration);
  hit(game);
}

export function releaseTimeStop(game) {
  if (!game.player.dead && game.time + 1e-9 < game.timeStopUntil) return false;
  game.timeStopUntil = 0;
  game.player.sprite.timeStopped = false;
  game.player.hurtFlash = 0;
  game.player.sprite.tint = 0xffffff;
  return !game.player.dead;
}

function skillIndex(brain) {
  return brain.skills.findIndex(skill => skill.name === TIME_STOP.name);
}

export function captureTimeStop(game) {
  const saved = {};
  if (game.timeStopUntil > game.time) saved.left = game.timeStopUntil - game.time;
  const boss = game.bosses.find(unit => unit.def.id === "timeholder" && !unit.dead);
  if (boss) {
    const brain = game.bossBrains.get(boss);
    const cd = brain.ready[skillIndex(brain)];
    if (cd > 0) saved.cooldown = cd;
    const cast = game.clockCast;
    if (cast?.boss === boss && cast.fury === boss.tierFury && cast.until > game.time) {
      saved.dial = {x:cast.dial.x, y:cast.dial.y, left:cast.until - game.time};
    }
  }
  return Object.keys(saved).length ? {timeStop:saved} : {};
}

export function restoreTimeStop(game, saved, attackRate) {
  if (!saved) return;
  const bounded = (value, max) => Number.isFinite(value) && value > 0 ? Math.min(value, max) : 0;
  const left = bounded(saved.left, TIME_STOP.duration);
  if (left) petrify(game, left);
  const boss = game.bosses.find(unit => unit.def.id === "timeholder" && !unit.dead);
  if (!boss) return;
  const brain = game.bossBrains.get(boss), index = skillIndex(brain);
  const cd = bounded(saved.cooldown, TIME_STOP.cooldown);
  if (index >= 0 && cd) brain.ready[index] = cd;
  const duration = TIME_STOP.warning / attackRate(boss);
  const dial = saved.dial, remaining = bounded(dial?.left, duration);
  if (!left && remaining && Number.isFinite(dial.x) && Number.isFinite(dial.y)) {
    showDial(game, boss, dial.x, dial.y, duration, remaining);
    boss.busyUntil = game.clockCast.until;
  }
}

// Use the ground decal's UVs and world scale, including on slopes and at
// rotated camera angles. Progress comes from game time so pausing stops it.
export const clockFaceFragment = `
  uniform vec2 dims;
  uniform vec2 quad;
  uniform float progress;
  uniform float opacity;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * quad;
    float r = length(p);
    float radius = dims.x * 0.5;
    float aa = max(fwidth(r), 0.7);
    float inside = 1.0 - smoothstep(radius-aa, radius+aa, r);
    float angle = atan(-p.y, p.x + 0.00001);
    float tick = abs(fract(angle * 1.9098593 + 0.5) - 0.5);
    float marks = (1.0 - smoothstep(0.022,0.057,tick)) * smoothstep(radius-22.0, radius-19.0, r);
    float rim = 1.0 - smoothstep(1.8, 1.8+aa, abs(r-radius+2.0));
    float theta = progress * 6.2831853;
    vec2 hand = vec2(cos(theta), -sin(theta));
    float dist = length(p - hand * clamp(dot(p,hand), 0.0, radius-6.0));
    float needle = 1.0 - smoothstep(2.0, 2.0+aa, dist);
    float filled = step(mod(angle,6.2831853),theta);
    float gold = max(marks,rim);
    vec3 color = mix(vec3(.17,.07,.025),vec3(.8,.33,.025),filled*.56);
    color = mix(color, vec3(1.,.66,.08),gold);
    color = mix(color, vec3(1.,.96,.68),needle);
    gl_FragColor = vec4(color, opacity*inside*max(.51,max(gold,needle)));
  }`;

export const stoneFragment = `
  uniform sampler2D map;
  varying vec2 vUv;
  varying vec4 vColor;
  void main() {
    vec4 pixel = texture2D(map, vUv);
    if (pixel.a < 0.08) discard;
    float stone = dot(pixel.rgb,vec3(.299,.587,.114)) * .77 + .075;
    gl_FragColor = vec4(vec3(stone), pixel.a * vColor.a);
  }`;
