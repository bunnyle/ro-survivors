import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createPartyServer} from '../server/party-server.mjs';
const root=new URL('../',import.meta.url),results=new URL('../test-results/pvp/',import.meta.url);await mkdir(results,{recursive:true});
let time=Date.now();const app=createPartyServer({now:()=>time,rateNow:Date.now}),base=await app.listen();
const server=spawn('python3',['serve_local.py','--no-browser','--port','0','--party-server',base],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{let output='';server.stdout.on('data',data=>{output+=data;const m=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m)resolve(m[0]);});server.once('error',reject);});
const main=await readFile(new URL('../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js',import.meta.url),'utf8');
const pvpSource=await readFile(new URL('../ro-survivors-frontend-2026-12-02/standalone-pvp.js',import.meta.url),'utf8');
// Fair mode stays hidden in production; enable it only in isolated test responses.
const fairProtocol=(await readFile(new URL('../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js',import.meta.url),'utf8')).replace('export const PVP_FAIR_UI_ENABLED = false;','export const PVP_FAIR_UI_ENABLED = true;');
// Keep UI/build assertions independent of autonomous kills. The direct spawn,
// growth and original population-budget checks below exercise real combat.
const hook=`Be.fpsCap=true;Be.fpsLimit=15;const originalPvpCoop=createStandaloneCoop;createStandaloneCoop=(game,...args)=>{const coop=originalPvpCoop(game,...args);if(game.pvp){game.__pvpOriginalSpawn=game.spawn;game.spawn=()=>{};}return coop;};window.__pvpTest={world:()=>W,controller:()=>Ot,launch:()=>standalonePartyLaunch,plaza:async()=>{const id=pc??Ht?.id;await os(id);},pause:()=>{if(W.state==="paused")gt("pause");else _c();},solo:async()=>{const c=st(pc);Ws();await Zi(c,undefined,An,"prontera");},stopSolo:async()=>{const id=Ht.id;cl();td(id);await enterStandaloneSouthGate(id,()=>{});},builds:()=>standalonePvpBuilds,character:()=>st(pc??Ht?.id),snapshot:()=>JSON.stringify(Tn()),stats:char=>{const load=yg(char),stats=Ia(Oc(char));load.applyStats(stats);return stats;},panel:job=>openPvpBuildEditor({builds:standalonePvpBuilds,character:{...st(pc),job,promotion:undefined},onApply:()=>{},onClose:()=>{}}),make(name,job){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};io(c);window.dispatchEvent(new Event('ro-local-save-imported'));}};`;
const townFixture=`export async function createTownNetwork(options){queueMicrotask(()=>{options.onStatus('online');options.onCount(1);});return {online:true,sendMotion:async()=>true,sendLook:async()=>true,peer:()=>undefined,sendWhisper:async()=>({ok:false,reason:'missing'}),sendChat:async()=>({ok:true}),sendEmote:async()=>true,resync(){},async close(){}};}`;
const report={errors:[],packets:[],checks:[]};let browser;const buildOnly=process.argv.includes('--build-only'),duel=process.argv.includes('--duel');
async function verifyBuildEditor(page){
 const before=await page.evaluate(()=>window.__pvpTest.snapshot());
 await page.locator('[data-party-action="ready"]').click();
 await page.locator('[data-party-action="build"]').click();
 await page.locator('#pvp-build-editor').waitFor();
 assert.equal([...app.rooms.values()][0].members.get(1).ready,false);
 assert.equal(await page.locator('[data-load="last"]').isDisabled(),true);
 for(const key of ['str','agi','vit','int','dex','luk']){await page.locator('#pvp-stat-'+key).fill('99');await page.locator('#pvp-stat-'+key).press('Tab');}
 assert.equal(await page.locator('[data-apply]').isDisabled(),true);
 await page.locator('[data-reset-stats]').click();
 await page.locator('#pvp-stat-str').fill('30');await page.locator('#pvp-stat-str').press('Tab');
 await page.locator('#pvp-build-editor [data-tab="skills"]').click();
 await page.locator('#pvp-build-editor .tree-col.active .talent.can').first().click();
 await page.locator('[data-talent-delta="1"]').click();
 await page.locator('[data-save="0"]').click();
 await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-build-skills-desktop.png',results))});
 await page.locator('#pvp-build-editor [data-tab="stats"]').click();
 for(const [slot,value] of [[1,31],[2,32]]){await page.locator('#pvp-stat-str').fill(String(value));await page.locator('#pvp-stat-str').press('Tab');await page.locator(`[data-save="${slot}"]`).click();}
 await page.locator('[data-load="0"]').click();assert.equal(await page.locator('#pvp-stat-str').inputValue(),'30');
 await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-build-stats-desktop.png',results))});
 await page.setViewportSize({width:390,height:844});await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-build-stats-mobile.png',results))});
 await page.locator('#pvp-build-editor [data-tab="skills"]').click();await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-build-skills-mobile.png',results))});
 await page.locator('#pvp-build-editor .tree-col.active .talent.can').first().click();await page.locator('[data-talent-delta="1"]').click();
 await page.locator('[data-apply]').click();await page.locator('#pvp-build-editor').waitFor({state:'detached'});await page.setViewportSize({width:1280,height:900});
 assert.equal(await page.evaluate(()=>window.__pvpTest.snapshot()),before);
 const state=await page.evaluate(()=>{
  const test=window.__pvpTest,builds=test.builds(),c=test.character(),build=builds.current(c.job),other={...c,level:99,stats:{str:99,agi:99,vit:99,int:99,dex:99,luk:99},talents:{bad:99},inventory:[{uid:'cheat',itemId:1101,quality:3,refine:10,cards:[4001]}],equipped:{weapon:'cheat'},pet:'poring',pets:{poring:{level:99}}};
  const a=builds.character(c,build),b=builds.character(other,build);
  return {slots:builds.memory(c.job).slots.map(s=>s.build.stats.str),last:builds.memory(c.job).last,a:test.stats(a),b:test.stats(b),gear:a.inventory,allJobs:builds.adapter.jobs().map(job=>({job,valid:!!builds.normalize(builds.blank(job)),caps:builds.adapter.lineage(job).map(j=>builds.adapter.skillBudget(job,j))}))};
 });
 assert.deepEqual(state.slots,[30,31,32]);assert.equal(state.last,null);assert.deepEqual(state.a,state.b);assert.deepEqual(state.gear,[]);assert.ok(state.allJobs.every(j=>j.valid&&j.caps.every(n=>n>=50)));
 report.checks.push('Lv 99 budget, native talent allocation, three saved slots, original save isolation, equal stats regardless of equipment, all-job full skill budgets');
 // A second-job specialization uses its own full 50-point pool and preserves base-job points.
 await page.evaluate(()=>window.__pvpTest.panel('knight'));await page.locator('#pvp-build-editor [data-tab="skills"]').click();
 await page.locator('#pvp-build-editor .tree-col.active [data-spec]').click();await page.locator('#pvp-build-editor .tree-col.active .talent.can').first().click();await page.locator('[data-talent-delta="1"]').click();
 await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-build-knight.png',results))});
 for(const size of [{width:390,height:844},{width:844,height:390},{width:1024,height:600}]){
  await page.setViewportSize(size);await page.waitForTimeout(150);const box=await page.locator('.pvp-build-window').boundingBox();
  assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=size.width+1&&box.y+box.height<=size.height+1,JSON.stringify({size,box}));
  await page.screenshot({animations:'disabled',path:fileURLToPath(new URL(`pvp-build-${size.width}x${size.height}.png`,results))});
 }
 await page.setViewportSize({width:1280,height:900});await page.locator('[data-close]').click();report.checks.push('build editor stays inside desktop, portrait and landscape viewports');
}
try{
 const chrome=process.env.CHROME_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
 browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
 const people=[];
 for(const [index,job] of (buildOnly?['swordsman']:duel?['swordsman','mage']:['swordsman','mage','archer','acolyte']).entries()){
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'}),page=await context.newPage();
  page.on('response',async response=>{if(response.url().startsWith(base)&&response.status()>=400)console.error('Room API',index,response.status(),await response.text().catch(()=>'<response disposed>'));});
  page.on('console',message=>{if(message.type()==='error'&&!/Content Security Policy|Service Worker|service worker:|Failed to load resource/.test(message.text()))console.error('Game console',index,message.text().slice(0,600));});
  page.on('pageerror',e=>{report.errors.push(e.stack);console.error(e.stack);});
  page.on('websocket',s=>s.on('framesent',f=>{try{const p=JSON.parse(f.payload);if(p.t==='run'||p.t.startsWith('pvp'))report.packets.push({player:index,type:p.t,k:p.d?.k,...p.t==='pvpKills'?{ids:p.kills.map(k=>k.nid)}:{}});}catch{}}));
  const instrumented=main.replace('async function loadStandalonePartyBattle(launch){','async function loadStandalonePartyBattle(launch){if(window.__holdPvpOpening){document.querySelector("#loading .loading-text").textContent="PVP 開場載入中…";gt("loading");await new Promise(resolve=>window.__releasePvpOpening=resolve);window.__holdPvpOpening=false;}');
  await page.route('**/build/main-B5fPZH1M.js',r=>r.fulfill({contentType:'text/javascript',body:instrumented+hook}));
  await page.route('**/standalone-pvp.js',r=>r.fulfill({contentType:'text/javascript',body:pvpSource.replace('  const update=coop.update.bind(coop);','  window.__pvpRuntime=()=>({finished,destroyed,outbox:[...outbox.keys()],elapsed:elapsed(),updates:window.__pvpUpdates});\n  const update=coop.update.bind(coop);').replace('  coop.update=dt=>{','  coop.update=dt=>{window.__pvpUpdates=(window.__pvpUpdates??0)+1;')}));
  await page.route('**/standalone-pvp-protocol.js',r=>r.fulfill({contentType:'text/javascript',body:fairProtocol}));
  await page.route('**/standalone-town-network.js',r=>r.fulfill({contentType:'text/javascript',body:townFixture}));
  await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__pvpTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});
  await page.locator('#sp-play').click();await page.locator('#charselect:not(.hidden)').waitFor();await page.evaluate(({index,job})=>window.__pvpTest.make('對戰測試'+['甲','乙','丙','丁'][index],job),{index,job});
  if(index===0){
   await page.locator('#btn-pvp-build:not(:disabled)').scrollIntoViewIfNeeded();await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-config-character-select.png',results))});
   await page.locator('#btn-pvp-build:not(:disabled)').click();await page.locator('#pvp-build-editor').waitFor();
   await page.locator('#pvp-stat-str').fill('10');await page.locator('#pvp-stat-str').press('Tab');await page.locator('[data-apply]').click();await page.locator('#pvp-build-editor').waitFor({state:'detached'});
   assert.equal(app.rooms.size,0);report.checks.push('PVP configuration works on character selection before any room exists');
  }
  await page.locator('#btn-town').click();await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:30000});await page.locator('#loading').waitFor({state:'hidden',timeout:120000});
  if(index===0){
   await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-config-town-mobile.png',results))});await page.setViewportSize({width:1280,height:900});
   await page.locator('#town-pvp-build').click();await page.locator('#pvp-build-editor').waitFor();assert.equal(await page.locator('#pvp-stat-str').inputValue(),'10');
   await page.locator('[data-close]').click();await page.locator('#pvp-build-editor').waitFor({state:'detached'});assert.equal(app.rooms.size,0);
   report.checks.push('town configuration is available without creating or joining PVP');
  }
  await page.locator('#town-party').click();
  if(index===0){
   if(duel){
    await page.setViewportSize({width:390,height:844});await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-mode-selector-mobile.png',results))});
    assert.equal(await page.locator('[data-party-action="create-pvp-1v1"]').isVisible(),true);assert.equal(await page.locator('[data-party-action="create-pvp"]').isVisible(),true);await page.setViewportSize({width:1280,height:900});
   }
   await page.locator('[data-party-action="build"]').click();await page.locator('#pvp-build-editor').waitFor();await page.locator('[data-close]').click();await page.locator('#pvp-build-editor').waitFor({state:'detached'});
   let releaseCreate,creationRequested;const requested=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Creation request was not intercepted")),10000);creationRequested=()=>{clearTimeout(timer);resolve();};});
   await page.route(base+'/rooms',async route=>{creationRequested();await new Promise(r=>releaseCreate=r);await route.continue();});
   await page.locator(`[data-party-action="${duel?'create-pvp-1v1':'create-pvp'}"]`).click();await requested;
   await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-config-creating-room.png',results))});
   await page.locator('[data-party-action="build"]:not(:disabled)').click();await page.locator('#pvp-build-editor').waitFor();
   await page.locator('#pvp-stat-str').fill('20');await page.locator('#pvp-stat-str').press('Tab');await page.locator('[data-apply]').click();await page.locator('#pvp-build-editor').waitFor({state:'detached'});
   releaseCreate();await page.unroute(base+'/rooms');await page.locator('.party-members').waitFor();
   report.checks.push('configuration remains available while the room creation request is pending');
  }
  else{
   const code=[...app.rooms.keys()][0];await page.locator('.party-more summary').click();await page.locator('#party-room-code').fill(code);await page.locator('[data-party-action="join"]').click();
   try{await page.locator('.party-members').waitFor({timeout:10000});}catch(error){console.error('Join failed',index,[...app.rooms.values()].map(r=>({phase:r.phase,members:[...r.members.values()].map(m=>({mid:m.mid,name:m.profile.name}))})),await page.locator('#npc-text').innerText());await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-join-failure.png',results))});throw error;}
  }
  if(index===0)await verifyBuildEditor(page);
  people.push({page,context});console.log('Player',index+1,'joined');
 }
 if(buildOnly){
  const page=people[0].page;await page.evaluate(()=>window.__pvpTest.solo());await page.waitForFunction(()=>window.__pvpTest.world()&&!window.__pvpTest.world().standaloneParty);
  await page.evaluate(()=>window.__pvpTest.pause());await page.locator('#pause:not(.hidden)').waitFor();const before=await page.evaluate(()=>JSON.stringify(window.__pvpTest.world().stats));
  await page.locator('#loading').waitFor({state:'hidden',timeout:120000});
  await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-config-pause.png',results))});await page.locator('#pause-pvp-build').click();await page.locator('#pvp-build-editor').waitFor();await page.locator('#pvp-stat-str').fill('35');await page.locator('#pvp-stat-str').press('Tab');await page.locator('[data-apply]').click();await page.locator('#pvp-build-editor').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>JSON.stringify(window.__pvpTest.world().stats)),before);assert.equal(await page.evaluate(()=>window.__pvpTest.world().state),'paused');
  report.checks.push('ordinary battle pause menu configures PVP without altering current combat');
  await page.evaluate(()=>window.__pvpTest.plaza());await page.locator('#lobby-pvp-build').waitFor({timeout:120000});await page.locator('#loading').waitFor({state:'hidden',timeout:120000});
  await page.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-config-plaza.png',results))});
  await page.locator('#lobby-pvp-build').click();await page.locator('#pvp-build-editor').waitFor();await page.locator('[data-close]').click();await page.locator('#pvp-build-editor').waitFor({state:'detached'});
  await page.locator('#lobby-char').click();await page.locator('#cp-pvp-build').waitFor();await page.locator('#cp-pvp-build').click();await page.locator('#pvp-build-editor').waitFor();await page.locator('[data-close]').click();await page.locator('#pvp-build-editor').waitFor({state:'detached'});
  report.checks.push('plaza and character panel provide PVP configuration before matchmaking');

 }
 if(!buildOnly&&!duel){
 const room=[...app.rooms.values()][0],pages=people.map(p=>p.page);
 const setTime=value=>{time=value;for(const member of room.members.values())member.lastSeenAt=time;room.pvp.tick();};
 assert.equal(room.mode,'pvp');
 assert.equal(await pages[0].locator('.party-members li').count(),4);
 await pages[3].setViewportSize({width:390,height:844});await pages[3].waitForTimeout(400);
 await pages[3].waitForTimeout(300);await pages[3].screenshot({animations:"disabled",path:fileURLToPath(new URL('pvp-lobby-mobile.png',results))});
 await pages[0].screenshot({animations:"disabled",path:fileURLToPath(new URL('pvp-lobby-desktop.png',results))});
 for(const page of pages)await page.locator('[data-party-action="ready"]').click();
 await pages[0].evaluate(()=>window.__holdPvpOpening=true);
 await pages[0].locator('[data-party-action="start"]:not(:disabled)').click();
 await pages[3].waitForFunction(()=>window.__pvpTest.world()?.pvp);
 await pages[3].locator('[data-pvp-configure]').click();await pages[3].locator('#pvp-build-editor').waitFor();
 await pages[0].locator('#pvp-opening-config').click();await pages[0].locator('#pvp-build-editor').waitFor();
 assert.equal(await pages[0].evaluate(()=>window.__pvpTest.world()),null);
 assert.equal(room.pvp.view().startAt,null);
 await pages[0].locator('#pvp-stat-str').fill('40');await pages[0].locator('#pvp-stat-str').press('Tab');await pages[0].locator('[data-apply]').click();await pages[0].locator('#pvp-build-editor').waitFor({state:'detached'});
 await pages[0].screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-config-opening-loading.png',results))});
 await pages[0].evaluate(()=>window.__releasePvpOpening());
 await pages[0].waitForFunction(()=>window.__pvpTest.world()?.stats.str===40&&!window.__pvpTest.launch().configuring,null,{timeout:120000});
 report.checks.push('configuration works during the loading animation before a battle world exists');
 for(const page of pages)await page.waitForFunction(()=>window.__pvpTest.world()?.pvp&&window.__pvpTest.world().coop.me,null,{timeout:120000});
 await pages[0].waitForFunction(()=>window.__pvpTest.launch().client.room.members.length===4);
 await pages[0].locator('[data-pvp-configure]').click();await pages[0].locator('#pvp-build-editor').waitFor();
 assert.equal(room.pvp.view().startAt,null);assert.ok(room.pvp.view().preparing.includes(1));
 await pages[0].locator('#pvp-stat-str').fill('45');await pages[0].locator('#pvp-stat-str').press('Tab');await pages[0].locator('[data-apply]').click();
 await pages[0].waitForFunction(()=>{const g=window.__pvpTest.world();return g?.pvp&&g.stats.str===45&&!window.__pvpTest.launch().configuring;},{},{timeout:120000});
 assert.equal(room.pvp.view().startAt,null);assert.equal(room.members.size,4);assert.equal(room.members.get(1).mid,1);
 report.checks.push('opening configuration pauses the countdown and rebuilds the actual battle without losing the player slot');
 await pages[3].locator('[data-close]').click();await pages[3].locator('#pvp-build-editor').waitFor({state:'detached'});

 for(let i=0;i<100&&room.pvp.view().startAt===null;i++)await new Promise(r=>setTimeout(r,50));
 assert.notEqual(room.pvp.view().startAt,null);
 setTime(room.pvp.view().startAt);room.pvp.publish();
 for(const page of pages)await page.waitForFunction(()=>window.__pvpTest.world().coop.started);
 const savedAtStart=await pages[0].evaluate(()=>window.__pvpTest.builds().memory('swordsman').last);assert.equal(savedAtStart.build.stats.str,45);assert.ok(Object.keys(savedAtStart.build.talents).length>0);report.checks.push('last-battle slot updates only when combat starts');
 for(const page of pages)await page.evaluate(()=>{const g=window.__pvpTest.world();if(g.loadout.missingWeapon||g.loadout.pet)throw Error('PVP loadout inherited a pet or cannot attack');const before=g.pickups.length;for(const kind of ['loot','card','egg','drop','mystery'])g.dropPickup(kind,g.player.x,g.player.y,0);if(g.pickups.length!==before)throw Error('PVP accepted equipment drops');g.autoPick=true;g.autoChest=true;g.hp=g.stats.maxHp=1000000;});
 const originalCharacters=await pages[0].evaluate(()=>window.__pvpTest.snapshot());
 const currentStats=await pages[0].evaluate(()=>JSON.stringify(window.__pvpTest.world().stats));
 await pages[0].locator('[data-pvp-configure]').click();await pages[0].locator('#pvp-build-editor').waitFor();
 await pages[0].locator('#pvp-stat-str').fill('55');await pages[0].locator('#pvp-stat-str').press('Tab');await pages[0].locator('[data-apply]').click();await pages[0].locator('#pvp-build-editor').waitFor({state:'detached'});
 assert.equal(await pages[0].evaluate(()=>JSON.stringify(window.__pvpTest.world().stats)),currentStats);assert.equal(await pages[0].evaluate(()=>window.__pvpTest.builds().memory('swordsman').last.build.stats.str),45);
 report.checks.push('after combat starts the editor only updates the next match, not current stats or the last-battle slot');

 const teams=await Promise.all(pages.map(page=>page.evaluate(()=>{const g=window.__pvpTest.world();return {me:g.coop.me,host:g.coop.host,mates:[...g.coop.mates.keys()]};})));
 assert.deepEqual(teams.map(t=>t.host),[1,1,3,3]);assert.deepEqual(teams.map(t=>t.mates),[[2],[1],[4],[3]]);report.checks.push('two isolated two-player arenas');
 for(const page of pages)await page.evaluate(()=>{const g=window.__pvpTest.world();g.weapons=[];for(let i=0;i<1200;i++)g.tick(1/60);if(g.closeAt>=0||g.lootUntil>=0||g.state==='over')throw Error('Expedition ended PVP early');});
 report.checks.push('simulation continues beyond the expedition victory window');
 // Verify natural population continues in addition to received monsters and strengthens with time.
 const baseGrowth=await pages[0].evaluate(()=>{const g=window.__pvpTest.world();const first=g.storySpawn('orc_warrior',g.player.x+200,g.player.y);return {hp:first.maxHp,damage:first.damage,speed:first.def.speed};});
 setTime(time+120000);room.pvp.publish();await pages[0].waitForTimeout(200);
 const grown=await pages[0].evaluate(()=>{const g=window.__pvpTest.world();const later=g.storySpawn('orc_warrior',g.player.x+200,g.player.y);return {hp:later.maxHp,damage:later.damage,speed:later.def.speed};});
 assert.ok(grown.hp>baseGrowth.hp);assert.ok(grown.damage>baseGrowth.damage);assert.equal(grown.speed,baseGrowth.speed);report.checks.push('natural monsters grow stronger with match age');
 // Disable autonomous combat briefly so the ten exact kills can be inspected.
 for(const page of pages)await page.evaluate(()=>{const g=window.__pvpTest.world();g.weapons=[];g.__pvpBaseSpawn=g.__pvpOriginalSpawn??g.spawn;g.spawn=()=>{};for(const e of g.enemies)g.vanishEnemy(e);});
 const sent=await pages[0].evaluate(()=>{const g=window.__pvpTest.world(),monsters=[];for(let i=0;i<10;i++){const e=g.spawnEnemy('orc_warrior',1,false);e.maxHp=e.hp=100;e.damage=20;e.def={...e.def,speed:80,def:4,mdef:3};e.speedMult=1;g.killEnemy(e);monsters.push(e.nid);}return monsters;});assert.equal(sent.length,10);
 for(let i=0;i<300&&room.pvp.view().teams[0].kills<10;i++)await new Promise(r=>setTimeout(r,30));
 if(room.pvp.view().teams[0].kills!==10){
  const diagnostics={server:{phase:room.phase,state:room.pvp.view(),members:[...room.members.values()].map(m=>({mid:m.mid,host:room.hosts[m.team],running:m.running,ws:m.ws?.readyState,lastSeen:m.lastSeenAt}))},clients:await Promise.all(pages.map(page=>page.evaluate(()=>{const g=window.__pvpTest.world(),l=window.__pvpTest.launch();return {state:g.state,me:g.coop.me,host:g.coop.host,online:l.client.online,closed:l.client.closed,started:l.started,configuring:l.configuring,remaining:g.pvp.remaining(),kills:g.kills,visibility:document.visibilityState,runtime:window.__pvpRuntime?.(),currentController:window.__pvpTest.controller()===g.coop};})))};console.error(JSON.stringify(diagnostics,null,2));report.diagnostics=diagnostics;
 }
 assert.equal(room.pvp.view().teams[0].kills,10);
 const extraCount=page=>page.evaluate(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra&&!e.killed&&!e.dead).length);
 setTime(time+2999);assert.equal(await extraCount(pages[2]),0);
 setTime(time+1);
 await pages[2].waitForFunction(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra).length===10);
 await pages[3].waitForFunction(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra).length===10);
 for(const page of [pages[2],pages[3]]){
  const stats=await page.evaluate(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra).map(e=>[e.def.id,e.maxHp,e.damage,e.def.speed,e.def.def,e.def.mdef]));
  assert.equal(stats.length,10);for(const stat of stats){assert.equal(stat[0],'orc_warrior');assert.ok(Math.abs(stat[1]-110)<1e-8);assert.equal(stat[2],21);assert.deepEqual(stat.slice(3),[80,4,3]);}
 }
 assert.equal(await extraCount(pages[0]),0);report.checks.push('ten orcs after three seconds; host and replica retain current HP/attack strength and original speed/defenses');
 // Native spawn rows may already contain boss-summon power metadata.
 const summoned=await pages[2].evaluate(()=>{const g=window.__pvpTest.world(),enemy=g.spawnEnemy('orc_warrior',1,false);enemy.maxHp=enemy.hp=999.25;enemy.damage=77.125;enemy.summonPower=3;g.coop.sendMobs();return enemy.nid;});
 await pages[3].waitForFunction(nid=>{const enemy=window.__pvpTest.world().enemies.find(e=>e.nid===nid);return enemy?.maxHp===999.25&&enemy.damage===77.125;},summoned);
 report.checks.push('native boss-summon metadata and PvP combat stats remain separate on the team replica');
 // Kill one sent wolf and send it back with the next compounded bonus.
 await pages[2].evaluate(()=>{const g=window.__pvpTest.world();g.killEnemy(g.enemies.find(e=>e.pvpExtra&&!e.killed&&!e.dead));});
 for(let i=0;i<300&&room.pvp.view().teams[1].kills<1;i++)await new Promise(r=>setTimeout(r,30));
 setTime(time+3000);await pages[0].waitForFunction(()=>window.__pvpTest.world().enemies.some(e=>e.pvpExtra&&Math.abs(e.maxHp-121)<1e-8));
 report.checks.push('sent monsters return with compounded HP/attack and unchanged speed/defenses');
 // The replica must retain the original base, not the already-boosted stats,
 // when it becomes captain and compounds another returned monster.
 await pages[3].waitForFunction(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra&&!e.dead).every(e=>e.pvpBase?.hp===100));
 await pages[2].evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
 await pages[3].waitForFunction(()=>window.__pvpTest.world().coop.isHost);
 const handoffReward=await pages[3].evaluate(()=>{
  const g=window.__pvpTest.world(),enemy=g.enemies.find(e=>e.pvpExtra&&!e.killed&&!e.dead),before=enemy.gemMult;
  const natives=g.enemies.filter(e=>e.pvpExtra).map(e=>({nid:e.nid,hp:e.hp,state:e.state,paid:e.netPaid,killed:e.killed}));
  g.killEnemy(enemy);
  const i=g.script.waves.findIndex(w=>g.waveTime>=w.from&&g.waveTime<w.to),ref=g.waveRef[i<0?g.waveRef.length-1:i],native=g.script.ramp.gems*g.script.gemExp*ref.exp/enemy.def.exp;
  return {before,paid:enemy.gemMult,native,seconds:600-g.pvp.remaining(),nid:enemy.nid,natives,host:g.coop.isHost,started:g.coop.started,runtime:window.__pvpRuntime?.()};
 });
 report.handoffReward=handoffReward;
 assert.equal(handoffReward.before,1,'the native replica does not inherit reward metadata');
 const expectedGemGrowth=1.8+.2*Math.min(1,Math.max(0,(handoffReward.seconds-120)/330));
 assert.ok(Math.abs(handoffReward.paid/handoffReward.native-expectedGemGrowth*.5)<.001,JSON.stringify(handoffReward));
 report.checks.push('a real forwarded creature killed after captain handoff still pays half EXP with native wave calibration');
 for(let i=0;i<300&&room.pvp.view().teams[1].kills<2;i++)await new Promise(r=>setTimeout(r,30));assert.equal(room.pvp.view().teams[1].kills,2,JSON.stringify(handoffReward));
 setTime(time+3000);await pages[0].waitForFunction(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra).length===2);
 assert.equal(await pages[0].evaluate(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra).every(e=>Math.abs(e.maxHp-121)<1e-8&&Math.abs(e.damage-22.05)<1e-8&&e.pvpBase.hp===100)),true);
 report.checks.push('captain handoff preserves original bases; fractional current strength survives another return');

 const ordinary=await pages[3].evaluate(()=>{const g=window.__pvpTest.world();const count=()=>g.enemies.filter(e=>!e.pvpExtra&&!e.dead).length;const before=count();g.__pvpBaseSpawn(1);return {before,after:count()};});assert.ok(ordinary.after>ordinary.before);report.checks.push('incoming monsters do not suppress natural spawning');
 await pages[1].evaluate(()=>{const g=window.__pvpTest.world();g.hp=0;g.player.die();g.coop.updateDown(120);for(let i=0;i<1200;i++)g.tick(1/60);if(!g.player.dead||g.state==='over')throw Error('PVP death revived or ended the match');});report.checks.push('one fallen teammate stays dead without ending the whole match');
 for(const page of pages)await page.evaluate(()=>{const g=window.__pvpTest.world();g.hp=g.stats.maxHp;});
 await pages[0].waitForTimeout(350);room.pvp.publish();
 for(const page of [pages[0],pages[3]])await page.locator('#pvp-scoreboard').waitFor();
 await pages[0].screenshot({animations:"disabled",path:fileURLToPath(new URL('pvp-battle-desktop.png',results))});
 await pages[3].waitForTimeout(300);await pages[3].screenshot({animations:"disabled",path:fileURLToPath(new URL('pvp-battle-mobile.png',results))});
 await pages[3].setViewportSize({width:844,height:390});await pages[3].waitForTimeout(300);
 await pages[3].screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-battle-landscape.png',results))});
 await pages[3].setViewportSize({width:390,height:844});
 // Resume the same dead player with the build used at the real start, not its next-match draft.
 await pages[1].waitForTimeout(350);
 await pages[1].reload({waitUntil:'domcontentloaded'});await pages[1].waitForFunction(()=>window.__pvpTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});
 await pages[1].locator('#sp-play').click();await pages[1].locator('#charselect:not(.hidden)').waitFor();await pages[1].locator('#btn-town').click();
 await pages[1].waitForFunction(()=>{const g=window.__pvpTest.world();return g?.pvp&&g.coop.started&&g.player.dead;},null,{timeout:120000});
 assert.equal(await pages[1].evaluate(()=>window.__pvpTest.world().coop.me),2);report.checks.push('a dead player reloads into its original PVP slot without reviving');
 await pages[0].evaluate(()=>{const g=window.__pvpTest.world();g.hp=0;g.player.die();g.coop.updateDown(120);if(g.state==='over')throw Error('All-down ended PVP');});
 // The server clock is fixed here; wait for the real captain's HP packet,
 // rather than assuming the four browser renderers send it within 300 ms.
 for(let i=0;i<300&&!room.pvp.view().teams[0].players.every(p=>p.down);i++)await new Promise(r=>setTimeout(r,30));
 assert.equal(room.phase,'running');assert.ok(room.pvp.view().teams[0].players.every(p=>p.down));assert.equal(room.pvp.view().teams[0].survivors,0);report.checks.push('a wiped team waits only for the server final-report window');
 // Migration keeps B's forwarding base stats and idempotent receipts.
 await people[2].context.close();await pages[3].waitForFunction(()=>window.__pvpTest.world().coop.isHost);
 assert.equal(await extraCount(pages[3]),8);report.checks.push('team captain handoff preserves strengthened monsters');
 setTime(time+299);assert.equal(room.phase,'running');setTime(time+1);assert.equal(room.phase,'finished');assert.equal(room.pvp.view().result.reason,'elimination');
 for(const page of [pages[0],pages[1],pages[3]])await page.getByText('PVP 結算',{exact:true}).waitFor();
 assert.equal(room.pvp.view().result.winner,1);
 await pages[3].waitForTimeout(300);await pages[3].screenshot({animations:"disabled",path:fileURLToPath(new URL('pvp-result-mobile.png',results))});
 await pages[0].getByRole('button',{name:'返回南門',exact:true}).click();await pages[0].locator('#south-gate-town').waitFor();
 report.checks.push('2v2 elimination ends the match on every client before the 600-second limit; return to town');
 assert.equal(await pages[0].evaluate(()=>window.__pvpTest.snapshot()),originalCharacters);
 await pages[0].locator('#town-party').click();await pages[0].locator('[data-party-action="create-pvp"]').click();await pages[0].locator('[data-party-action="build"]').click();
 await pages[0].locator('#pvp-build-editor').waitFor();assert.equal(await pages[0].locator('[data-load="last"]').isDisabled(),false);
 await pages[0].locator('#pvp-stat-str').fill('45');await pages[0].locator('#pvp-stat-str').press('Tab');
 await pages[0].locator('[data-load="last"]').click();assert.equal(await pages[0].locator('#pvp-stat-str').inputValue(),'45');
 await pages[0].screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-build-last-battle.png',results))});
 await pages[0].locator('[data-apply]').click();report.checks.push('last-battle configuration loads through the UI; completed combat leaves original characters untouched');

 }
 if(duel){
 const room=[...app.rooms.values()][0],pages=people.map(p=>p.page),[a,b]=pages;
 const setTime=value=>{time=value;for(const member of room.members.values())member.lastSeenAt=time;room.pvp.tick();};
 assert.equal(room.teamSize,1);assert.equal(room.members.size,2);
 await a.locator('#npc-name').filter({hasText:/^1 vs 1 公平配點戰$/}).waitFor();assert.equal(await a.locator('.party-members li').count(),2);assert.equal(await a.locator('#town-party').textContent(),'PVP 2/2');
 await b.setViewportSize({width:390,height:844});await b.waitForTimeout(300);await b.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-1v1-room-mobile.png',results))});
 await a.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-1v1-room-desktop.png',results))});
 assert.equal(await b.locator('[data-party-action="build"]').evaluate(button=>button.scrollWidth<=button.clientWidth),true);
 for(const page of pages)await page.locator('[data-party-action="ready"]').click();await b.evaluate(()=>window.__holdPvpOpening=true);await a.locator('[data-party-action="start"]:not(:disabled)').click();
 await a.waitForFunction(()=>window.__pvpTest.world()?.pvp&&window.__pvpTest.world().coop.me,null,{timeout:120000});await b.waitForFunction(()=>typeof window.__releasePvpOpening==='function');
 await a.locator('[data-pvp-configure]').click();await a.locator('#pvp-build-editor').waitFor();assert.equal(room.pvp.view().startAt,null);
 await a.locator('#pvp-stat-str').fill('45');await a.locator('#pvp-stat-str').press('Tab');await a.locator('[data-apply]').click();
 await a.waitForFunction(()=>window.__pvpTest.world()?.stats.str===45&&!window.__pvpTest.launch().configuring,null,{timeout:120000});
 await b.evaluate(()=>window.__releasePvpOpening());await b.waitForFunction(()=>window.__pvpTest.world()?.pvp&&window.__pvpTest.world().coop.me,null,{timeout:120000});
 for(let i=0;i<100&&room.pvp.view().startAt===null;i++)await new Promise(r=>setTimeout(r,30));assert.notEqual(room.pvp.view().startAt,null);setTime(room.pvp.view().startAt);room.pvp.publish();
 for(const page of pages)await page.waitForFunction(()=>window.__pvpTest.world().coop.started);
 assert.deepEqual(await Promise.all(pages.map(page=>page.evaluate(()=>{const g=window.__pvpTest.world();return {me:g.coop.me,host:g.coop.host,mates:g.coop.mates.size};}))),[{me:1,host:1,mates:0},{me:2,host:2,mates:0}]);
 for(const page of pages)await page.evaluate(()=>{const g=window.__pvpTest.world();g.god=true;g.autoPick=true;g.autoChest=true;g.weapons=[];g.spawn=()=>{};for(const e of g.enemies)g.vanishEnemy(e);});
 report.checks.push('two ready players start 1v1; both own isolated arenas, with no teammate avatars; opening changes apply to this match');
 await a.evaluate(()=>{const g=window.__pvpTest.world();for(let i=0;i<10;i++){const e=g.spawnEnemy('orc_warrior',1,false);e.maxHp=e.hp=100;e.damage=20;e.def={...e.def,speed:80,def:4,mdef:3};e.speedMult=1;g.killEnemy(e);}});
 for(let i=0;i<300&&room.pvp.view().teams[0].kills<10;i++)await new Promise(r=>setTimeout(r,30));assert.equal(room.pvp.view().teams[0].kills,10);
 setTime(time+2999);assert.equal(await b.evaluate(()=>window.__pvpTest.world().enemies.some(e=>e.pvpExtra)),false);setTime(time+1);
 await b.waitForFunction(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra).length===10);
 const stats=await b.evaluate(()=>window.__pvpTest.world().enemies.filter(e=>e.pvpExtra).map(e=>[e.def.id,e.maxHp,e.damage,e.def.speed]));for(const values of stats){assert.equal(values[0],'orc_warrior');assert.ok(Math.abs(values[1]-110)<1e-8);assert.deepEqual(values.slice(2),[21,80]);}
 assert.equal(await a.evaluate(()=>window.__pvpTest.world().enemies.some(e=>e.pvpExtra)),false);
 await b.evaluate(()=>{const g=window.__pvpTest.world();g.hp=1;g.player.die();g.hp=0;g.coop.sendMe();});
 for(let i=0;i<100&&!room.pvp.view().teams[1].players[0].down;i++)await new Promise(r=>setTimeout(r,30));assert.equal(room.pvp.view().teams[1].players[0].down,true);room.pvp.publish();
 await a.waitForFunction(()=>document.querySelector('#pvp-scoreboard .pvp-opponent small')?.textContent==='已陣亡');
 assert.equal(await a.locator('#pvp-scoreboard .pvp-opponent').count(),1);await a.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-1v1-battle-desktop.png',results))});
 await b.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-1v1-battle-mobile.png',results))});
 report.checks.push('ten monsters arrive after three seconds with a fixed HP/attack bonus; a single opponent HP and death status synchronize across arenas');
 await b.reload({waitUntil:'domcontentloaded'});await b.waitForFunction(()=>window.__pvpTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});await b.locator('#sp-play').click();await b.locator('#charselect:not(.hidden)').waitFor();await b.locator('#btn-town').click();
 await b.waitForFunction(()=>window.__pvpTest.world()?.pvp&&window.__pvpTest.world().coop.started&&window.__pvpTest.world().player.dead,null,{timeout:120000});assert.equal(await b.evaluate(()=>window.__pvpTest.world().coop.host),2);
 report.checks.push('a lone captain reconnects into its own 1v1 arena and remains dead');
 setTime(time+300);assert.equal(room.phase,'finished');assert.equal(room.pvp.view().result.reason,'elimination');
 for(const page of pages)await page.getByText('PVP 結算',{exact:true}).waitFor();assert.equal(room.pvp.view().result.winner,0);assert.deepEqual(room.pvp.view().result.teams,[{survivors:1,kills:10},{survivors:0,kills:0}]);
 await a.screenshot({animations:'disabled',path:fileURLToPath(new URL('pvp-1v1-result.png',results))});await a.getByRole('button',{name:'返回南門',exact:true}).click();await a.locator('#south-gate-town').waitFor();
 assert.equal(await a.evaluate(()=>window.__pvpTest.builds().memory('swordsman').last.build.stats.str),45);report.checks.push('1v1 ends on elimination and returns to town while keeping the shared last-battle build');
 }
 assert.deepEqual(report.errors,[]);console.log(JSON.stringify({checks:report.checks,errors:report.errors},null,2));
}catch(error){report.failure=error.stack;console.error(error.stack);throw error;}finally{
 const trace=message=>{if(process.env.PVP_CLEANUP_TRACE)console.log('PVP cleanup:',message);};
 await writeFile(new URL(buildOnly?'report-build.json':duel?'report-1v1.json':'report.json',results),JSON.stringify(report,null,2));trace('report saved');
 const bounded=async task=>{let timer;try{await Promise.race([task,new Promise(resolve=>{timer=setTimeout(resolve,10000);})]);}finally{clearTimeout(timer);}};
 await bounded(browser?.close());trace('browser closed');server.kill('SIGTERM');trace('static server stopped');await app.close();trace('battle server closed');
}
