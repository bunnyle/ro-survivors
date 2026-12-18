import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = fileURLToPath(new URL("../", import.meta.url));
const artifacts = new URL("../test-results/battle-controls/", import.meta.url);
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
window.__battleTest={
 app:Es,world:()=>W,hud:()=>yt,speed:()=>qc,close:cl,
 settings:Eo,
 graphics(){
  return {resolution:Be.resolution,preferred:BP("fxQuality"),effects:Be.fxQuality,
    world:W.world3d.renderer.getPixelRatio(),overlay:Es.renderer.resolution};
 },
 slowFrames(count){
  // Feed actual ticker intervals without advancing into a level-up or death.
  const game=W,advance=game.advance;
  try {
   game.advance=()=>{};
   for(let i=0;i<count;i++)this.frame(100);
  } finally {game.advance=advance;}
  return this.graphics();
 },
 tier3:We.filter(stage=>stage.tier===3).map(stage=>stage.id),
 // Glast Heim offers the regular difficulty picker after the rescue story.
 difficulty(stage){cl();Hg({...st('battle-test'),glastRescued:true},stage);},
 async start(saved,stage='prontera'){
  cl();Gt.hide();Es.ticker.stop();
  const job='swordsman';
  const c={...OI(job),id:'battle-test',name:'戰鬥設定測試',slot:0,job,
   look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:60,jobLevel:50};
  io(c);await Zi(st(c.id),saved,{...An,pace:1},stage);
  await W.world3d.whenReady();yt.update();W.renderWorld();Es.render();
 },
 frame(ms){
  const before=W.time;
  Es.ticker.maxFPS=0; // The stopped ticker may still have the lobby frame cap.
  Es.ticker.update(Es.ticker.lastTime+ms);
  return W.time-before;
 }
};`;
let browser, page;
try {
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    headless: true, args: ["--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale:"zh-TW", serviceWorkers: "block" });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__battleTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.evaluate(() => window.__battleTest.start());
  const control = key => page.locator(`[data-battle-control="${key}"]`);
  const graphics = () => page.evaluate(() => window.__battleTest.graphics());
  const slowFrames = count => page.evaluate(n => window.__battleTest.slowFrames(n), count);
  const desktop = await graphics();
  const minimapToggle = page.locator("#minimap-toggle");
  const mapCanvas = page.locator("#minimap canvas");
  assert.equal(await minimapToggle.getAttribute("aria-label"), "關閉小地圖");
  await page.locator('#minimap [data-zoom="in"]').click();
  await minimapToggle.click();
  assert.equal(await minimapToggle.getAttribute("aria-expanded"), "false");
  assert.equal(await mapCanvas.isVisible(), false);
  assert.equal(await page.locator(".mm-zoom").isVisible(), false);
  assert.equal(await page.evaluate(() => {
    const map = window.__battleTest.hud().minimap, before = map.blink;
    map.update(0.1);
    return map.blink === before;
  }), true, "A folded minimap skips drawing");
  await page.locator("#dps-toggle").click();
  assert.equal(await page.locator("#dps").isVisible(), true);
  await page.locator("#dps-toggle").click();
  await minimapToggle.press("Enter");
  assert.equal(await mapCanvas.isVisible(), true);
  assert.equal(await page.evaluate(() => window.__battleTest.hud().minimap.zoomIndex), 1);
  await minimapToggle.press("Space");
  assert.equal(await minimapToggle.getAttribute("aria-label"), "開啟小地圖");
  assert.equal(await control("speed").count(), 1);
  assert.equal(await page.locator("#battle-controls > button").getAttribute("data-battle-control"), "speed");
  const autoTitle = page.locator("#battle-auto-title");
  assert.equal(await autoTitle.textContent(), "自動");
  assert.equal(await autoTitle.getAttribute("aria-expanded"), "true", "Desktop starts with the auto group open");
  assert.equal(await control("autoPick").isVisible(), true);
  await autoTitle.click();
  assert.equal(await autoTitle.getAttribute("aria-expanded"), "false");
  assert.equal(await control("autoPick").isVisible(), false);
  assert.equal(await page.evaluate(() => window.__battleTest.speed()), 1, "Collapsing does not touch battle state");
  await page.evaluate(() => window.__battleTest.start());
  assert.equal(await autoTitle.getAttribute("aria-expanded"), "false", "The collapsed group is remembered");
  assert.equal(await mapCanvas.isVisible(), false, "The next battle remembers the folded minimap");
  await minimapToggle.click();
  assert.equal(await mapCanvas.isVisible(), true, "A remounted minimap toggles just once");
  await autoTitle.click();
  assert.equal(await control("autoPick").isVisible(), true);
  assert.deepEqual(await page.locator(".battle-auto-controls .battle-control-label").allTextContents(), ["略過展示", "選取卡片", "選取寶箱", "選取神祇"]);
  assert.equal(await page.evaluate(() => window.__battleTest.speed()), 1);

  async function checkSpeed(expected) {
    // A 12 fps frame used to cap both accelerated modes at normal speed.
    const rates = [60, 30, 15, 12];
    const frame = await page.evaluate(rates => {
      const t = window.__battleTest;
      return { speed: t.speed(), difficulty: t.world().difficulty.pace,
        elapsed: rates.map(fps => t.frame(1000 / fps)) };
    }, rates);
    assert.equal(frame.speed, expected);
    assert.equal(frame.difficulty, expected);
    for (const [index, fps] of rates.entries()) {
      assert.ok(Math.abs(frame.elapsed[index] - expected / fps) < 1e-8, JSON.stringify({fps, ...frame}));
    }
    assert.equal(await control("speed").locator(".battle-control-label").textContent(), `${expected}×`);
  }
  for (const expected of [2, 3, 1]) {
    await control("speed").click();
    await checkSpeed(expected);
    assert.deepEqual(await graphics(), desktop, "Speed changes alone preserve both renderers and effects");
  }
  await control("speed").focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.__battleTest.speed()), 2);
  assert.equal(await page.locator("#speed-btn").isVisible(), false, "Keep a single speed indicator");
  assert.equal(await control("speed").getAttribute("aria-label"), "戰鬥加速 2×");
  assert.equal(await control("speed").locator(".battle-control-label").textContent(), "2×");

  await control("autoPick").click();
  await control("autoChest").click();
  const auto = await page.evaluate(async () => {
    const t = window.__battleTest, w = t.world();
    w.pendingLevelUps = 2;w.openLevelUp();
    await new Promise(resolve => queueMicrotask(resolve));
    await new Promise(resolve => queueMicrotask(resolve));
    if (w.pendingLevelUps !== 0 || w.state !== "playing") throw Error("Auto cards stalled");
    // Exercise the real chest generator/payment path rather than fabricating an award.
    w.zeny = 100000;
    const before = w.zeny, cost = w.chestCost();
    w.tryOpenChest({dead:false});
    await new Promise(resolve => queueMicrotask(resolve));
    if (w.state !== "playing") throw Error("Auto chest stalled");
    if (!(before - w.zeny === cost || before === w.zeny)) throw Error("Wrong chest payment");
    return { pick:w.autoPick, chest:w.autoChest, saved:w.snapshot() };
  });
  assert.equal(auto.pick, true);
  assert.equal(auto.chest, true);
  assert.equal(auto.saved.autoPick, 1);
  assert.equal(auto.saved.autoChest, 1);
  await page.evaluate(saved => window.__battleTest.start(saved), auto.saved);
  assert.equal(await page.evaluate(() => window.__battleTest.speed()), 2);
  assert.equal(await control("autoPick").getAttribute("aria-pressed"), "true");
  assert.equal(await control("autoChest").getAttribute("aria-pressed"), "true");
  await control("autoPick").click();
  await control("autoChest").click();
  const manual = await page.evaluate(() => {
    const w = window.__battleTest.world();w.pendingLevelUps=1;w.openLevelUp();
    return {state:w.state,choices:w.hand.level.length};
  });
  assert.equal(manual.state, "levelup");
  assert.ok(manual.choices > 0);
  // The native picker intentionally locks input while its cards enter.
  await page.waitForTimeout(1200);
  await page.keyboard.press("1");
  await page.locator("#picker").waitFor({state:"hidden"});

  await control("compact").click();
  assert.match(await control("compact").getAttribute("aria-label"), /^略過展示/);
  assert.match(await control("compact").getAttribute("title"), /^略過掉落展示/);
  const drops = await page.evaluate(() => {
    const t=window.__battleTest,w=t.world(),before=w.runCards.length;
    w.collect({kind:"card",ref:4003,quality:2});
    if(w.runCards.length!==before+1||w.runCards.at(-1)!==4003)throw Error("Card reward changed");
    if(w.state!=="playing"||!document.querySelector("#drop-reveal").classList.contains("hidden"))throw Error("Compact drop paused combat");
    w.collect({kind:"egg",ref:9148,quality:4});
    if(w.runEggs.at(-1)!==9148||w.state!=="playing")throw Error("Egg reward changed");
    const gearBefore=w.runLoot.length;
    w.collect({kind:"loot",ref:2311,quality:0});
    if(w.runLoot.length!==gearBefore+1||w.runLoot.at(-1).id!==2311||w.state!=="playing")throw Error("Gear reward changed");
    let done=0,closed=0;t.hud().reveal({kind:"gear",id:2311,quality:0,affixes:[],closed:()=>closed++},()=>done++);
    if(done!==1||closed!==1)throw Error("Compact reveal completion was not called once");
    return {cards:w.runCards.length-before,egg:w.runEggs.at(-1),toasts:document.querySelectorAll("#toasts .toast").length};
  });
  assert.equal(drops.cards, 1);
  assert.equal(drops.egg, 9148);
  assert.ok(drops.toasts > 0);
  await page.evaluate(() => window.__battleTest.start());
  assert.equal(await control("compact").getAttribute("aria-pressed"), "true");
  await control("compact").click();
  await page.evaluate(() => window.__battleTest.world().collect({kind:"card",ref:4003,quality:2}));
  await page.locator("#drop-reveal").waitFor({state:"visible"});
  await page.locator("#drop-reveal").waitFor({state:"hidden"});
  assert.equal(await page.evaluate(() => window.__battleTest.world().state), "playing");

  // Lv 20 deity: its own auto switch on the bar and in its picker; auto
  // cards and auto chests leave it to the player.
  const topSkills = () => page.evaluate(() => {
    const w=window.__battleTest.world();w.level=20;
    const rank=id=>w.weapons.find(x=>x.id===id)?.rank??0,skills=w.skillDeitySkills();
    const best=Math.max(...skills.map(rank));
    return skills.filter(id=>rank(id)===best);
  });
  const deityState = () => page.evaluate(() => {const w=window.__battleTest.world();
    return {state:w.state,deity:w.runItems.skillDeity()?.item??null,pending:w.skillDeityPending,auto:w.autoDeity,
      slot:!!document.querySelector("#runitems [data-pick-deity]"),
      picker:!document.querySelector("#picker").classList.contains("hidden")};});
  const deityAuto = page.locator("#pk-bar .pk-act", {hasText:"自動神祇"});

  await control("autoPick").click();
  await control("autoChest").click();
  await topSkills();
  assert.equal(await page.evaluate(() => window.__battleTest.world().askSkillDeity()), true);
  await page.locator("#picker").waitFor({state:"visible"});
  assert.equal(await deityAuto.count(), 1, "The deity picker offers its own auto button");
  await page.waitForTimeout(1200);
  await page.keyboard.press("1");
  await page.locator("#picker").waitFor({state:"hidden"});
  const picked = await deityState();
  assert.deepEqual([picked.state, picked.pending, picked.auto], ["playing", false, false], JSON.stringify(picked));
  assert.ok(picked.deity, JSON.stringify(picked));

  await page.evaluate(() => window.__battleTest.start());
  const fromMenu = await topSkills();
  await page.evaluate(() => window.__battleTest.world().askSkillDeity());
  await page.locator("#picker").waitFor({state:"visible"});
  await page.waitForTimeout(1200);
  await page.screenshot({path:fileURLToPath(new URL("deity-picker.png",artifacts))});
  await deityAuto.click();
  await page.locator("#picker").waitFor({state:"hidden"});
  const menu = await deityState();
  assert.deepEqual([menu.state, menu.auto], ["playing", true], JSON.stringify(menu));
  assert.ok(fromMenu.includes(menu.deity), JSON.stringify({fromMenu,menu}));
  // The bar refreshes with the HUD each frame; the test holds the ticker.
  await page.evaluate(() => window.__battleTest.hud().update());
  assert.equal(await control("autoDeity").getAttribute("aria-pressed"), "true");
  const saved = await page.evaluate(() => window.__battleTest.world().snapshot());
  assert.equal(saved.autoDeity, 1);
  await page.evaluate(saved => window.__battleTest.start(saved), saved);
  assert.equal(await control("autoDeity").getAttribute("aria-pressed"), "true");

  await page.evaluate(() => window.__battleTest.start());
  const waiting = await topSkills();
  await page.evaluate(() => window.__battleTest.hud().update());
  assert.equal((await deityState()).slot, true, "A missing deity shows the slot's pick button");
  await control("autoDeity").click();
  const filled = await deityState();
  assert.deepEqual([filled.state, filled.picker, filled.auto], ["playing", false, true], JSON.stringify(filled));
  assert.ok(waiting.includes(filled.deity), JSON.stringify({waiting,filled}));

  await page.evaluate(() => window.__battleTest.start());
  await control("autoDeity").click();
  const top = await topSkills();
  assert.equal(await page.evaluate(() => window.__battleTest.world().askSkillDeity()), true);
  await page.evaluate(() => new Promise(resolve => queueMicrotask(resolve)));
  const chosen = await deityState();
  assert.deepEqual([chosen.state, chosen.picker, chosen.pending], ["playing", false, false], JSON.stringify(chosen));
  assert.ok(top.includes(chosen.deity), JSON.stringify({top,chosen}));
  await control("autoDeity").click();

  // Start through the real T3 difficulty dialog and check both the clock and the saved preference.
  const [firstStage, ...otherStages] = await page.evaluate(() => window.__battleTest.tier3);
  assert.ok(firstStage, "Expected at least one T3 stage");
  const activeSpeed = page.locator("#npc-text [data-speed].active");
  async function openDifficulty(stage, expected) {
    await page.evaluate(id => window.__battleTest.difficulty(id), stage);
    assert.deepEqual(await page.locator("#npc-text .diff [data-speed]").allTextContents(), ["x1", "x2", "x3"], stage);
    assert.equal(await activeSpeed.getAttribute("data-speed"), String(expected), stage);
    assert.equal(await page.locator("#npc-text .diff-t3").isVisible(), true, stage);
  }
  await openDifficulty(firstStage, 1);
  await page.locator('#npc-text [data-speed="3"]').click();
  await page.locator('#npc-text [data-easy="1"]').click();
  assert.equal(await activeSpeed.getAttribute("data-speed"), "3");
  await page.locator('#npc-text [data-easy="0"]').click();
  await page.locator("#npc-options button.primary").click();
  await page.waitForFunction(id => window.__battleTest.world()?.stageId === id, firstStage);
  await page.evaluate(async () => {
    const t = window.__battleTest;
    await t.world().world3d.whenReady();
    t.hud().update();
  });
  await checkSpeed(3);
  for (const expected of [1, 2]) {
    await control("speed").click();
    await checkSpeed(expected);
  }
  const checkpoint = await page.evaluate(() => window.__battleTest.world().snapshot());
  await page.evaluate(saved => window.__battleTest.start(saved, saved.stage), checkpoint);
  await checkSpeed(2);
  for (const stage of otherStages) {
    await openDifficulty(stage, 3);
    await page.locator("#npc-options button:not(.primary)").click();
  }

  // Native tower/story pickers and speed rules remain separate.
  await page.evaluate(() => {
    const t=window.__battleTest;t.close();
    if(!document.querySelector("#battle-controls").hidden)throw Error("Controls remained after exit");
  });
  await page.evaluate(() => window.__battleTest.start());
  await control("autoPick").click();
  await control("speed").click();
  for (const [name,width,height] of [["desktop",1280,900],["large-desktop",3840,2160],["retina-desktop",1920,1000],["tablet",768,1024],["mobile",390,844],["small-mobile",320,568],["short-mobile",320,480],["landscape",844,390],["small-landscape",568,320]]) {
    if(name === "mobile" || name === "retina-desktop") {
      const touch = name === "mobile";
      const layoutContext = await browser.newContext({viewport:{width,height},locale:"zh-TW",hasTouch:touch,isMobile:touch,deviceScaleFactor:2,serviceWorkers:"block"});
      page = await layoutContext.newPage();
      page.on("pageerror",error=>errors.push(error.message));
      await page.route("**/build/main-B5fPZH1M.js",route=>route.fulfill({contentType:"text/javascript",body:main+hook}));
      await page.goto(url,{waitUntil:"domcontentloaded"});
      await page.waitForFunction(()=>window.__battleTest&&!document.querySelector("#sp-play").disabled,undefined,{timeout:120000});
      await page.evaluate(()=>window.__battleTest.start());
      const original = await graphics();
      assert.equal(await page.locator("#battle-auto-title").getAttribute("aria-expanded"), String(!touch), "Phones start collapsed, desktops open");
      if(touch) await page.locator("#battle-auto-title").tap();
      await control("speed")[touch?"tap":"click"]();
      await control("autoPick")[touch?"tap":"click"]();
      assert.equal(await page.evaluate(()=>window.__battleTest.speed()),2);
      assert.deepEqual(await graphics(), original);
      if (touch) {
        assert.deepEqual(original, {resolution:"high", preferred:"high", effects:"high", world:1.5, overlay:1.5});
        assert.deepEqual(await slowFrames(29), original);
        assert.deepEqual(await slowFrames(1), {...original, effects:"mid"});
        await control("speed").tap();
        assert.deepEqual(await graphics(), {...original, effects:"mid"}, "2× to 3× keeps the current effects level");
        assert.deepEqual(await slowFrames(30), {...original, effects:"low"});
        const saved = await page.evaluate(() => {
          window.__battleTest.settings({fxOpacity:0.8});
          return JSON.parse(localStorage.getItem("ro-survivors:settings"));
        });
        assert.equal(saved.fxQuality, "high");
        assert.equal(saved.resolution, "high");
        await control("speed").tap();
        assert.deepEqual(await graphics(), original, "1× immediately restores the chosen effects");
        assert.deepEqual(await slowFrames(30), original, "1× does not adapt");
        await page.evaluate(() => window.__battleTest.settings({fxOpacity:1}));
        await control("speed").tap();
      }
    }
    await page.setViewportSize({width,height});
    await page.evaluate(() => {const t=window.__battleTest;t.app.resize();t.hud().update();t.world().renderWorld();t.app.render()});
    const bounds = await page.locator("#battle-controls").evaluate(el => {
      const r=el.getBoundingClientRect();
      const overlaps = ["#basic-info","#minimap","#timer-box","#skillbar","#runitems",".tc-pause"].flatMap(selector=>{
        const target=document.querySelector(selector);if(!target)return [];
        const t=target.getBoundingClientRect();
        return t.width&&t.height&&r.x<t.right&&r.right>t.x&&r.y<t.bottom&&r.bottom>t.y?[selector]:[];
      });
      return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,overlaps,
        zoom:Number(getComputedStyle(el).zoom)||1,
        touch:matchMedia("(pointer: coarse)").matches,
        width:r.width,height:r.height,
        heights:[...el.querySelectorAll(".battle-control:not([data-battle-control=speed])")].map(b=>b.getBoundingClientRect().height),
        rows:["[data-battle-control=speed]","#battle-auto-title"].map(s=>el.querySelector(s).getBoundingClientRect().height)};
    });
    assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.right<=width&&bounds.bottom<=height, JSON.stringify({name,bounds}));
    assert.deepEqual(bounds.overlaps, [], JSON.stringify({name,bounds}));
    assert.ok(bounds.width/bounds.zoom<=56, JSON.stringify({name,bounds}));
    // Five toggles plus the open auto-group header row: the four-button budget (12500) scaled by 11/8.
    assert.ok(bounds.width*bounds.height/(bounds.zoom*bounds.zoom)<17200, JSON.stringify({name,bounds}));
    assert.equal(bounds.rows[0], bounds.rows[1], JSON.stringify({name,bounds,note:"Speed matches the 自動 header"}));
    assert.ok(bounds.rows[0]/bounds.zoom>=(bounds.touch?31.9:27.9), JSON.stringify({name,bounds}));
    assert.ok(bounds.heights.every(h=>h/bounds.zoom>=(bounds.touch?43.9:31.9)), JSON.stringify({name,bounds}));
    const selected = await control("autoPick").evaluate(button => {
      const style=getComputedStyle(button);
      const rgb=value=>value.match(/[\d.]+/g).slice(0,3).map(Number);
      const luminance=value=>rgb(value).map(n=>{n/=255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4}).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
      const foreground=luminance(style.color),background=luminance(style.backgroundColor);
      return {contrast:(Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05),
        marker:getComputedStyle(button.querySelector(".battle-control-check")).display};
    });
    assert.ok(selected.contrast>=4.5, JSON.stringify({name,selected}));
    assert.equal(selected.marker,"block");
    await page.screenshot({ path:fileURLToPath(new URL(`${name}.png`,artifacts)) });
    if(name.includes("desktop")) {
      await page.screenshot({path:fileURLToPath(new URL(`${name}-hud.png`,artifacts)),clip:{x:width-560,y:0,width:560,height:440}});
    }
  }
  // A cached renderer can still export the old speed toggle under the same
  // module URL. Only replace that export, leaving its settings internals intact.
  const renderer = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/soul_linker-JI7_ZzFw.js", import.meta.url), "utf8");
  assert.ok(renderer.includes("GY as hS"));
  await page.route("**/build/soul_linker-JI7_ZzFw.js", route => route.fulfill({
    contentType: "text/javascript",
    body: renderer.replace("GY as hS", "legacyToggle as hS") + "\nfunction legacyToggle() {}",
  }));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__battleTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.evaluate(() => window.__battleTest.start());
  await checkSpeed(1);
  for (const speed of [2, 3, 1]) {
    await control("speed").tap();
    await checkSpeed(speed);
  }
  assert.deepEqual(errors, []);
  console.log("Battle controls passed: T3 difficulty and resume, 1/2/3x simulation and keyboard, auto choices/payment, auto deity, compact rewards, exit, desktop/mobile/landscape layout.");
} catch (error) {
  if(page) {
    await page.screenshot({path:fileURLToPath(new URL("failure.png",artifacts))}).catch(()=>{});
    console.error(await page.evaluate(()=>({state:window.__battleTest?.world()?.state,
      controls:document.querySelector("#battle-controls")?.outerHTML})).catch(()=>({})));
  }
  throw error;
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
