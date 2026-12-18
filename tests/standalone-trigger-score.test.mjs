import assert from "node:assert/strict";
import test from "node:test";
import { createTriggeredSkill } from "../ro-survivors-frontend-2026-12-02/standalone-card-triggers.js";
import { scoreStatChanges, scoreTriggeredSkill } from "../ro-survivors-frontend-2026-12-02/standalone-gear-score.js";

const weights = { damageMult: 250, areaMult: 100, stunChance: 120 };
function spell(overrides = {}) {
  return {
    level: 3, dmgScale: 1,
    cfg: {
      dmg: level => level * 20, ticks: level => level + 1, area: level => level * 30,
      tickRadius: 50, ...overrides,
    },
    fire() { assert.fail("Scoring must not cast a skill"); },
  };
}
const score = skill => scoreTriggeredSkill(.1, skill, weights);

test("card regeneration keeps low scores and flattens continuously above 3 HP/s", () => {
  const rates = { ...weights, regen: 12, expMult: 60, damageReduction: 250, bossEliteMult: 70,
    endureReflect: 40, lifesteal: 300, dotDmg: 80 };
  const regen = (amount, card = true) => scoreStatChanges(
    { regen: 0, ext: {} }, { regen: amount, ext: {} }, rates, {}, card);
  assert.deepEqual([.5, 1, 2, 3, 5, 10].map(n => Math.round(regen(n))), [5, 7, 10, 12, 13, 14]);
  assert.ok(Math.abs(regen(3.0001) - regen(2.9999)) < .001);
  assert.ok(regen(5) - regen(3) > regen(7) - regen(5));
  assert.ok(regen(100) > regen(10) && regen(100) < 15);
  assert.equal(regen(5, false), 60);
  assert.equal(regen(-.5), -6);
});

test("the trigger's level drives the skill curves without granting a second flat level bonus", () => {
  const registry = { example: { create: () => spell() } };
  const make = level => createTriggeredSkill(registry, { skill: "example", level });
  const low = make(1), high = make(5);
  assert.ok(score(high) > score(low));
  assert.equal(low.level, 1);
  const flat = spell({ dmg: () => 40, ticks: () => 1, area: () => 50 });
  assert.equal(score(flat), score({ ...flat, level: 5 }));
  assert.equal(scoreTriggeredSkill(0, low, weights), 0);
  assert.equal(scoreTriggeredSkill(.2, high, weights), 2 * score(high));
});

test("damage, impacts, blast radius and actual scatter each affect the score", () => {
  const normal = score(spell());
  assert.ok(score(spell({ dmg: () => 100 })) > normal);
  assert.ok(score({ ...spell(), dmgScale: 1.5 }) > normal);
  assert.ok(score(spell({ ticks: () => 6 })) > normal);
  assert.ok(score(spell({ tickRadius: 80 })) > normal);
  assert.ok(score(spell({ area: () => 120 })) > normal);
  assert.equal(score(spell({ scatter: false })), score(spell({ area: () => 0 })));
  assert.equal(score(spell({ ticks: () => 0 })), 0);
});

test("stun probability and duration count, and guaranteed stuns exclude simultaneous knockback", () => {
  const hitScore = hit => score(spell({ hit: () => hit }));
  const plain = hitScore({});
  const stun = hitScore({ stun: 1, stunChance: .1 });
  assert.equal(hitScore({ stun: 1, stunChance: 0 }), plain);
  assert.ok(stun > plain);
  assert.ok(hitScore({ stun: 1, stunChance: .2 }) > stun);
  assert.ok(hitScore({ stun: 2, stunChance: .1 }) > stun);
  assert.ok(hitScore({ stun: 1, stunChance: .1, knock: 90 }) > stun);
  assert.equal(hitScore({ stun: 1, knock: 90 }), hitScore({ stun: 1 }));
});
