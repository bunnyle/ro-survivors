import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { verifyClockTowerCards } from "./clock-tower-cards-browser.mjs";

await mkdir("test-results", {recursive:true});
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], {
  cwd: fileURLToPath(new URL("../", import.meta.url)),
});
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Local server did not start")), 10000);
    server.stdout.on("data", chunk => {
      const url = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
      if (url) { clearTimeout(timer); resolve(url); }
    });
    server.once("error", error => { clearTimeout(timer); reject(error); });
  });
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({
    ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 }, locale: "zh-TW", serviceWorkers: "block",
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (msg.type()==="error" && /shader|program_link/i.test(msg.text())) errors.push(msg.text());
  });
  page.on("response", response => {
    const path = new URL(response.url()).pathname;
    if (response.status() >= 400 && path.includes("/assets/")) errors.push(path);
  });
  const source = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  const cardRoll = "o&&ge()<u&&";
  assert.equal(source.split(cardRoll).length,2);
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: source.replace(cardRoll,"o&&(window.clockCardRoll??ge())<u&&") + `
      window.clockTest = { We, EG, Ff, PARTY_STAGES, d, OI, II, io, st, Zi, An, cl, hide:()=>Gt.hide(),
        world:()=>W, qi, Ae, YG, H, re, Ec, Zt, dg, wn, Rw, Pt, Lh, ig, yg, hl, K5,
        cardName:jt, cardImage:Ca, socketCard:vb, cardScore:Wl };
    `,
  }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.clockTest && document.querySelector("#sp-play")?.disabled === false, null, { timeout: 120000 });
  const setup = await page.evaluate(async () => {
    const t = window.clockTest;
    t.hide();
    const char = { ...t.OI("knight"), id:"clock-test", slot:0, name:"測試角色", job:"knight", level:60, jobLevel:51, glastRescued:true, advancedJob:"lord_knight",
      promotion:"knight", look:{gender:"m",hair:1,hairColor:0,cloth:0}, record:t.II(), createdAt:Date.now(), mvpsDefeated:["baphomet","dark_lord"] };
    t.io(char);
    const index = t.We.findIndex(stage => stage.id === "clock_tower");
    const stage = t.We[index];
    const gates = [[["dark_lord"],999],[["doppelganger"],519],[["doppelganger"],520]]
      .map(([mvpsDefeated, gs]) => t.Ff({ ...char, mvpsDefeated }, gs).includes(index));
    t.EG(t.st(char.id), () => {});
    const card = document.querySelector('#stg-list [data-i="' + index + '"]');
    const previous = t.We[card.previousElementSibling.dataset.i].id;
    card.click();
    document.querySelector("#stg-list .sel").scrollIntoView({block:"center"});
    const banner = new Image();
    banner.src = "assets/stages/clock_tower.jpg";
    await banner.decode();
    for (const id of [...stage.monsters, ...stage.minis.map(m=>m.id), stage.mvp.id]) {
      if (!t.qi[id]?.length || t.qi[id].some(entry => !t.Ae[entry.id])) throw Error("Missing gear for " + id);
    }
    return { gates, previous,
      solo:!t.PARTY_STAGES.includes(stage.id), name:stage.name,
      record:t.We[t.YG({mvpsDefeated:["doppelganger","timeholder"]})-1].id,
      detail:document.querySelector("#stg-detail").textContent };
  });
  assert.deepEqual(setup.gates, [false, false, true]);
  assert.equal(setup.previous, "geffen_dungeon");
  assert.equal(setup.record, "clock_tower");
  assert.equal(setup.name, "艾爾帕蘭鐘塔");
  assert.ok(setup.solo);
  for (const text of ["T4 · Lv 60–64", "死靈", "憤怒古鐘魔", "鐘塔守護者", "時間支配者"]) {
    assert.ok(setup.detail.includes(text), setup.detail);
  }
  await page.screenshot({path:"test-results/clock-tower-picker.png"});
  const tip=page.locator(".tooltip.item-tip");
  await page.locator("#stg-detail .stg-loots").getByAltText("時間支配者卡片").hover();
  await tip.waitFor({state:"visible"});
  assert.deepEqual(await tip.locator(".bon-list li").allTextContents(),[
    "MATK +15%。",
    "當你使用魔法攻擊敵人時，使附近的一般及菁英怪物暫停 1.5 秒。",
    "冷卻時間 10 秒。",
  ]);
  assert.equal(await tip.locator(".bon-list strong").textContent(),"當你使用魔法攻擊敵人時");
  assert.match(await tip.innerText(),/同名卡片效果只計一次。/);
  await page.locator("#stg-close").hover();
  await tip.waitFor({state:"hidden"});
  const start = await page.evaluate(async () => {
    const t = window.clockTest;
    document.querySelector("#stg-close").click();
    t.enter = async (save,bossUp=1) => {
      await t.Zi(t.st("clock-test"), save, { ...t.An, bank:1, bossUp }, "clock_tower");
      const w = t.world();
      await w.world3d.whenReady();
      w.god = true;
      w.events.onDrop = () => { w.state = "playing"; };
      w.walk.updateFlow(w.player.x, w.player.y);
      return w;
    };
    const music = t.H.music, tracks = [];
    t.H.music = function(id,...args) { tracks.push(id); return music.call(this,id,...args); };
    const w = await t.enter();
    t.H.music = music;
    const {x,y} = w.player;
    return {map:w.map.name, music:tracks.includes("clock_tower"), position:[x,y],
      tier:w.itemTier(), level:w.itemLevel(), cap:w.charExp.jobCap, open:w.spawnable(x,y),
      minimap:new URL(w.map.minimap, location.href).pathname.split("/").slice(-2).join("/")};
  });
  assert.deepEqual(start,{map:"c_tower2", music:true, position:[3440,2192],
    tier:4, level:64, cap:100, open:true, minimap:"c_tower2/minimap.png"});
  await page.waitForFunction(()=>document.querySelector("#minimap-coords").textContent === "(86, 53)");
  assert.equal(await page.locator("#minimap-name").textContent(), "艾爾帕蘭鐘塔");
  // At 1x the shaft is light gray and the east hall is dark. At 2x
  // the viewport moves east with the player, centering on the floor.
  const checkMap = async zoomed => {
    await page.waitForFunction(zoom => {
      const canvas = document.querySelector("#minimap canvas");
      const ctx = canvas.getContext("2d");
      const gray = x => ctx.getImageData(x*canvas.width,canvas.height/2,1,1).data[0];
      return zoom ? gray(.5)<90 && gray(.12)>145 : gray(.5)>145 && gray(.75)<90;
    },zoomed,{timeout:6000});
  };
  await checkMap(false);
  await page.screenshot({path:"test-results/clock-tower.png"});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.locator("#minimap .ro-title").evaluate(title =>
    [title,...title.children].every(node=>node.scrollWidth<=node.clientWidth)));
  await page.locator('#minimap [data-zoom="in"]').click();
  await checkMap(true);
  await page.screenshot({path:"test-results/clock-tower-mobile.png"});
  await page.locator('#minimap [data-zoom="out"]').click();
  await checkMap(false);
  await page.setViewportSize({width:1280,height:900});
  const combat = await page.evaluate(async () => {
    const t = window.clockTest, w = t.world(), monsters = new Set(), bosses = [];
    const advance = until => {
      while (w.time < until) {
        if (w.state !== "playing") throw Error("Battle stopped at " + w.time + " " + w.state);
        w.tick(.05);
        if (Math.floor(w.time * 20) % 50 === 0) {
          for (const mob of w.enemies) {
            if (mob.dead || mob.removed) continue;
            if (!w.spawnable(mob.x,mob.y)) throw Error(mob.def.id + " left the hall");
            if (!mob.def.boss) monsters.add(mob.def.id);
          }
        }
      }
    };
    for (const time of [180,360,540]) {
      advance(time - .15);
      if (w.bosses.length) throw Error("Early boss");
      advance(time + .2);
      const boss = w.bosses[0];
      if (!boss || !w.spawnable(boss.x,boss.y)) throw Error("Unreachable boss at " + time);
      bosses.push([boss.def.id, boss.maxHp]);
      if (time === 540) break;
      if (time === 360) {
        const summon = w.bossBrains.get(boss).skills.find(skill => skill.name === "Alarma general");
        const count = w.enemies.length;
        summon.run(w,boss);
        const adds = w.enemies.slice(count);
        if (adds.length !== 4 || adds.some(e=>e.def.id !== "alarm" || !w.spawnable(e.x,e.y))) {
          throw Error("Expected four reachable Alarms");
        }
        // The wave curve cancels changes to base HP alone. Check live HP
        // just after 6:00, allowing for frame timing and integer rounding.
        if (adds.some(e=>Math.abs(e.maxHp / 20777 - 1.1) > .01)) {
          throw Error("Clock Tower HP increase missing from summoned Alarms");
        }
      }
      w.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true});
      if (!boss.tierFury || boss.hp !== Math.floor(boss.maxHp/2)) throw Error("Missing T4 fury");
      advance(time + 12);
      w.forceKill(boss);
    }
    const boss = w.bosses[0], skills = w.bossBrains.get(boss).skills;
    const midnight = skills.find(skill => skill.name === "Medianoche");
    const hits = [], home = {x:w.player.x, y:w.player.y};
    const hurt = w.hurtPlayer;
    w.hurtPlayer = (damage, source) => { if (source === boss) hits.push(damage); };
    const cast = () => midnight.run(w,boss,{aim:()=>w.player});
    const resolve = () => { for (let i=0;i<40;i++) w.updateFxList(50); };
    cast();
    w.player.x += Math.cos(Math.PI/12)*170;
    w.player.y += Math.sin(Math.PI/12)*170;
    resolve();
    if (hits.length) throw Error("The gap between two hour marks should be safe");
    Object.assign(w.player,home);
    cast();
    resolve();
    if (hits.length !== 1) throw Error("Midnight should hit only once in the centre");
    w.hurtPlayer = hurt;
    const snapshot = JSON.parse(JSON.stringify(w.snapshot()));
    t.cl();
    const resumed = await t.enter(snapshot);
    const restored = resumed.bosses[0];
    if (restored?.def.id !== "timeholder" || !resumed.spawnable(restored.x,restored.y)) throw Error("MVP did not resume");
    resumed.state="paused";
    return {monsters:[...monsters].sort(),bosses,skills:skills.map(skill=>t.d(skill.name)),deadline:resumed.mvpUntil};
  });
  assert.deepEqual(combat.monsters, ["alarm","clock","elder","punk","rideword"]);
  assert.deepEqual(combat.bosses, [
    ["angry_clock",2073803], ["c_tower_manager",2649859], ["timeholder",5440531],
  ]);
  assert.deepEqual(combat.skills, ["鐘擺連擊","時間暫停","整點鐘聲","午夜十二刻"]);
  assert.ok(Math.abs(combat.deadline - 720) < .1);
  const ending = await page.evaluate(() => {
    const t = window.clockTest, w = t.world();
    w.state="playing";
    const boss=w.bosses[0];
    t.castStop=(world,enemy)=>{
      const brain=world.bossBrains.get(enemy);
      const index=brain.skills.findIndex(skill=>skill.name==="Detener el tiempo");
      enemy.x=world.player.x-300;
      enemy.y=world.player.y;
      brain.ready.fill(120);
      brain.ready[index]=brain.gcd=0;
      brain.update(world,0);
      if (!world.clockCast || brain.ready[index]!==10) throw Error("Expected ten seconds of cooldown");
    };
    t.castStop(w,boss);
    w.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true});
    if (!boss.tierFury || boss.dead) throw Error("Missing Timeholder fury");
    for(let i=0;i<14;i++) w.tick(.05);
    t.castStop(w,boss);
    for(let i=0;i<10;i++) w.tick(.05);
    if(Math.abs(w.bossBrains.get(boss).ready[1]-9)>.001) throw Error("Stronger Time Stop cooldown");
    w.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true});
    w.tick(.05);
    return w.snapshot().mvpsKilled;
  });
  assert.deepEqual(ending, ["timeholder"]);
  // Ordinary difficulty, with no stronger-boss modifier or QA-only powers.
  await page.evaluate(async()=>{
    const t=window.clockTest;
    t.cl();
    const w=await t.enter(undefined,0);
    w.time=540;
    w.nextBoss=2;
    w.spawn(.05);
    w.spawnHold=true;
    const boss=w.bosses[0], brain=w.bossBrains.get(boss);
    if (boss.maxHp!==3108875 || brain.skills.length!==3) throw Error("Normal Timeholder");
    const p=w.player;
    boss.x=p.x-300; boss.y=p.y;
    const index=brain.skills.findIndex(skill=>skill.name==="Detener el tiempo");
    if (index<0 || brain.skills[index].cd!==10) throw Error("Missing Time Stop");
    t.step=(world,count)=>{
      world.state="playing";
      for(let i=0;i<count;i++)world.tick(1/60);
      world.renderWorld();
      world.state="paused";
    };
    w.pickShieldUntil=0;
    t.castStop(w,boss);
    t.step(w,72);
    if(Math.abs(brain.ready[index]-8.8)>.001) throw Error("Normal Time Stop cooldown");
    if (Math.abs(w.clockCast.dial.progress-.5)>.01) throw Error("Clock speed");
  });
  await page.screenshot({path:"test-results/time-stop-warning.png"});
  await page.evaluate(()=>{
    const t=window.clockTest,w=t.world(),p=w.player;
    const home={x:p.x,y:p.y};
    p.x+=185;
    t.step(w,73);
    if(w.clockCast || p.sprite.timeStopped)throw Error("Should escape stationary warning");
    Object.assign(p,home);
    const boss=w.bosses[0],brain=w.bossBrains.get(boss);
    t.castStop(w,boss);
    // Keep one follow-up in range. Let the normal boss AI choose and
    // resolve it, without calling the skill or damaging the player directly.
    boss.x=p.x-160;
    brain.ready[0]=0;
    t.watchCombo=(world,enemy)=>{
      const hurt=world.hurtPlayer;
      const hits=[];
      world.hurtPlayer=function(amount,source,pure){
        if(source===enemy && this.player.sprite.timeStopped) hits.push(this.time-(this.timeStopUntil-3));
        return hurt.call(this,amount,source,pure);
      };
      return hits;
    };
    t.normalHits=t.watchCombo(w,boss);
    t.step(w,143);
    if(p.sprite.timeStopped)throw Error("Early hit");
    const announce=w.events.onAnnounce, messages=[];
    w.events.onAnnounce=message=>{messages.push(message);announce.call(w.events,message)};
    try { t.step(w,1); } finally { w.events.onAnnounce=announce; }
    if(!messages.includes("暫停"))throw Error("Missing Time Stop hit announcement");
    if(!p.sprite.timeStopped || !w.fx.some(f=>f.data===t.re.str("str_stonecurse")))throw Error("Missing stone effect");
    const {x,y}=p, frame=p.sprite.time;
    t.startHp=w.hp;
    w.stats.flee=0;
    w.god=false;
    w.keys.add("d");
    const prev=boss.hp;
    w.damageEnemy(boss,100,{src:"bash",final:true});
    w.procDamage(boss,100,"bash","test",0xffffff);
    if(boss.hp!==prev || w.weapons.some(weapon=>w.canUseRunWeapon(weapon)))throw Error("Attack while petrified");
    t.step(w,22);
    if(x!==p.x||y!==p.y||p.sprite.time!==frame)throw Error("Moved or animated while petrified");
    if(![...w.world3d.stoneBatches.values()].some(batch=>batch.count>0))throw Error("No stone sprite");
  });
  await page.screenshot({path:"test-results/time-stop-hit.png"});
  await page.evaluate(()=>{
    const t=window.clockTest,game=t.world();
    t.step(game,38);
    t.stopSave=JSON.parse(JSON.stringify(game.snapshot()));
  });
  await page.screenshot({path:"test-results/clock-tower-pendulum.png"});
  const stop = await page.evaluate(async()=>{
    const t=window.clockTest,game=t.world(),save=t.stopSave;
    if(Math.abs(save.timeStop.left-2)>.0001)throw Error("Wrong remaining stop time");
    t.step(game,78);
    if(t.normalHits.length!==1 || game.hp>=t.startHp || !game.player.sprite.timeStopped) {
      throw Error("The sweep should hit once during Time Stop: "+JSON.stringify(t.normalHits));
    }
    t.cl();
    const w=await t.enter(save,0), p=w.player, boss=w.bosses[0], brain=w.bossBrains.get(boss);
    const home={x:p.x,y:p.y};
    w.keys.add("d");
    t.step(w,119);
    if(!p.sprite.timeStopped || p.x!==home.x || p.y!==home.y)throw Error("Early escape after resume");
    t.step(w,1);
    if(p.sprite.timeStopped || w.weapons.some(weapon=>!w.canUseRunWeapon(weapon)) ||
      boss.castLockUntil>w.time)throw Error("Unexpected lock after resume");
    t.step(w,5);
    if(p.x===home.x && p.y===home.y)throw Error("Still rooted");
    w.keys.clear();
    brain.ready.fill(120);
    w.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true});
    t.step(w,40);
    if(!boss.tierFury)throw Error("Missing fury");
    w.pickShieldUntil=0;
    t.castStop(w,boss);
    boss.x=p.x-160;
    brain.ready[2]=0;
    const furyHits=t.watchCombo(w,boss);
    t.step(w,71);
    if(p.sprite.timeStopped)throw Error("Early fury hit");
    t.step(w,1);
    const duration=w.timeStopUntil-w.time;
    if(!p.sprite.timeStopped || Math.abs(duration-3)>.001)throw Error("Fury did not use three seconds");
    t.step(w,180);
    if(p.sprite.timeStopped)throw Error("Still petrified");
    if(furyHits.length!==1)throw Error("Chime should land during Fury Time Stop");
    if(Math.abs(brain.ready[1]-1.6)>.001)throw Error("Fury Time Stop cooldown");
    t.step(w,47);
    if(w.clockCast)throw Error("Early Time Stop recast");
    t.step(w,2);
    if(!w.clockCast)throw Error("Expected Time Stop after five seconds");
    return {normalRemaining:save.timeStop.left, furyDuration:duration, pendulum:t.normalHits, chime:furyHits};
  });
  const sweeps = await page.evaluate(()=>{
    const t=window.clockTest, w=t.world();
    function probe(id, fury, direction, distance, interrupt=false) {
      const skill=t.Ec[id][0], {x,y}=w.player;
      const boss={def:{id},x,y,tierFury:fury,damage:100,setState(){}};
      const hits=[], zones=[], rate=fury?2:1;
      const test=Object.create(w);
      test.player={x:x-distance,y};
      test.hurtPlayer=amount=>hits.push(amount);
      test.zoneDecal=(kind,...args)=>{
        const decal=w.zoneDecal(kind,...args);
        zones.push({kind,decal});
        return decal;
      };
      // Aim east, then test a player standing due west, behind the boss.
      skill.run(test,boss,{aim:()=>({x:x+100,y}),rnd:()=>direction});
      const rect=zones.find(z=>z.kind==="rect").decal;
      w.updateFxList(799/rate);
      if(rect.rotation!==0 || hits.length)throw Error("Damage during wind-up");
      if(interrupt)boss.tierFury=true;
      w.updateFxList(1/rate);
      for(let i=0;i<52;i++){
        w.updateFxList(25/rate);
        if(!interrupt && Math.abs(rect.rotation-(direction<.5?-1:1)*(i+1)*Math.PI/26)>1e-6) {
          throw Error("Wrong sweep direction or speed");
        }
        if(i===25 && distance===160 && !interrupt && hits.length!==1)throw Error("Missed target behind boss");
      }
      if(zones.some(z=>!z.decal.disposed))throw Error("Leaked sweep telegraph");
      return {cd:skill.cd, size:[rect.w,rect.h], hits};
    }
    return [
      probe("timeholder",false,0,160), probe("timeholder",true,1,160),
      probe("timeholder",false,1,300), probe("timeholder",false,0,160,true),
      probe("goblin_leader",false,1,160),
    ];
  });
  assert.deepEqual(sweeps.map(s=>s.hits), [[450],[450],[],[],[240]]);
  assert.deepEqual(sweeps.map(s=>s.cd), [6,6,6,6,8]);
  for(const sweep of sweeps)assert.deepEqual(sweep.size,[250,40]);
  const cards = await verifyClockTowerCards(page);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({start,combat,ending,stop,cards}, null, 2));
} finally {
  await browser?.close();
  server.kill();
}
