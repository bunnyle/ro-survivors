import assert from "node:assert/strict";
import test from "node:test";
import { extendStealth, resolveReveal, effectiveBuff, visibleBuffs, buffKey }
  from "../ro-survivors-frontend-2026-12-02/standalone-stealth.js";
import { capturePyramidPlayer, restorePyramidPlayer }
  from "../ro-survivors-frontend-2026-12-02/standalone-pyramid-player.js";

function fixture() {
  return {
    stageId: "pyramid", time: 0, hiddenUntil: 0, buffs: new Map(),
    weapons: [{ id: "hiding", eff: () => .1, dur: () => 1.45 }],
    stats: { ext: { cloakCrit: .3 }, hideFan: 3 },
    hidePlayer(seconds, skill) { extendStealth(this, seconds, skill); },
    addBuff(key, value, total, skill) {
      this.buffs.set(buffKey(key, skill), { value, total, until: this.time + total, skill });
    },
  };
}

test("Hiding and Cloaking share one reveal in either order, even after a Pyramid checkpoint", () => {
  for (const shortFirst of [true, false]) {
    const w = fixture();
    const casts = [[9.8, "cloaking"], [1.8, "hiding"]];
    if (shortFirst) casts.reverse();
    w.hidePlayer(...casts[0]);
    w.time = 1;
    w.hidePlayer(...casts[1]);
    assert.equal(w.hiddenUntil, shortFirst ? 10.8 : 9.8);
    assert.equal(w.hideTotal, 9.8);
    w.time = 3;
    const saved = JSON.parse(JSON.stringify(capturePyramidPlayer(w)));
    const resumed = fixture();
    resumed.time = 20;
    restorePyramidPlayer(resumed, saved);
    let throws = 0;
    const fan = (world, amount) => {
      assert.equal(world, resumed);
      assert.equal(amount, 3);
      throws++;
    };
    resumed.time = resumed.hiddenUntil - .01;
    resolveReveal(resumed, 4, fan);
    assert.equal(throws, 0);
    assert.equal(resumed.buffs.size, 0);
    resumed.time = resumed.hiddenUntil;
    resumed.hidePlayer(4, "cloaking"); // same-frame refresh
    resolveReveal(resumed, 4, fan);
    assert.equal(resumed.buffs.size, 0);
    resumed.time += 4;
    resolveReveal(resumed, 4, fan);
    assert.equal(effectiveBuff(resumed, "crit").value, .3);
    assert.equal(effectiveBuff(resumed, "ambush").total, 5.8);
    resumed.time += 2;
    resolveReveal(resumed, 4, fan);
    assert.equal(throws, 1);
    assert.equal(effectiveBuff(resumed, "crit"), undefined);
  }
});

test("Cloaking, its talents and Shadowstep keep separate timers and one effective HUD value", () => {
  for (const reversed of [true, false]) {
    const w = fixture();
    const effects = [
      ["cloakDamage", .35, 4, "cloaking"], ["damage", .20, 6, "cloaking"],
      ["damage", .02, 2.5, "shadowstep"], ["speed", .50, 2.5, "shadowstep"],
      ["cloakSpeed", .20, 4, "cloaking"], ["speed", .12, 6, "cloaking"],
    ];
    if (reversed) effects.reverse();
    for (const effect of effects) w.addBuff(...effect);
    const resumed = fixture();
    restorePyramidPlayer(resumed, JSON.parse(JSON.stringify(capturePyramidPlayer(w))));
    for (const game of [w, resumed]) {
      for (const [time, damage, speed] of [[0, .35, .5], [2.5, .35, .2], [4, .2, .12], [6, 0, 0]]) {
        game.time = time;
        assert.equal(effectiveBuff(game, "damage")?.value ?? 0, damage);
        assert.equal(effectiveBuff(game, "speed")?.value ?? 0, speed);
        const hud = [...visibleBuffs(game)];
        assert.equal(hud.length, time < 6 ? 2 : 0);
        for (const [key, value] of hud) assert.equal(value, effectiveBuff(game, key));
      }
    }
  }
});

test("Cloaking's crit bonus expires independently, ordinary effects retain existing rules", () => {
  const w = fixture();
  w.addBuff("crit", .06, 8, "other");
  w.addBuff("crit", .04, 6, "cloaking");
  w.addBuff("cloakExitCrit", .30, 2, "cloaking");
  assert.equal(effectiveBuff(w, "crit").value, .30);
  w.time = 2;
  assert.equal(effectiveBuff(w, "crit").value, .06);
  w.addBuff("crit", .02, 8, "other");
  assert.equal(effectiveBuff(w, "crit").value, .04);
  w.time = 6;
  assert.equal(effectiveBuff(w, "crit").value, .02);
  w.addBuff("speed", .5, 4, "one");
  w.addBuff("speed", .1, 4, "two");
  assert.equal(effectiveBuff(w, "speed").value, .1);
});

test("Advanced Katar Mastery outlasts Deadly Poison and protects against a weaker crit bonus", () => {
  for (const reversed of [true, false]) {
    const w = fixture();
    const effects = [
      ["damage", .12, 8, "advanced_katar_mastery"], ["crit", .08, 8, "advanced_katar_mastery"],
      ["damage", .30, 6, "advanced_deadly_poison"], ["crit", .06, 9, "enchant_poison"],
    ];
    if (reversed) effects.reverse();
    for (const effect of effects) w.addBuff(...effect);
    for (const [time, damage, crit] of [[0, .30, .08], [6, .12, .08], [8, 0, .06], [9, 0, 0]]) {
      w.time = time;
      assert.equal(effectiveBuff(w, "damage")?.value ?? 0, damage);
      assert.equal(effectiveBuff(w, "crit")?.value ?? 0, crit);
    }
  }
});
