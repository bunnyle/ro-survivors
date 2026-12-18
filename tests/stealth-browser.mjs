import assert from "node:assert/strict";

// Exercise the production skill hooks and hit resolution, including actual
// enemy warnings and projectiles. Only the isolated test character is changed.
export async function verifyStealth(page) {
  const result = await page.evaluate(async () => {
    const t = window.__roTest;
    const prepare = async path => {
      t.close();
      const c = t.make("assassin");
      const gear = t.Lh(1252, t.ig(1252, 1));
      c.inventory.push(gear);
      c.equipped.weapon = gear.uid;
      c.spec = 2;
      const ranks = path === "a"
        ? { p6: 2, s1a1: 3, s1a2: 3, s1a3: 1, s1af: 1, s2a1: 2, s2a2: 3, s2a3: 3 }
        : { p6: 1, s1b1: 3, s1b2: 3, s1b3: 2, s1bf: 1, s2b1: 3, s2b2: 3, s2b3: 2 };
      const points = { s1: 1, s2: 1, p0: 5, p1: 5, p2: 5, p3: 5, p4: 5, p5: 5, ...ranks };
      c.talents = Object.fromEntries(Object.entries(points).map(([id, rank]) => ["assassin.2." + id, rank]));
      await t.start(c, undefined, { ...t.An, bank: 1 }, "prontera");
      const w = t.getWorld();
      await w.world3d.whenReady();
      w.bossArena = true;
      w.state = "playing";
      w.god = false;
      w.pickShieldUntil = 0;
      w.stats.flee = 0;
      const target = w.spawnEnemy("poring", 1, false, { x: w.player.x + 55, y: w.player.y });
      target.hp = target.maxHp = 1e9;
      target.speedMult = 0;
      const basic = w.weapons.find(s => s.id === "atk_katar");
      const cloak = t.we.cloaking.create();
      cloak.timer = 0;
      w.weapons = [cloak];
      const tick = count => { for (let i = 0; i < count; i++) w.tick(1 / 60); };
      return { w, c, target, basic, cloak, tick };
    };

    try {
      const { w, target, basic, cloak, tick } = await prepare("a");
      const knife = t.we.venom_knife.create();
      for (let i = 0; i < 5; i++) cloak.applyUpgrade({ aspect: "duration", rarity: 0, amount: .25 });
      const hit = new Set(), logDamage = w.logDamage;
      w.logDamage = function (src, part, amount, ...args) {
        if (this.hiddenUntil > this.time && amount > 0) hit.add(src);
        return logDamage.call(this, src, part, amount, ...args);
      };
      basic.timer = knife.timer = 0;
      w.weapons.push(basic, knife);
      tick(45);
      w.weapons = [cloak];
      target.kx = target.ky = 0;
      target.x = w.player.x + 5;
      target.y = w.player.y;
      target.attackCd = 0;
      const safeHp = w.hp;
      let uninterrupted = true, earlyCrit = false;
      for (let i = 0; i < 2000; i++) {
        tick(1);
        if (w.hiddenUntil <= w.time) uninterrupted = false;
        if (w.buffValue("crit")) earlyCrit = true;
      }
      const protectedMelee = safeHp === w.hp && target.attackCd <= 0;
      target.x = w.player.x + 65;
      const { x, y } = w.player;
      const boss = w.spawnBoss("osiris", x + 80, y);
      const plague = w.spawnBoss("tarou_plague", x + 240, y);
      const circle = w.bossBrain(boss).skills[2], poison = w.bossBrain(plague).skills[1];
      w.bossBrains.clear();
      boss.speedMult = plague.speedMult = 0;
      boss.busyUntil = plague.busyUntil = w.time + 10;
      const aim = { aim: () => ({ x, y }), rnd: () => .9 };
      const before = w.hp;
      circle.run(w, boss, aim);
      tick(120);
      const area = before - w.hp;
      w.hp = w.stats.maxHp;
      poison.run(w, plague, aim);
      tick(75); // Let the first circle hit. Other circles land away from us.
      const afterImpact = w.hp;
      tick(96);
      const ground = afterImpact - w.hp;
      const hiddenAfterHits = w.hiddenUntil > w.time;
      w.god = true;
      cloak.timer = 100;
      tick(Math.ceil((w.hiddenUntil - w.time) * 60) + 1);
      const exitCrit = w.buffValue("crit");
      tick(121);
      const expiredCrit = w.buffValue("crit");

      const second = await prepare("b");
      const g = second.w;
      const sample = () => ["damage", "speed", "crit"].map(k => +g.buffValue(k).toFixed(4));
      // A direct attack launched before stealth must also check at impact.
      const arrow = () => g.enemyArrow(second.target, g.player.x, g.player.y, 300, 200);
      arrow();
      const startHp = g.hp;
      second.tick(30);
      const protectedRanged = g.hp === startHp;
      const active = sample();
      second.tick(240);
      const tail = sample();
      second.tick(120);
      const expired = sample();
      arrow();
      second.tick(30);
      const visibleDamage = startHp - g.hp;

      // Assassin Cross can combine the Katar tree with either Shadows or
      // Poison. Exercise actual casts with the two legal builds separately.
      const hero = { ...second.c, advancedJob: t.glastAdvancement(second.c).id, jobLevel: 70, spec: 0 };
      const mastery = "advanced_katar_mastery";
      const sampleOverlap = (secondarySpec, talents, other) => {
        g.buffs.clear();
        g.loadout = t.yg({ ...hero, secondarySpec, talents: {
          "assassin.0.p0": 5, [mastery + ".mastery"]: 1, ...talents,
        } });
        if (!g.loadout.advancedSkills.includes(mastery)) throw Error("Missing Advanced Katar Mastery");
        g.recomputeStats();
        g.rebuildGrid();
        const cast = id => {
          if (!t.we[id].create().release(g)) throw Error("Failed to cast " + id);
        };
        cast(mastery);
        g.time += .25;
        cast(other);
        const overlap = sample();
        g.time += 6.25;
        return [overlap, sample()];
      };
      const katarCloak = sampleOverlap(2, { "assassin.2.s1": 1 }, "cloaking");
      const katarPoison = sampleOverlap(1, {
        "assassin.1.s1": 1, "assassin.1.p0": 5, "assassin.1.p1": 5, "assassin.1.p2": 5,
        "assassin.1.s1b1": 3, "assassin.1.s1b2": 3,
      }, "enchant_poison");
      return { hit: [...hit], casts: cloak.casts, uninterrupted, earlyCrit, protectedMelee,
        area, ground, hiddenAfterHits, exitCrit, expiredCrit, protectedRanged, visibleDamage,
        active, tail, expired, katarCloak, katarPoison };
    } finally { t.close(); }
  });
  for (const id of ["atk_katar", "venom_knife"]) assert.ok(result.hit.includes(id), id + " must deal damage in stealth");
  assert.ok(result.casts >= 3 && result.uninterrupted, "upgraded Cloaking should chain seamlessly");
  assert.ok(result.protectedMelee && result.protectedRanged && result.visibleDamage > 0);
  assert.ok(result.area > 0 && result.ground > 0 && result.hiddenAfterHits, "area and periodic hits still apply");
  assert.equal(result.earlyCrit, false);
  assert.equal(result.exitCrit, .3);
  assert.equal(result.expiredCrit, 0);
  assert.deepEqual(result.active, [.35, .20, .04]);
  assert.deepEqual(result.tail, [.20, .12, .04]);
  assert.deepEqual(result.expired, [0, 0, 0]);
  assert.deepEqual(result.katarCloak, [[.20, .20, .08], [.12, 0, .08]]);
  assert.deepEqual(result.katarPoison, [[.12, .12, .08], [.12, .12, .08]]);
  return result;
}
