import assert from "node:assert/strict";

// Uses the native registries, saved character, wallet and combat loadout exposed
// only by the standalone browser test. No fixtures are stored in the shipped app.
export async function verifySkillJewels(page) {
  const report = await page.evaluate(async () => {
    const t = window.__roTest;
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const close = (n, expected, label) => check(Math.abs(n - expected) < 1e-8, label + ": " + n);
    const promoted = new Set(), advanced = new Set(), specs = new Set();
    const groups = (hero, color = "y") => t.skillJewels.groupsFor(hero, color);
    const validate = (hero, id, target) => {
      check(groups(hero).at(-1).entries.some(e => e.what === id), "Missing " + id);
      target.add(id);
      const recipe = t.skillJewels.lookup(id);
      check(recipe.utils.includes("haste"), "No cooldown option for " + id);
      const recipes = recipe.utils.map(util => "y." + id + "." + util);
      if (recipe.dmg) recipes.push("r." + id);
      for (const spec of recipes) {
        specs.add(spec);
        for (let q = 0; q < 5; q++) {
          const key = spec + "." + q, jewel = t.na(key);
          check(jewel && t.f_(jewel) === key && t.skillJewels.canCraft(hero, jewel), key);
          check(t.pg(jewel) > 0 && !/undefined|NaN/.test(t.yi(jewel)), "Bad preview " + key);
        }
      }
    };
    for (const {id: job, base, skills} of t.classes()) {
      const hero = {job, promotion: job, look: {gender: "m"}};
      for (const id of skills) {
        validate(hero, id, promoted);
        check(!t.skillJewels.canUse({job: base}, t.na("y." + id + ".haste.4")), "Early " + id);
      }
      for (const gender of job === "bard" ? ["m", "f"] : ["m"]) {
        const c = {...hero, look: {gender}};
        c.advancedJob = t.glastAdvancement(c)?.id;
        if (!c.advancedJob) continue;
        for (const {id} of t.advancedSkillsFor(c)) {
          validate(c, id, advanced);
          check(!t.skillJewels.canUse(hero, t.na("y." + id + ".haste.4")), "Early " + id);
        }
      }
    }
    const gypsy = {job:"bard", advancedJob:"gypsy", look:{gender:"f"}};
    check(t.skillJewels.canUse(gypsy, t.na("r.advanced_marionette.4")), "Shared performer skill");
    check(!t.skillJewels.canUse(gypsy, t.na("y.advanced_frost_joke.haste.4")), "Exclusive performer skill");
    check(t.skillJewels.canUse(gypsy, t.na("r.basic-mage.4")), "Universal basic ruby");
    for (const invalid of ["r.spear_quicken.0","y.safety_wall.duration.0","y.kaupe.duration.0",
      "y.potion_pitcher.duration.0","y.advanced_spiral.area.4","r.advanced_slim_pitcher.0",
      "r.advanced_concentration.0","y.advanced_spiral.duration.4","r.basic-knight.4"]) {
      check(!t.na(invalid), "Unsupported jewel " + invalid);
    }
    const c = t.make("knight");
    const stash = t.Pt();
    t.Yo({...stash, kafra: 10000, dust: 1000});
    const reject = async spec => {
      const before = JSON.stringify(t.Pt());
      let rejected = false;
      try { await t.PB(spec, c.id); } catch { rejected = true; }
      check(rejected && before === JSON.stringify(t.Pt()), "Invalid charge " + spec);
    };
    await reject("r.advanced_spiral");
    await reject("r.meteor_storm");
    await reject("y.shield_bash.pierce");
    const ruby = await t.PB("r.bowling_bash", c.id);
    const lord = t.st(c.id);
    lord.advancedJob = "lord_knight";
    t.io(lord);
    const citrine = await t.PB("y.advanced_concentration.duration", c.id);
    const sword = {...t.Lh(1105), tier: 3, quality: 5}, ring = {...t.Lh(2609), tier: 3, quality: 5};
    const wallet = t.Pt();
    check(wallet.kafra === 8000 && wallet.dust === 800, "Craft prices changed");
    t.Yo({...wallet, inventory: [...wallet.inventory, sword, ring]});
    t.saveLocalJewelSocket(c.id, sword.uid, 0, ruby);
    t.saveLocalJewelSocket(c.id, ring.uid, 0, citrine);
    const saved = t.st(c.id);
    saved.equipped = {weapon:sword.uid, acc1:ring.uid};
    t.io(saved);
    const after = t.st(c.id), loadout = t.yg(after);
    close(loadout.mods.bowling_bash.dmg, t.pg(t.na(ruby)), "Equipped ruby");
    close(loadout.mods.advanced_concentration.duration, t.pg(t.na(citrine)), "Equipped citrine");
    check(!loadout.advancedSkills.includes("advanced_concentration"), "Jewel taught a skill");
    const ordinary = {...after, advancedJob: undefined};
    check(!t.yg(ordinary).mods.advanced_concentration && t.gearScore(ordinary) < t.gearScore(after), "Locked GS");
    const foreign = {...after, job:"wizard", promotion:"wizard", advancedJob:"high_wizard"};
    check(!t.yg(foreign).mods.bowling_bash && !t.yg(foreign).mods.advanced_concentration, "Foreign bonus");
    const stacked = {...after, inventory:[
      {...sword, itemId:1163, jewels:["r.advanced_spiral.4","r.advanced_spiral.4"]},
      {...ring, jewels:["y.advanced_spiral.haste.4","y.advanced_spiral.haste.4"]},
    ], spec:1, talents:{"advanced_spiral.mastery":5}};
    const mods = t.yg(stacked).mods.advanced_spiral;
    close(mods.dmg, .4 + 2 * 2 * .12, "Two-handed rubies plus mastery");
    close(mods.cd, .15 + 2 * .12, "Stacked haste plus mastery");
    t.QU(c.id, () => {});
    return { ordinary:promoted.size, advanced:advanced.size, recipes:specs.size };
  });
  assert.equal(report.ordinary, 84);
  assert.equal(report.advanced, 73);
  const click = selector => page.locator("#jeweler " + selector).click({timeout:5000});
  await click('[data-tab="craft"]');
  await click('[data-col="y"]');
  await click('[data-what="advanced_concentration"]');
  await click('[data-util="duration"]');
  assert.deepEqual(await page.locator("#jw-content [data-jewel-job]").evaluateAll(nodes =>
    nodes.map(node => node.dataset.jewelJob)), ["swordsman","knight","lord_knight"]);
  const odds = await page.locator(".jw-odd small").allTextContents();
  assert.match(odds[0], /5%/);
  assert.match(odds[4], /15%/);
  await click('[data-col="r"]');
  await click('[data-what="advanced_spiral"]');
  await click('#jw-go');
  await page.locator(".jw-got").waitFor({timeout:5000});
  assert.equal(await page.evaluate(() => Object.entries(window.__roTest.Pt().jewels)
    .some(([key,n]) => key.startsWith("r.advanced_spiral.") && n === 1)), true);
  await click('[data-jewel-job="knight"]');
  await click('[data-what="bowling_bash"]');
  await click('[data-jewel-job="swordsman"]');
  await click('[data-what="bash"]');
  await click('#jw-close');
  report.combat = await page.evaluate(async () => {
    const t = window.__roTest, hero = t.st("browser-test");
    const gear = itemId => ({...t.Lh(itemId), tier:3, quality:5});
    const sword = gear(1163), ring = gear(2609), secondRing = gear(2608);
    hero.equipped = {weapon:sword.uid, acc1:ring.uid, acc2:secondRing.uid};
    hero.inventory = [sword, ring, secondRing];
    t.close();
    try {
      await t.start(hero, undefined, t.An, "prontera");
      const game = t.getWorld();
      await game.world3d.whenReady();
      t.app.ticker.stop();
      game.walk = null;
      const {x,y} = game.player;
      const target = game.spawnEnemy("poring", 1, false, {x:x+80,y});
      target.hp = target.maxHp = 1e8;
      target.hiddenUntil = 0;
      game.rebuildGrid();
      const hits = [], nativeDamage = game.damageEnemy;
      game.damageEnemy = function(enemy, amount, status) {
        hits.push(amount);
        return nativeDamage.call(this, enemy, amount, status);
      };
      return [false,true].map(fitted => {
        sword.jewels = fitted ? ["r.advanced_spiral.4","r.advanced_spiral.4"] : [];
        ring.jewels = fitted ? ["y.advanced_spiral.haste.4","y.advanced_spiral.haste.4"] : [];
        secondRing.jewels = fitted ? ["y.advanced_concentration.duration.4","y.advanced_concentration.duration.4"] : [];
        game.buffs.clear();
        game.loadout = t.yg(hero);
        game.recomputeStats();
        game.stats.haste = 0;
        const spiral = t.we.advanced_spiral.create();
        const cooldown = spiral.finalCooldown(game);
        spiral.fire(game, {kind:"enemy",e:target,all:[target]});
        const hit = hits.at(-1);
        t.we.advanced_concentration.create().fire(game, {kind:"self"});
        const duration = game.buffs.get("haste").until - game.time;
        secondRing.jewels = fitted ? ["y.brandish_spear.area.4","y.brandish_spear.area.4"] : [];
        sword.jewels = fitted ? ["r.brandish_spear.4"] : [];
        game.loadout = t.yg(hero);
        const mod = t.we.brandish_spear.create().mod(game);
        return {hit, cooldown, duration, area:game.stats.areaMult*(1+mod.area), power:1+mod.dmg};
      });
    } finally { t.close(); }
  });
  const [base, gems] = report.combat;
  const near = (a,b) => assert.ok(Math.abs(a-b)<1e-8, a+" != "+b);
  near(gems.hit/base.hit, 1.48);
  near(gems.cooldown, base.cooldown/1.24);
  near(gems.duration, base.duration*1.30);
  near(gems.area-base.area, .30);
  near(gems.power/base.power, 1.24);
  return report;
}
