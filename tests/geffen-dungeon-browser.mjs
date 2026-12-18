import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// Keep the target in range of Phantom Slash and measure two real hits in
// each speed state. Only the initial AI choices are constrained.
async function measureFury(page) {
  return page.evaluate(async () => {
    const t = window.geffenTest;
    const runs=[];
    for (const enrage of [false,true]) for (const frenzy of [false,true]) {
      t.cl();
      const w = await t.enter(undefined,0);
      w.time=540;
      w.nextBoss=2;
      w.spawn(.05);
      w.spawnHold=true;
      const boss=w.bosses[0], brain=w.bossBrains.get(boss);
      const {x,y}=w.player;
      boss.x=x+55;boss.y=y;
      if (enrage) {
        w.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true});
        w.time=boss.furyUntil;
        w.updateFxList(600);
      }
      const skills=brain.skills.map(skill=>t.d(skill.name));
      const base=[boss.damage,boss.speedMult];
      const initial=w.time, hits=[], casts=[], animations=[], melee=[], swings=[];
      const stamp=()=>Math.round((w.time-initial)*1000);
      const cast=brain.cast.bind(brain), change=boss.setState.bind(boss);
      brain.cast=(game,index,target)=>{
        casts.push({name:brain.skills[index].name,at:stamp()});
        cast(game,index,target);
      };
      boss.setState=state=>{
        change(state);
        if(state==="attack") {
          const ms = Math.round(boss.sprite.duration/boss.sprite.speed);
          if (boss.basicStrike) swings.push({at:stamp(),ms});
          else animations.push(ms);
        }
      };
      w.hurtPlayer=(amount,source,pure)=>{
        if(source!==boss) return;
        if (Math.abs(amount-boss.damage*.30)<1e-6) {
          if (pure || boss.busyUntil>w.time || boss.furyUntil>w.time) throw Error("Invalid melee hit");
          melee.push({at:stamp(),amount});
        } else hits.push(stamp());
      };
      brain.ready=brain.skills.map(skill=>{
        if (skill.name==="Furia" && frenzy) return 0;
        if (skill.name==="Tajo espectral") return frenzy ? .1 : 0;
        return 90;
      });
      brain.gcd=0;
      for(let i=0;i<450 && hits.length<2;i++) {
        w.state="playing";
        w.tick(1/60);
      }
      w.state="paused";
      if (boss.damage!==base[0] || boss.speedMult!==base[1]) throw Error("Frenzy changed damage or movement");
      const badge=document.querySelector("#boss-bar .boss-frenzy");
      const label=badge && !badge.hidden ? badge.textContent : "";
      if (frenzy) {
        if (brain.skills[1].can(w,boss)) throw Error("Frenzy was ready early");
        w.time=boss.frenzyUntil;
        w.updateEnemies(0,0);
        if (!badge.hidden || brain.skills[1].can(w,boss)) throw Error("Wrong Frenzy expiration");
        if (boss.attackDuration !== (enrage ? 225 : 450)) throw Error("Frenzy altered the underlying speed");
      }
      runs.push({enrage,frenzy,skills,casts,hits,animations,label,melee,swings,damage:base[0]});
    }
    return runs;
  });
}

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
  const source = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: source + `
      window.geffenTest = { We, EG, Ff, PARTY_STAGES, d, OI, II, io, st, Zi, An, cl, hide:()=>Gt.hide(),
        world:()=>W, Ym, qi, Xe, Ae, YG, eq, wL, kn, H, fxTextures:re.fxTextures };
    `,
  }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.geffenTest && document.querySelector("#sp-play")?.disabled === false, null, { timeout: 120000 });
  const setup = await page.evaluate(async () => {
    const t = window.geffenTest;
    t.hide();
    const char = { ...t.OI("knight"), id:"geffen-test", slot:0, name:"測試角色", job:"knight", level:56, jobLevel:51, glastRescued:true, advancedJob:"lord_knight",
      promotion:"knight", look:{gender:"m",hair:1,hairColor:0,cloth:0}, record:t.II(), createdAt:Date.now(), mvpsDefeated:["baphomet","dark_lord"] };
    t.io(char);
    const index = t.We.findIndex(stage => stage.id === "geffen_dungeon");
    const stage = t.We[index];
    const gates = [[[],490], [["baphomet"],999], [["dark_lord"],489], [["dark_lord"],490]]
      .map(([mvpsDefeated, gs]) => t.Ff({ ...char, mvpsDefeated }, gs).includes(index));
    t.EG(t.st(char.id), () => {});
    const card = document.querySelector('#stg-list [data-i="' + index + '"]');
    const previous = t.We[card.previousElementSibling.dataset.i];
    card.click();
    document.querySelector("#stg-list .sel").scrollIntoView({block:"center"});
    const detail = document.querySelector("#stg-detail").textContent;
    const banner = new Image();
    banner.src = "assets/stages/geffen_dungeon.jpg";
    await banner.decode();
    const actors = [...stage.monsters,...stage.minis.map(m=>m.id),stage.mvp.id];
    for (const id of actors) {
      if (!t.qi[id]?.length || t.qi[id].some(entry => !t.Ae[entry.id])) throw Error("Missing gear for " + id);
    }
    return {gates, previous:previous.id, prereq:t.Ym(char,index,490).needMvp.id,
      party:t.PARTY_STAGES.includes(stage.id), name:stage.name, detail, blocked:document.querySelector("#stg-go").disabled,
      record:t.We[t.YG({mvpsDefeated:["baphomet","dark_lord","doppelganger"]})-1]?.id};
  });
  assert.deepEqual(setup.gates, [false, false, false, true]);
  assert.equal(setup.previous, "glast_heim");
  assert.equal(setup.prereq, "glast_heim");
  assert.equal(setup.record, "geffen_dungeon");
  assert.equal(setup.name, "吉芬地下密穴 2 樓");
  assert.ok(setup.party && setup.blocked);
  assert.match(setup.detail,/T4 · Lv 56–60/);
  assert.match(setup.detail,/黑暗之王/);
  assert.match(setup.detail,/半血.*0\.6 秒.*無敵.*加倍/);
  for (const name of ["夢魘領主", "雄壯小惡魔", "死靈"]) assert.ok(setup.detail.includes(name), name);
  await page.screenshot({path:"test-results/geffen-picker.png"});

  const loot = page.locator("#stg-detail .stg-loots");
  const tip = page.locator(".tooltip.item-tip");
  await loot.getByAltText("骨製頭盔").hover();
  await tip.waitFor({state:"visible"});
  assert.equal(await tip.locator("b").first().textContent(), "骨製頭盔");
  assert.match(await tip.innerText(), /Tier 4/);
  assert.match(await tip.locator(".base-stats").innerText(), /DEF/);
  await loot.getByAltText("風靈拳套").hover();
  assert.equal(await tip.locator("b").first().textContent(), "風靈拳套");
  assert.match(await tip.innerText(), /Tier 4/);
  assert.match(await tip.locator(".base-stats").innerText(), /ATK/);
  await loot.getByAltText("死靈卡片").hover();
  assert.equal(await tip.locator("b").first().textContent(), "死靈卡片");
  assert.match(await tip.innerText(), /武器/);
  assert.match(await tip.locator(".bon-list").innerText(), /普攻速度 \+20%（不疊加）/);
  await page.locator("#stg-detail .stg-boss").first().hover();
  await tip.waitFor({state:"hidden"});
  await page.locator("#skill-tip .st-boss-hp").waitFor({state:"visible"});
  await page.locator("#stg-close").hover();
  await page.locator("#skill-tip").waitFor({state:"hidden"});

  await page.setViewportSize({width:390,height:844});
  await page.locator("#stg-list .sel").scrollIntoViewIfNeeded();
  await page.screenshot({path:"test-results/geffen-picker-mobile.png"});
  await page.setViewportSize({width:1280,height:900});
  const start = await page.evaluate(async () => {
    const t = window.geffenTest;
    document.querySelector("#stg-close").click();
    t.enter = async (save,bossUp=1) => {
      await t.Zi(t.st("geffen-test"), save, { ...t.An, bank:1, bossUp }, "geffen_dungeon");
      const w = t.world();
      await w.world3d.whenReady();
      w.god = true;
      w.events.onDrop = () => { w.state = "playing"; };
      w.walk.updateFlow(w.player.x, w.player.y);
      return w;
    };
    const w = await t.enter();
    const {x,y} = w.player;
    if (w.itemTier() !== 4 || w.itemLevel() !== 60 || w.charExp.jobCap !== 100) throw Error("Incorrect T4 progression");
    if (t.eq(4) !== 4 || t.wL(4).mult !== 4 || t.wL(4).weaponMult !== 1.1 ** 3) throw Error("T4 gear must not fall back to T1");
    if (t.kn({itemId:1163,tier:4}).atk <= t.kn({itemId:1163,tier:3}).atk) throw Error("T4 weapon did not scale");
    return {map:w.map.name, bgm:w.script.bgm, position:[x,y], spawnable:w.spawnable(x,y),
      closed:[[29,94],[100,91],[60,25],[90,44]].every(([i,j])=>!w.spawnable((i+.5)*32,(j+.5)*32))};
  });
  assert.deepEqual(start,{map:"gef_dun01",bgm:"geffen_dungeon",position:[2096,3088],spawnable:true,closed:true});
  await page.waitForFunction(() => window.geffenTest.world().time > .15);
  await page.screenshot({path:"test-results/geffen-courtyard.png"});
  const combat = await page.evaluate(async () => {
    const t = window.geffenTest, w = t.world();
    const monsters = new Set(), bosses = [], fury = [];
    const checkFury = boss => {
      const brain = w.bossBrains.get(boss);
      const hp = Math.floor(boss.maxHp/2), damage = boss.damage, speed = boss.speedMult;
      const play = t.H.play, announce = w.events.onAnnounce;
      let sounds=0, messages=0;
      const bursts = () => w.fx.filter(fx => fx.duration===600 && fx.upright && fx.anchor?.x===boss.x && fx.anchor?.y===boss.y);
      try {
        t.H.play = function(id,...args) { if (id === "monk_fury") sounds++; return play.call(this,id,...args); };
        w.events.onAnnounce = text => { if (text.includes(t.d(boss.def.name))) messages++; };
        boss.hp = hp+1;
        w.updateEnemies(0,0);
        if (boss.furyWisps || boss.sprite.furyGlow || boss.tierFury || boss.damage !== damage || sounds || messages) throw Error("Premature fury");
        boss.attackCd = brain.gcd = brain.ready[0] = 2;
        const initialX=boss.x, initialY=boss.y, time=w.time;
        // The finishing blow, an extra hit and a burn can each cross the threshold.
        if (boss.def.id==="nightmare_lord") {
          w.procDamage(boss,boss.maxHp*3,"bash","test",0xffffff);
        } else if (boss.def.id==="mighty_deviruchi") {
          boss.burnUntil=w.time+1;boss.burnTick=.5;boss.burnDps=boss.maxHp*4;
          w.updateEnemies(0,0);
          boss.burnUntil=0;
        } else {
          const before=w.mvpDealt;
          w.damageEnemy(boss,boss.maxHp*3,{src:"bash",final:true});
          if (w.mvpDealt-before!==1) throw Error("Overkill counted beyond the phase boundary");
        }
        if (!boss.tierFury || boss.dead || boss.hp!==hp || boss.damage!==damage*2 || boss.speedMult!==speed*2) throw Error("Half-HP stats");
        if (Math.abs(boss.furyUntil-time-.6)>1e-7) throw Error("Fury duration");
        for (const elapsed of [0,.25,.599]) {
          w.time=time+elapsed;
          w.damageEnemy(boss,boss.maxHp*3,{src:"bash",final:true});
          w.procDamage(boss,boss.maxHp*3,"bash","test",0xffffff);
          boss.bleedUntil=w.time+1;boss.bleedTick=.5;boss.bleedDps=boss.maxHp*3;
          w.updateEnemies(.05,50);
          boss.bleedUntil=0;
          if (boss.dead || boss.hp!==hp || boss.x!==initialX || boss.y!==initialY ||
              [boss.attackCd,brain.gcd,brain.ready[0]].some(cd=>cd!==2)) throw Error("Fury must freeze damage and action during the burst");
        }
        if (sounds!==1 || messages!==1 || bursts().length!==1 || boss.damage!==damage*2) throw Error("Fury burst, sound and announcement must occur once");
        w.time=time+.6;
        w.updateEnemies(.05,50);
        if ([boss.attackCd,brain.gcd,brain.ready[0]].some(cd=>Math.abs(cd-1.9)>1e-6)) throw Error("Fury cooldowns");
        const wisps=boss.furyWisps;
        if (wisps?.sheet.id!=="fx_biolab_aura" || wisps.parent!==boss.view || !(boss.sprite.furyGlow>0)) throw Error("Missing Bio Lab aura");
        const first=wisps.texture;
        boss.updateView(120,boss.furyUntil+.12);
        if (wisps.texture===first) throw Error("Frozen aura");
        boss.updateView(0,boss.furyUntil+6.02);
        if (wisps.texture!==first || boss.furyWisps!==wisps) throw Error("Aura should loop without allocating new sprites");
        w.procDamage(boss,3,"bash","test",0xffffff);
        if (boss.hp!==hp-3) throw Error("Boss remained immune after 600 ms");
        fury.push({id:boss.def.id,damage:boss.damage,speed:boss.speedMult,hp:boss.hp});
      } finally { t.H.play = play; w.events.onAnnounce = announce; }
    };
    const advance = until => {
      while (w.time < until) {
        if (w.state !== "playing") throw Error("Battle stopped at " + w.time + " " + w.state);
        w.tick(.05);
        if (Math.floor(w.time * 20) % 50 === 0) {
          for (const mob of w.enemies) {
            if (mob.dead || mob.removed) continue;
            if (!w.spawnable(mob.x,mob.y)) throw Error(mob.def.id + " escaped the courtyard");
            if (!mob.def.boss) monsters.add(mob.def.sprite ?? mob.def.id);
          }
        }
      }
    };
    for (const time of [180,360,540]) {
      advance(time - .15);
      if (w.bosses.length) throw Error("Early boss at " + w.time);
      advance(time + .2);
      const boss = w.bosses[0];
      if (!boss || !w.spawnable(boss.x, boss.y)) throw Error("Unreachable boss at " + time);
      bosses.push(boss.def.id);
      checkFury(boss);
      if (time === 360) {
        const summon = w.bossBrains.get(boss).skills.find(skill => skill.name === "Llamada infernal");
        const count = w.enemies.length;
        summon.run(w,boss);
        const adds = w.enemies.slice(count);
        if (adds.length !== 4 || adds.some(e=>e.def.id !== "deviruchi" || !w.spawnable(e.x,e.y))) {
          throw Error("Expected four reachable Deviruchis");
        }
      }
      if (time !== 540) {
        advance(time + 12);
        w.forceKill(boss);
      }
    }
    const boss = w.bosses[0], skills = w.bossBrains.get(boss).skills;
    const cross = skills.find(skill => skill.name === "Cruz espectral");
    const hurt = w.hurtPlayer, home = {x:w.player.x, y:w.player.y};
    const hits = [];
    w.hurtPlayer = (damage, source) => { if (source === boss) hits.push(damage); };
    const cast = () => cross.run(w,boss,{aim:()=>w.player});
    const resolve = () => { for (let i=0;i<40;i++) w.updateFxList(50); };
    cast();
    const angle = Math.atan2(home.y-boss.y,home.x-boss.x) + Math.PI/4;
    w.player.x += Math.cos(angle)*145;
    w.player.y += Math.sin(angle)*145;
    resolve();
    if (hits.length) throw Error("The cross followed the player after casting");
    Object.assign(w.player,home);
    cast();
    resolve();
    if (hits.length !== 1) throw Error("The centre of the cross should hit once");
    w.hurtPlayer = hurt;
    const snapshot = JSON.parse(JSON.stringify(w.snapshot()));
    t.cl();
    const resumed = await t.enter(snapshot);
    const restored = resumed.bosses[0];
    if (restored?.def.id !== "doppelganger" || !resumed.spawnable(restored.x,restored.y)) throw Error("MVP did not resume");
    const last = fury.at(-1);
    if (!snapshot.bosses[0].tierFury || !restored.tierFury || restored.damage!==last.damage ||
        restored.speedMult!==last.speed || restored.hp!==last.hp) throw Error("Fury state changed across save/resume");
    resumed.updateEnemies(0,0);
    if (restored.damage!==last.damage || restored.speedMult!==last.speed) throw Error("Fury stacked after resume");
    if (!restored.furyWisps || !restored.sprite.furyGlow) throw Error("Active aura did not survive resume");
    resumed.state="paused";
    return {monsters:[...monsters].sort(),bosses,fury,skills:skills.map(skill=>t.d(skill.name)),deadline:resumed.mvpUntil};
  });
  assert.deepEqual(combat.monsters, ["deviruchi","ghoul","hunter_fly","marionette","nightmare","whisper"]);
  assert.deepEqual(combat.bosses, ["nightmare_lord","mighty_deviruchi","doppelganger"]);
  assert.deepEqual(combat.skills,["幽冥斬","狂怒","死靈瞬襲","死靈十字斬"]);
  assert.ok(Math.abs(combat.deadline - 720) < .1);
  const ending = await page.evaluate(() => {
    const w = window.geffenTest.world();
    w.state="playing";
    const advance = until => {
      while (w.time < until) {
        if (w.state !== "playing") throw Error("Resumed battle stopped at " + w.time);
        w.tick(.05);
      }
    };
    advance(719.8);
    const before = w.meteorsOn;
    advance(720.2);
    const after = w.meteorsOn;
    w.forceKill(w.bosses[0]);
    w.tick(.05);
    return {before,after,killed:w.snapshot().mvpsKilled,closing:w.snapshot().closeAt > 720};
  });
  assert.deepEqual(ending, {before:false,after:true,killed:["doppelganger"],closing:true});
  // A fresh run with all challenge toggles off must still have T4 fury.
  await page.evaluate(async () => {
    const t=window.geffenTest;
    t.cl();
    const w=await t.enter(undefined,0);
    if (w.t3Boss) throw Error("Unexpected stronger-boss modifier");
    w.time = w.waveTime = 540;
    w.nextBoss = 2;
    w.spawn(.05);
    const boss=w.bosses[0];
    const [x,y]=w.walk.nearestWalkable(w.player.x+190,w.player.y+50);
    boss.x=x; boss.y=y;
    const initial=boss.damage;
    w.tick(.05);
    boss.burnUntil=w.time+.1;boss.burnTick=.5;boss.burnDps=boss.maxHp*4;
    w.updateEnemies(0,0);
    boss.burnUntil=0;
    if (!boss.tierFury || boss.damage!==initial*2) throw Error("Fury should also activate during normal play");
    w.time+=.2;
    w.updateFxList(200);
    w.renderWorld();
    w.state="paused";
  });
  await page.waitForFunction(() => {
    const bar=document.querySelector("#boss-bar .bar > div");
    if (!bar || !bar.parentElement.clientWidth) return false;
    return Math.abs(bar.clientWidth/bar.parentElement.clientWidth-.5)<.02;
  },undefined,{timeout:6000});
  await page.screenshot({path:"test-results/geffen-fury.png"});
  await page.evaluate(async () => {
    const t=window.geffenTest, w=t.world();
    const save=JSON.parse(JSON.stringify(w.snapshot()));
    const saved=save.bosses[0];
    if (Math.abs(saved.furyLeft-.4)>1e-7 || saved.hp!==Math.floor(saved.maxHp/2)) throw Error("Partial Fury save");
    t.cl();
    const next=await t.enter(save,0), boss=next.bosses[0];
    if (Math.abs(boss.furyUntil-next.time-.4)>1e-7) throw Error("Fury reset during resume");
    next.time+=.399;
    next.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true});
    if (boss.dead || boss.hp!==saved.hp) throw Error("Early damage after resume");
    next.time+=.001;
    next.updateEnemies(0,0);
    next.updateFxList(410);
    next.time+=.32;
    boss.updateView(16,next.time);
    if (!boss.furyWisps || !boss.sprite.furyGlow) throw Error("Missing aura after resuming a partial burst");
    next.renderWorld();
    next.state="paused";
  });
  await page.waitForFunction(()=>[...window.geffenTest.world().world3d.furyBatches.values()].some(batch=>batch.count>0));
  await page.screenshot({path:"test-results/geffen-aura.png"});
  await page.evaluate(() => {
    const t=window.geffenTest, game=t.world(), boss=game.bosses[0];
    const frenzy=game.bossBrains.get(boss).skills.find(skill=>skill.name==="Furia");
    const texture=t.fxTextures.get("tex_agi_up");
    if (!texture) throw Error("Increase AGI texture not loaded");
    const agility=()=>game.fx.filter(f=>f.view.children[0]?.texture===texture);
    const play=t.H.play;
    let sounds=0;
    t.H.play=function(id,...args) {
      if (id==="ef_incagility") sounds++;
      return play.call(this,id,...args);
    };
    try {
      frenzy.run(game,boss);
      frenzy.run(game,boss);
      const [fx]=agility();
      if (sounds!==1 || agility().length!==1 || !fx.upright) throw Error("Frenzy must play Increase AGI once");
      boss.x+=24;
      boss.updateView(300,game.time+.3);
      game.time+=.3;
      game.updateFxList(300);
      if (fx.anchor.x!==boss.x || fx.anchor.y!==boss.y || !boss.furyWisps || !boss.sprite.furyGlow)
        throw Error("Increase AGI must follow the boss alongside the red aura");
      game.renderWorld();
    } finally { t.H.play=play; }
  });
  await page.screenshot({path:"test-results/geffen-frenzy.png"});
  await page.evaluate(() => {
    const t=window.geffenTest, game=t.world();
    game.time+=.7;
    game.updateFxList(700);
    if (game.fx.some(f=>f.view.children[0]?.texture===t.fxTextures.get("tex_agi_up")))
      throw Error("Increase AGI outlived the original effect");
    game.passiveFx("increase_agi");
    const playerFx=game.fx.find(f=>f.view.children[0]?.texture===t.fxTextures.get("tex_agi_up"));
    if (playerFx?.anchor.x!==game.player.x || playerFx.anchor.y!==game.player.y)
      throw Error("Normal Increase AGI must still target the player");
  });
  await page.evaluate(() => {
    const next=window.geffenTest.world(), boss=next.bosses[0];
    const wisps=boss.furyWisps;
    const oldX=boss.x;
    boss.x+=36;
    boss.setState("attack");
    boss.updateView(80,next.time+.08);
    if (boss.view.x!==oldX+36 || wisps.parent!==boss.view || !boss.sprite.furyGlow) throw Error("Aura lost the attacking boss");
    boss.sprite.alpha=0;
    boss.updateView(0,next.time+.1);
    if (wisps.alpha!==0) throw Error("Aura visible on hidden boss");
    boss.sprite.alpha=1;
    next.state="playing";
    next.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true});
    if (!boss.dead || !next.mvpsKilled.includes("doppelganger")) throw Error("Second lethal hit should kill");
    boss.updateView(16,next.time);
    if (boss.furyWisps || boss.sprite.furyGlow || !wisps.destroyed) throw Error("Aura remained after death");
  });
  const meleeChecks = await page.evaluate(async () => {
    const t = window.geffenTest;
    t.cl();
    const game = await t.enter(undefined,0);
    game.time=540;
    game.nextBoss=2;
    game.spawn(.05);
    game.spawnHold=true;
    game.god=false;
    game.pickShieldUntil=0;
    const boss=game.bosses[0], brain=game.bossBrains.get(boss);
    const {x,y}=game.player;
    brain.ready.fill(90);
    Object.assign(game.stats,{armor:0, def:0, damageReduction:0, flee:0});
    const step=frames=>{
      for(let i=0;i<frames;i++) {
        game.time+=1/60;
        game.updateEnemies(1/60,1000/60);
      }
    };
    const hit=(distance,action)=>{
      Object.assign(boss,{x:x+distance,y,attackCd:0,losAt:0});
      boss.setState("move");
      const hp=game.hp=game.stats.maxHp;
      step(1);
      if(!boss.basicStrike) throw Error("No melee wind-up at "+distance);
      if(game.hp!==hp) throw Error("Instant contact damage");
      action?.();
      step(13);
      game.player.x=x;
      return hp-game.hp;
    };
    const damage=hit(70);
    game.stats.flee=1;
    const dodge=hit(55);
    game.stats.flee=0;
    const escaped=hit(55,()=>{game.player.x=x-120});
    const cast=hit(55,()=>{brain.gcd=0;brain.ready[0]=0});
    game.state="paused";
    return {damage,expected:Math.round(boss.damage*.30),dodge,escaped,cast,
      optedIn:Object.values(t.Xe).filter(e=>e.bossMelee).map(e=>e.id).sort()};
  });
  assert.ok(meleeChecks.damage>0);
  assert.deepEqual(meleeChecks,{damage:meleeChecks.expected,expected:meleeChecks.expected,dodge:0,escaped:0,cast:0,
    optedIn:["doppelganger","lab_assassin","lab_blacksmith","lab_knight"]});
  const rates = await measureFury(page);
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 20,
    `Expected ${expected} ms within one game tick, observed ${actual} ms`);
  for (const run of rates) {
    const rate=(run.enrage ? 2 : 1)*(run.frenzy ? 2 : 1);
    assert.deepEqual(run.skills,["幽冥斬","狂怒","死靈瞬襲"]);
    assert.equal(run.label,run.frenzy ? "狂怒 ×"+rate : "");
    assert.deepEqual(run.casts.map(c=>c.name),[...run.frenzy?["Furia"]:[],"Tajo espectral","Tajo espectral"]);
    const slashes=run.casts.slice(-2);
    assert.equal(run.hits.length,2);
    for (const [i,hit] of run.hits.entries()) near(hit-slashes[i].at,1050/rate);
    near(run.hits[1]-run.hits[0],5000/rate);
    for (const ms of run.animations) near(ms,450/rate);
    assert.equal(run.animations.length,2);
    const gap = run.melee.filter(h=>h.at>run.hits[0] && h.at<slashes[1].at);
    assert.ok(gap.length >= 2, "no melee in skill gap: "+JSON.stringify(run));
    near(gap[1].at-gap[0].at,1400/rate);
    for (const hit of run.melee) {
      assert.equal(hit.amount,run.damage*.30);
      const swing=run.swings.filter(s=>s.at<hit.at).at(-1);
      near(swing.ms,450/rate);
      near(hit.at-swing.at,135/rate);
    }
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({setup,start,combat,ending,meleeChecks,rates}, null, 2));
} finally {
  await browser?.close();
  server.kill();
}
