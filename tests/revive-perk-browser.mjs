import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = fileURLToPath(new URL("../", import.meta.url));
const artifacts = new URL("../test-results/revive-perk/", import.meta.url);
await mkdir(artifacts, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: repo });
const url = await new Promise((resolve, reject) => {
  let output = "";
  const timeout = setTimeout(() => reject(new Error("Local server did not start")), 10000);
  server.stdout.on("data", data => {
    output += data;
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) { clearTimeout(timeout); resolve(match[0]); }
  });
  server.once("error", reject);
});

// Test controls are response-only and run in an isolated browser profile.
const hook = `
window.__reviveTest={
 world:()=>W,
 grant(){const a=wa();a.perks={...a.perks,revive:1};ad(a)},
 setKafra(n){const a=Pt();a.kafra=n;Yo(a)},
 kafra:()=>Ho(),
 async start(id){
  cl();Gt.hide();
  const job='mage';
  const c={...OI(job),id,name:'復活測試',slot:0,job,
   look:{gender:'f',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:10,jobLevel:5};
  io(c);await Zi(st(c.id),void 0,{...An,pace:1},'prontera');
  await W.world3d.whenReady();yt.update();W.renderWorld();
 },
 // The same death the damage path causes: HP 0, the fall, then the short death timer.
 kill(){W.hp=0;W.player.die();W.deathTimer=.05;for(let i=0;i<20&&W.state!=="over";i++)W.tick(Is.STEP)},
 runs:id=>st(id).record.runs,
};`;

let browser, page;
try {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    headless: true, args: ["--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-TW", serviceWorkers: "block" });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__reviveTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });

  const gameOver = page.locator("#gameover");
  const revive = page.locator("#btn-revive");
  const restart = page.locator("#btn-restart");
  const state = () => page.evaluate(() => {
    const w = window.__reviveTest.world();
    return { state: w.state, dead: w.player.dead, hp: w.hp, maxHp: w.stats.maxHp, left: w.perksLeft.revive };
  });

  await page.evaluate(() => window.__reviveTest.grant());
  // The hero is Base Lv 10 / Job Lv 5, so a revive costs 50 × (10 + 5) = 750 Kafra Points.
  await page.evaluate(() => window.__reviveTest.setKafra(1000));
  await page.evaluate(() => window.__reviveTest.start("revive-a"));
  assert.equal((await state()).left, 1, "the bought perk is loaded into the run");

  // First death: results are shown but not settled, with Revive and End run.
  await page.evaluate(() => window.__reviveTest.kill());
  await gameOver.waitFor({ state: "visible" });
  assert.equal(await page.locator("#go-title").textContent(), "你死了");
  assert.equal((await revive.textContent()).trim(), "👼 復活 · 750 卡普拉點數");
  assert.equal(await revive.isEnabled(), true);
  await page.keyboard.press("Space");
  assert.equal(await revive.isVisible(), true, "Space must not decline the revive offer");
  assert.match(await page.locator(".go-revive-note").textContent(), /擁有 1,000 卡普拉點數/);
  assert.equal((await restart.textContent()).trim(), "結算");
  assert.equal(await page.locator("#go-stats .go-exp").count(), 0, "EXP is not shown before settling");
  assert.equal(await page.evaluate(() => window.__reviveTest.runs("revive-a")), 0, "the run is not settled yet");
  await page.waitForTimeout(500); // let the results window finish fading in
  await page.screenshot({ path: fileURLToPath(new URL("death-offer.png", artifacts)) });

  // Revive: pays 750, back in the run at full HP with the perk spent.
  await revive.click();
  await gameOver.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => window.__reviveTest.kafra()), 250);
  const back = await state();
  assert.deepEqual({ ...back, maxHp: undefined, hp: undefined }, { state: "playing", dead: false, left: 0, maxHp: undefined, hp: undefined });
  assert.equal(back.hp, back.maxHp);
  assert.equal(await revive.count(), 0);
  await page.screenshot({ path: fileURLToPath(new URL("revived.png", artifacts)) });

  // Second death in the same run: no offer left, it settles straight away.
  await page.evaluate(() => window.__reviveTest.kill());
  await gameOver.waitFor({ state: "visible" });
  assert.equal(await revive.count(), 0);
  assert.equal((await restart.textContent()).trim(), "返回角色");
  assert.equal(await page.locator("#go-stats .go-exp").count(), 1);
  assert.equal(await page.evaluate(() => window.__reviveTest.runs("revive-a")), 1);

  // A new run with only 250 Kafra Points left: the button is disabled, and End run settles without paying.
  await page.evaluate(() => window.__reviveTest.start("revive-b"));
  await page.evaluate(() => window.__reviveTest.kill());
  await gameOver.waitFor({ state: "visible" });
  assert.equal(await revive.isDisabled(), true);
  assert.match(await page.locator(".go-revive-note").textContent(), /擁有 250 卡普拉點數.*你的卡普拉點數不足。/);
  await page.waitForTimeout(500);
  await page.screenshot({ path: fileURLToPath(new URL("not-enough-kafra.png", artifacts)) });
  await restart.click();
  await page.waitForFunction(() => document.querySelector("#go-stats .go-exp"));
  assert.equal(await revive.count(), 0);
  assert.equal((await restart.textContent()).trim(), "返回角色");
  assert.equal(await page.evaluate(() => window.__reviveTest.runs("revive-b")), 1);
  assert.equal(await page.evaluate(() => window.__reviveTest.kafra()), 250);
  await page.screenshot({ path: fileURLToPath(new URL("settled.png", artifacts)) });

  assert.deepEqual(errors, []);
  console.log("revive perk browser checks passed");
} finally {
  await browser?.close();
  server.kill();
}
