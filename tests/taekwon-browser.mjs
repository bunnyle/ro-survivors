// Exercise the shipped job, shop, promotion and combat code in an isolated save.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("../", import.meta.url);
const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", root), "utf8");
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], {cwd:fileURLToPath(root)});
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Game server timeout")), 15000);
    server.stdout.on("data", data => {
      const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once("error", reject);
  });
  browser = await chromium.launch({...(existsSync(chrome) ? {executablePath:chrome} : {}), args:["--enable-unsafe-swiftshader"]});
  const page = await browser.newPage({ locale:"zh-TW", serviceWorkers:"block" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType:"text/javascript", body:main + "\nwindow.testKnuckles = " + testKnuckles.toString()
  }));
  await page.goto(url, {waitUntil:"domcontentloaded"});
  await page.waitForFunction(() => window.testKnuckles && !document.querySelector("#sp-play").disabled, null, {timeout:120000});
  const measurements = await page.evaluate(() => window.testKnuckles());
  assert.deepEqual(errors, []);
  console.table(measurements);
} finally {
  server.kill();
  await browser?.close();
}

async function testKnuckles() {
  Es.ticker.stop();
  Gt.hide();
  function check(condition, message) { if (!condition) throw Error(message); }
  const create = (id, slot, gender) => {
    io({...OI("taekwon"), id, name:id, slot, job:"taekwon", look:{gender,hair:1,hairColor:0,cloth:0},
      record:II(), createdAt:Date.now(), level:60, jobLevel:50});
    return st(id);
  };
  const shared = [1803,1805,1809,1812,1813];
  const allowed = (job, id) => Ao({job}, Ae[id]);
  for (const id of [1801,1806,...shared]) {
    for (const job of ["taekwon","star_gladiator"]) {
      check(allowed(job,id), job + " cannot equip " + id);
      for (const gender of ["m","f"]) {
        const parts = await Ta(job, {gender,hair:1,hairColor:0,cloth:0}, {weapon:id});
        check(parts.body && parts.weaponType === "너클", "Missing kick animation or type for " + job);
      }
    }
    check(allowed("monk",id) === shared.includes(id), "Monk equipment changed");
    check(!allowed("soul_linker",id) && !allowed("swordsman",id), "Unintended knuckle job");
  }
  check(allowed("soul_linker",1601) && allowed("soul_linker",1607), "Soul Linker rods unavailable");
  const hero = create("kicker",0,"m");
  const starter = hero.inventory.find(item => item.uid === hero.equipped.weapon);
  check(starter?.itemId === 1801 && starter.owner === hero.id && Ae[1801].starter && k_.includes(1801), "Starter / buyback");
  check(Y5(hero,"armor")?.id === 2301, "Starter armor missing");
  const [reward] = NI(hero,"sunken_story");
  check(reward?.id === 1806 && reward.tier === 1 && !NI(hero,"sunken_story").length, "Story reward must be given once");
  io(hero);
  const shop = createStandaloneCollectionStore(collectionAdapters);
  Yo({...Pt(),kafra:100000});
  const offered = id => shop.catalog(id).gear.map(item => item.id);
  const before = offered(hero.id);
  check(shared.every(id=>before.includes(id)) && !before.includes(1801) && !before.includes(1806), "Shop selection");
  const purchase = shop.buyGear(hero.id,1809).item;
  const fighter = st(hero.id);
  check(X5(fighter,purchase.uid) && Aw(fighter,"star_gladiator"), "Equip and promote");
  check(st(hero.id).equipped.weapon === purchase.uid && shared.every(id=>offered(hero.id).includes(id)), "Star Gladiator lost gear");
  const caster = create("caster",1,"f");
  const story = {...Lh(1806,ig(1806,4)),tier:1,quality:4,affixes:[],refine:2};
  story.cards[0] = 4003;
  caster.inventory.push(story);
  check(X5(caster,story.uid) && Aw(caster,"soul_linker"), "Story gear and promotion");
  const promoted = st(caster.id);
  check(Y5(promoted,"weapon")?.id === 1601 && !X5(promoted,story.uid), "Soul Linker should use a rod");
  check(!offered(caster.id).some(id=>shared.includes(id)), "Soul Linker shop shows knuckles");
  const kept = promoted.inventory.find(item=>item.uid===story.uid);
  check(kept?.refine === 2 && kept.cards[0] === 4003, "Promotion lost equipment or cards");
  // Load an old Soul Linker save with the story knuckle still equipped.
  const saved = Tn();
  saved.find(entry => entry.id === caster.id).equipped.weapon = story.uid;
  sd(saved);
  check(st(caster.id).equipped.weapon === promoted.equipped.weapon, "Legacy save must reuse the rod");
  check(st(caster.id).inventory.filter(item=>item.itemId===1601 && item.owner===caster.id).length === 1, "Duplicate rod");
  check(qi.geffen_ghoul.some(item=>item.id===1809) && qi.doppelganger.some(item=>item.id===1813), "Geffen drops");

  // Same character, level, stats, skill ranks and target conditions for every sample.
  // Use the actual pre-variance skill damage, not a single random critical hit.
  const c = st(hero.id);
  c.stats.str = 40;
  await Zi(c, undefined, {...An,bank:1}, "prontera");
  await W.world3d.whenReady();
  check(W.basicAttack === "atk_knuckle", "Wrong basic attack");
  const target = W.spawnEnemy("poring",1,false,{x:W.player.x+35,y:W.player.y});
  W.rebuildGrid();
  let impact;
  W.damageEnemy = (enemy, damage) => {
    if (enemy === target) impact = damage * W.damageMultiplier();
  };
  const samples = [];
  for (const [id,tier] of [[0,0],[1801,0],[1806,1],[1809,2],[1813,3],[1813,4]]) {
    delete c.equipped.weapon;
    const quality = tier ? reward.quality : 0;
    if (id) {
      const item = {...Lh(id,ig(id,quality)),tier,quality,affixes:[]};
      c.inventory.push(item);
      c.equipped.weapon = item.uid;
    }
    W.loadout = yg(c);
    W.recomputeStats();
    const row = {id,tier,quality,atk:W.stats.atk};
    for (const key of ["tornado_kick","heel_drop","roundhouse","counter_kick"]) {
      const skill = we[key].create();
      const scale = 1 + skill.mod(W).dmg;
      check(Math.abs(scale / skill.power(W) / skill.dmgScale - 2.5) < 1e-6, "Unexpected kick multiplier " + key);
      row[key] = Math.round(skill.cfg.dmg(skill.level) * scale * W.damageMultiplier() * 100) / 100;
      check(row[key] > 0, "Invalid kick damage " + key);
      if (key === "tornado_kick") {
        impact = undefined;
        const before = W.scheduled.length;
        check(skill.fire(W), "Tornado Kick missed the target");
        for (const event of W.scheduled.splice(before)) event.fn();
        check(Math.abs(impact - row[key]) < .01, "Tornado Kick impact diverged from preview");
      }
    }
    samples.push(row);
  }
  check(samples[0].tornado_kick === samples[1].tornado_kick, "Starter must follow zero-stat starter rules");
  for (const key of ["tornado_kick","heel_drop","roundhouse","counter_kick"]) {
    check(samples[5][key] > samples[4][key], "T4 should improve the same T3 knuckle for " + key);
  }
  cl();
  return samples;
}
