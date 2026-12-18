import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";

// Evil Snake Lord in a party Lantern Festival: three players quick-party into
// the festival with the solo chance set to 0 and lit incense in their stash.
// The party must still always get Evil Snake Lord, nobody's incense is used,
// every member has it in its boss list with its sprite loaded, non-hosts see
// the host's Evil Snake Lord, and the member who takes over keeps it.
// White Lady's personal ball must reach all three clients, including remote
// deaths, and the final packet must repair a missed ledger before settlement.
const root=new URL("../",import.meta.url),results=new URL("../test-results/party-snake/",import.meta.url);
await mkdir(results,{recursive:true});
const battle=createPartyServer(),battleURL=await battle.listen();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",battleURL],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  let output="";const timer=setTimeout(()=>reject(Error("Local game did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once("error",reject);
});
const main=await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8");
const town=JSON.parse(await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-config.json",import.meta.url),"utf8"));
town.room+="-party-snake-"+crypto.randomUUID().slice(0,8);town.chatRelay={...town.chatRelay,enabled:false};
const townBus=await townRealtimeFixture();
const hook=`
Be.fpsCap=true;Be.fpsLimit=15;
window.__qpTest={world:()=>W,lobby:()=>ce,materials:()=>Pt().materials,stageIndex:id=>We.findIndex(stage=>stage.id===id),sheet:id=>{try{return!!re.sheetInfo(id)}catch{return false}},incense:()=>Pt().materials[ku]??0,giveIncense(n){const s=Pt();Yo({...s,materials:{...s.materials,[ku]:n}});uT(!0);},
 gs:300,
 make(name,job){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};
   const originalScore=hl;
   hl=character=>character.id===c.id?this.gs:originalScore(character);
   io(c);window.dispatchEvent(new Event('ro-local-save-imported'));}};`;
const report={errors:[]};let browser;const people=[];

async function person(name,job,{mobile=false,central=false}={}){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
  await context.grantPermissions(["local-network-access"]);
  const page=await context.newPage();
  page.on("pageerror",error=>{report.errors.push(`${name}: ${error.message}`);console.error(name,error.stack);});
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("**/standalone-town-config.json",r=>r.fulfill({json:town}));
  await page.route("**/vendor/supabase-client.js",r=>r.fulfill({contentType:"text/javascript",body:townBus.vendorSource}));
  await page.route(url,async route=>{const response=await route.fetch();const headers={...response.headers()};headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'",`connect-src 'self' ${townBus.address}`);await route.fulfill({response,headers});});
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.__qpTest&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await page.locator("#sp-play").click();await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(({name,job})=>window.__qpTest.make(name,job),{name,job});
  if(central){
    await page.locator("#btn-play").click();
    await page.locator("#lobby-quick:not([hidden])").waitFor({timeout:120000});await page.locator("#loading").waitFor({state:"hidden",timeout:120000});
  }else{
    await page.locator("#btn-town").click();
    await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});
    await page.locator("#loading").waitFor({state:"hidden",timeout:120000});await page.locator("[data-town-captain]").waitFor();
  }
  const value={page,context,name};people.push(value);console.log(`${name}: ready`);return value;
}

async function pickLouyang(page){
  // Open the captain's real menu without walking three clients to the NPC.
  await page.evaluate(()=>window.__qpTest.lobby().npcs.find(npc=>npc.id==="captain").onTalk());
  await page.locator('[data-captain-action="quick"]').click({timeout:15000});
  await page.locator("#stages:not(.hidden)").waitFor();
  const index=await page.evaluate(()=>window.__qpTest.stageIndex("louyang"));
  const card=page.locator(`#stg-list .stg-card[data-i="${index}"]`);
  await page.locator("#stg-pages button").nth(1).click();
  await card.click();
  assert.match(await card.locator(".stg-lv").textContent(),/30\+$/);
  assert.match(await page.locator("#stg-detail .stg-banner-lv").textContent(),/30\+$/);
  assert.match(await page.locator("#stg-detail .stg-req").textContent(),/\b300\b/);
}
async function quick(value){
  await pickLouyang(value.page);
  assert.ok(await value.page.locator("#stg-go").isEnabled(),"GS 300 can enter at level 1");
  await value.page.locator("#stg-go").click();
  await value.page.locator("#town-quick-party:not([hidden])").waitFor();
}
const rareState=value=>value.page.evaluate(()=>{const w=window.__qpTest.world();return{rare:w.rareId??null,inScript:w.script.bosses.some(b=>b.id==="dark_snake_lord"),sheet:window.__qpTest.sheet("dark_snake_lord"),host:!!w.coop?.isHost,snake:w.enemies.some(e=>!e.dead&&e.def.id==="dark_snake_lord"),stage:w.stageId};});
try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});

  const people=[await person("蛇王測試甲","swordsman"),await person("蛇王測試乙","mage"),await person("蛇王測試丙","acolyte")];
  for(const value of people)await value.page.evaluate(async()=>{const m=await import(new URL("build/soul_linker-JI7_ZzFw.js",location.href).href);m.c5.louyang.rare.chance=0;});
  for(const value of people)await value.page.evaluate(()=>window.__qpTest.giveIncense(3));
  const first=people[0].page;
  await first.evaluate(()=>window.__qpTest.gs=299);
  await pickLouyang(first);
  assert.ok(await first.locator("#stg-go").isDisabled(),"GS 299 cannot queue for the festival");
  await first.locator("#stg-close").click();
  await first.evaluate(()=>window.__qpTest.gs=300);
  for(const value of people)await quick(value);
  for(const value of people)await value.page.waitForFunction(()=>!!window.__qpTest.world()?.standaloneParty&&window.__qpTest.world().coop?.started,null,{timeout:90000});
  const states=await Promise.all(people.map(rareState));console.log("after start",JSON.stringify(states));
  report.afterStart=states;
  {
    for(const s of states){assert.equal(s.stage,"louyang");assert.equal(s.rare,"dark_snake_lord");assert.ok(s.inScript);assert.ok(s.sheet,"sprite loaded");}
    // Party runs never use incense, not even the host's.
    report.incenseLeft=await Promise.all(people.map(value=>value.page.evaluate(()=>window.__qpTest.incense())));
    assert.deepEqual(report.incenseLeft,[3,3,3]);
    const host=people[states.findIndex(s=>s.host)],rest=people.filter(p=>p!==host);
    for(const value of people)await value.page.evaluate(()=>{const w=window.__qpTest.world();w.autoPick=true;w.damagePlayer=()=>0;});
    await host.page.evaluate(()=>{const w=window.__qpTest.world();w.spawnBoss("bacsojin",w.player.x+900,w.player.y);});
    for(const value of rest)await value.page.waitForFunction(()=>window.__qpTest.world().enemies.some(e=>!e.dead&&e.def.id==="bacsojin"),null,{timeout:30000});
    // Only the host kills White Lady; teammates are far from the pickup and
    // receive the death through netKill rather than a local finishing blow.
    await host.page.evaluate(()=>{const w=window.__qpTest.world(),boss=w.enemies.find(e=>!e.dead&&e.def.id==="bacsojin");boss.hp=0;w.killEnemy(boss);});
    for(const value of people)await value.page.waitForFunction(()=>window.__qpTest.world().runBalls.filter(b=>b===1).length===1,null,{timeout:30000});
    report.whiteLadyBalls=await Promise.all(people.map(value=>value.page.evaluate(()=>[...window.__qpTest.world().runBalls])));
    assert.deepEqual(report.whiteLadyBalls,[[1],[1],[1]]);
    console.log("all three players received White Lady's ball");
    // The early White Lady fixture precedes the scheduled mini bosses, so
    // explicitly spawn the rare boss instead of waiting through the festival.
    await host.page.evaluate(()=>{const w=window.__qpTest.world();if(!w.enemies.some(e=>!e.dead&&e.def.id==="dark_snake_lord"))w.spawnBoss("dark_snake_lord",w.player.x+220,w.player.y);});
    for(const value of rest)await value.page.waitForFunction(()=>window.__qpTest.world().enemies.some(e=>!e.dead&&e.def.id==="dark_snake_lord"&&e.sprite),null,{timeout:30000});
    report.replicasSeeSnake=true;console.log("replicas see Evil Snake Lord");
    await host.context.close();
    await Promise.race(rest.map(value=>value.page.waitForFunction(()=>!!window.__qpTest.world()?.coop?.isHost,null,{timeout:120000})));
    const after=await Promise.all(rest.map(rareState));console.log("after handoff",JSON.stringify(after));
    const next=after.find(s=>s.host);assert.ok(next&&next.rare==="dark_snake_lord"&&next.inScript&&next.snake,"the new host keeps Evil Snake Lord");
    report.handoffKeepsSnake=true;
    const successor=rest[after.findIndex(s=>s.host)],replica=rest.find(p=>p!==successor);
    assert.deepEqual(await successor.page.evaluate(()=>[...window.__qpTest.world().runBalls]),[1]);
    await successor.page.evaluate(()=>{const w=window.__qpTest.world(),boss=w.enemies.find(e=>!e.dead&&e.def.id==="dark_snake_lord");boss.hp=0;w.killEnemy(boss);});
    for(const value of rest)await value.page.waitForFunction(()=>window.__qpTest.world().runBalls.includes(2),null,{timeout:30000});
    // Missed snapshots/deaths must still be repaired by the final over packet,
    // which the room service also replays to a reconnecting member.
    await replica.page.evaluate(()=>{const w=window.__qpTest.world();w.coop.applyMobs=()=>{};w.runBalls=[];});
    await successor.page.evaluate(()=>window.__qpTest.world().events.onGameOver(true));
    for(const value of rest)await value.page.locator("#gameover:not(.hidden)").waitFor({timeout:30000});
    report.settledBalls=await Promise.all(rest.map(value=>value.page.evaluate(()=>{const m=window.__qpTest.materials();return[m[25764]??0,m[25759]??0];})));
    assert.deepEqual(report.settledBalls,[[1,1],[1,1]]);
    await replica.page.evaluate(()=>{const w=window.__qpTest.world();w.coop.onData(w.coop.host,{k:"over",win:true,balls:[1,2]});});
    assert.deepEqual(await replica.page.evaluate(()=>{const m=window.__qpTest.materials();return[m[25764],m[25759]];}),[1,1]);
    report.finalPacketRepairsRewards=true;
  }
  assert.deepEqual(report.errors,[]);report.ok=true;
}catch(error){report.ok=false;report.error=String(error.stack??error);}
finally{
  console.log(JSON.stringify(report,null,1));server.kill();
  // Closing the proxy and browser together prevents idle network connections
  // from leaving a completed test waiting indefinitely during teardown.
  await Promise.race([
    Promise.allSettled([browser?.close(),battle.close?.(),townBus.close?.()]),
    new Promise(resolve=>setTimeout(resolve,10000)),
  ]);
  process.exit(report.ok?0:1);
}
