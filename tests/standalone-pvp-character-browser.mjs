import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {createPartyServer} from '../server/party-server.mjs';
const root=new URL('../',import.meta.url),results=new URL('../test-results/pvp-character/',import.meta.url);await mkdir(results,{recursive:true});
let time=Date.now();const app=createPartyServer({now:()=>time,rateNow:Date.now}),base=await app.listen();
const server=spawn('python3',['serve_local.py','--no-browser','--port','0','--party-server',base],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{let output='';server.stdout.on('data',d=>{output+=d;const m=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m)resolve(m[0]);});server.once('error',reject);});
const main=await readFile(new URL('../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js',import.meta.url),'utf8');
const hook=`
Be.fpsCap=true;Be.fpsLimit=15;
window.__characterPvp={world:()=>W,spawn:()=>{const g=W,start=g.map.start.map(n=>(n+.5)*(dt/2)),expected=g.walk?g.walk.nearestWalkable(...start):start;return {actual:[g.player.x,g.player.y],expected,cell:dt/2,reachable:!g.walk||g.walk.reachable(g.player.x,g.player.y)};},launch:()=>standalonePartyLaunch,character:()=>st(window.__characterId),snapshot:()=>JSON.stringify({characters:Tn(),pets:Ln(),perks:wa()}),
 stats(character){const s=K5(character);return Object.fromEntries(['str','agi','vit','int','dex','luk','atk','matk','def'].map(k=>[k,s[k]]));},
 make(index){const c={...OI('swordsman'),id:crypto.randomUUID(),name:'裝備戰測試'+index,slot:0,job:'swordsman',look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:60,jobLevel:50};io(c);window.__characterId=c.id;const current=st(c.id);rC(current);current.stats.str=30+index;current.stats.vit=20;const weapon=current.inventory.find(i=>Ae[i.itemId]?.slot==='weapon');if(!weapon)throw Error('No fixture weapon');weapon.refine=4;weapon.cards=[Number(Object.keys(Zt)[0])];const talent=Object.values(It).find(t=>t.job==='swordsman'&&t.row===0&&!t.req&&t.start)??Object.values(It).find(t=>t.job==='swordsman'&&t.row===0&&!t.req);current.talents[talent.id]=Math.min(3,talent.maxRank);const pets=Bc();pets.pets.poring={intimacy:1000,at:Date.now(),acc:true};ww(pets);current.pet='poring';const account=wa();account.perks={reroll:3,reroll_card:2,banish:1,focus:1,revive:1};ad(account);io(current);window.dispatchEvent(new Event('ro-local-save-imported'));},
 change(){const c=st(window.__characterId);c.stats.str=1;c.stats.vit=1;c.equipped={};c.talents={};delete c.pet;io(c);const pets=Bc();pets.pets.poring.intimacy=0;pets.pets.poring.acc=false;ww(pets);const account=wa();account.perks={};ad(account);},
};`;
const fixture=`export async function createTownNetwork(o){queueMicrotask(()=>{o.onStatus('online');o.onCount(1);});return {online:true,sendMotion:async()=>true,sendLook:async()=>true,peer:()=>undefined,sendWhisper:async()=>({ok:false,reason:'missing'}),sendChat:async()=>({ok:true}),sendEmote:async()=>true,resync(){},async close(){}};}`;
const duel=process.argv.includes('--duel'),quick=process.argv.includes('--quick'),premade=process.argv.includes('--premade'),uiOnly=process.argv.includes('--ui-only'),queueUiOnly=process.argv.includes('--queue-ui-only'),count=queueUiOnly?2:uiOnly?1:duel?2:4,report={format:duel?'1v1':'2v2',quick,premade,uiOnly,errors:[],checks:[]},people=[],assets=new Map();let browser;
const setTime=value=>{time=value;for(const room of app.rooms.values())for(const member of room.members.values())member.lastSeenAt=time;for(const room of app.rooms.values())room.pvp?.tick();};
async function openQuick(page){if(await page.locator('[data-party-action="quick-pvp"]').isVisible())await page.locator('[data-party-action="quick-pvp"]').click();else await page.locator('#town-quick-pvp').click();}
try{
 const chrome=process.env.CHROME_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
 browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
 for(let index=0;index<count;index++){
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>{report.errors.push(e.stack);console.error(e.stack);});
  await page.route('**/build/main-B5fPZH1M.js',r=>r.fulfill({contentType:'text/javascript',body:main+hook}));await page.route('**/standalone-town-network.js',r=>r.fulfill({contentType:'text/javascript',body:fixture}));
  await page.route('**/assets/**',async route=>{const relative=decodeURIComponent(new URL(route.request().url()).pathname.split('/assets/')[1]??'');if(!relative||relative.split('/').includes('..'))return route.abort();const path=new URL('../ro-survivors-frontend-2026-12-02/assets/'+relative,import.meta.url);try{if(!assets.has(path.href))assets.set(path.href,await readFile(path));await route.fulfill({body:assets.get(path.href),contentType:({png:'image/png',json:'application/json',mp3:'audio/mpeg',woff2:'font/woff2'})[relative.split('.').at(-1)]??'application/octet-stream'});}catch{await route.continue();}});
  await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__characterPvp&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});await page.locator('#sp-play').click();await page.locator('#charselect:not(.hidden)').waitFor();await page.evaluate(index=>window.__characterPvp.make(index),index);
  const original=await page.evaluate(()=>window.__characterPvp.character());await page.locator('#btn-town').click();await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:30000});await page.locator('#loading').waitFor({state:'hidden',timeout:120000});await page.locator('#town-party').click();
  assert.equal(await page.locator('[name="party-pvp-rules"][value="fair"]').count(),0);
  assert.equal(await page.locator('#town-pvp-build').count(),0);
  assert.equal(await page.evaluate(()=>['btn-pvp-build','cp-pvp-build','lobby-pvp-build','pause-pvp-build'].every(id=>getComputedStyle(document.getElementById(id)).display==='none')),true);
  if(uiOnly){people.push({page,context,original});break;}
  if(!quick){
   if(index===0){await page.setViewportSize({width:390,height:844});await page.screenshot({path:fileURLToPath(new URL('selector-'+report.format+'.png',results)),animations:'disabled'});await page.setViewportSize({width:1280,height:900});await page.locator(`[data-party-action="${duel?'create-pvp-1v1':'create-pvp'}"]`).click();}
   else{const code=[...app.rooms.keys()][0];await page.locator('.party-more summary').click();await page.locator('#party-room-code').fill(code);await page.locator('[data-party-action="join"]').click();}
   await page.locator('.party-members').waitFor();
   if(index===0){
    for(const [label,viewport]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]]){
     await page.setViewportSize(viewport);await page.waitForTimeout(200);assert.match(await page.locator('.party-trip-text').innerText(),/獸人村/);await page.screenshot({path:fileURLToPath(new URL('orc-room-'+report.format+'-'+label+'.png',results)),animations:'disabled'});
    }
    await page.setViewportSize({width:1280,height:900});
   }
  }else if(premade&&index<2){
   if(index===0)await page.locator('[data-party-action="create"]').click();
   else{const code=[...app.rooms.keys()][0];await page.locator('.party-more summary').click();await page.locator('#party-room-code').fill(code);await page.locator('[data-party-action="join"]').click();}
   await page.locator('.party-members').waitFor();
   if(index===1){
    const owner=people[0].page,room=[...app.rooms.values()][0],code=room.code;
    await openQuick(owner);assert.equal(await owner.locator('[data-quick-format="1"]').isDisabled(),true);await owner.locator('[data-quick-format="2"]').click();
    await owner.getByText('2 vs 2 角色裝備戰・配對中',{exact:true}).waitFor();await owner.screenshot({path:fileURLToPath(new URL('queue-premade-desktop.png',results)),animations:'disabled'});await owner.setViewportSize({width:390,height:844});await owner.waitForTimeout(250);await owner.screenshot({path:fileURLToPath(new URL('queue-premade-mobile.png',results)),animations:'disabled'});await owner.setViewportSize({width:1280,height:900});await owner.locator('[data-party-action="quick-cancel"]').click();
    for(let i=0;i<100&&room.quickQueue;i++)await new Promise(r=>setTimeout(r,20));assert.equal(room.quickQueue,undefined);assert.equal(room.members.size,2);assert.equal(room.code,code);report.checks.push('cancelling a premade search preserves the original two-person party');
    if(!queueUiOnly){await openQuick(owner);await owner.locator('[data-quick-format="2"]').click();}
   }
  }else{
   await openQuick(page);await page.setViewportSize({width:390,height:844});await page.screenshot({path:fileURLToPath(new URL('quick-selector-'+report.format+'-'+index+'.png',results)),animations:'disabled'});await page.setViewportSize({width:1280,height:900});await page.locator(`[data-quick-format="${duel?1:2}"]`).click();
   if(index<count-1)await page.locator('.party-members').waitFor();
  }
  assert.equal(await page.locator('[data-party-action="build"]').count(),0,'character rooms do not show the fair build editor');people.push({page,context,original});console.log('Character player',index+1,'joined');
 }
 if(queueUiOnly){
  assert.deepEqual(report.errors,[]);report.ok=true;
 }else if(uiOnly){
  const page=people[0].page;await page.locator('[data-party-action="close"]').click();
  for(const [label,size] of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['narrow',{width:320,height:740}],['tablet',{width:768,height:900}],['compact',{width:601,height:740}],['landscape',{width:844,height:390}]]){
   await page.setViewportSize(size);await page.evaluate(()=>new Promise(requestAnimationFrame));
   const pair=await page.locator('.town-quick-actions').boundingBox();assert.ok(pair.x>=0&&pair.x+pair.width<=size.width&&pair.y>=0);
   assert.equal(await page.locator('.town-quick-actions #town-quick').isVisible(),true);assert.equal(await page.locator('.town-quick-actions #town-quick-pvp').isVisible(),true);
   const apart=(a,b)=>a.x+a.width<=b.x+1||b.x+b.width<=a.x+1||a.y+a.height<=b.y+1||b.y+b.height<=a.y+1;
   for(const selector of ['.town-heading','.town-minimap','#town-character','#town-party','#town-exit']){const box=await page.locator(selector).boundingBox();if(box)assert.ok(apart(pair,box),`${label}: quick shortcuts clear ${selector}`);}
   await page.screenshot({path:fileURLToPath(new URL('quick-entry-'+label+'.png',results)),animations:'disabled'});
   await page.locator('#town-quick-pvp').click();for(const value of [1,2])assert.equal(await page.locator(`[data-quick-format="${value}"]`).isEnabled(),true);
   await page.screenshot({path:fileURLToPath(new URL('quick-ui-'+label+'.png',results)),animations:'disabled'});await page.locator('[data-quick-format="cancel"]').click();
  }
  report.checks.push('both quick shortcuts share the upper entry group without covering the heading, minimap or actions at six viewport sizes');
  await page.locator('#town-quick-pvp').click();
  await page.setViewportSize({width:390,height:844});let requested,release;const seen=new Promise(r=>requested=r),gate=new Promise(r=>release=r);
  await page.route(base+'/pvp/quick',async route=>{requested();await gate;await route.continue().catch(()=>{});});
  await page.locator('[data-quick-format="1"]').click();await seen;assert.equal(await page.locator('[data-party-action="quick-cancel"]').isEnabled(),true);await page.locator('[data-party-action="quick-cancel"]').click();release();
  await page.locator('#npc-dialog').waitFor({state:'hidden'});await page.waitForFunction(()=>!document.querySelector('#town-quick-pvp').disabled);await page.unroute(base+'/pvp/quick');assert.equal(app.rooms.size,0);
  report.checks.push('cancelling a pending matchmaking request aborts it without creating a late room');
  await openQuick(page);await page.locator('[data-quick-format="1"]').click();await page.locator('.party-members').waitFor();assert.equal(app.rooms.size,1);await page.screenshot({path:fileURLToPath(new URL('queue-solo-mobile.png',results)),animations:'disabled'});await page.setViewportSize({width:1280,height:900});await page.screenshot({path:fileURLToPath(new URL('queue-solo-desktop.png',results)),animations:'disabled'});await page.locator('[data-party-action="quick-cancel"]').click();
  for(let i=0;i<100&&app.rooms.size;i++)await new Promise(r=>setTimeout(r,20));assert.equal(app.rooms.size,0);assert.equal(await page.evaluate(()=>sessionStorage.getItem('ro-party-session')),null);
  report.checks.push('fair configuration is hidden on all surfaces; desktop, portrait and landscape show both quick formats; cancelling a solo search removes the waiting room');assert.deepEqual(report.errors,[]);report.ok=true;
 }else{
 if(quick)for(let i=0;i<300&&![...app.rooms.values()].some(r=>r.quick);i++)await new Promise(r=>setTimeout(r,20));
 const room=[...app.rooms.values()].find(r=>!quick||r.quick);assert.ok(room);assert.equal(room.pvpRules,'character');assert.equal(room.trip.stage,'orc_village');assert.equal(room.teamSize,duel?1:2);if(premade){const team=name=>[...room.members.values()].find(m=>m.profile.name===name).team;assert.equal(team(people[0].original.name),team(people[1].original.name));assert.notEqual(team(people[0].original.name),team(people[2].original.name));report.checks.push('the premade duo stays together against two solo opponents');}report.checks.push('character rules are explicit in both the create menu and the shared room');
 const before=await Promise.all(people.map(p=>p.page.evaluate(()=>window.__characterPvp.snapshot())));
 if(!quick){for(const {page} of people)await page.locator('[data-party-action="ready"]').click();await people[0].page.locator('[data-party-action="start"]').click();}
 else report.checks.push('quick battle fills the match and starts automatically without manual readiness or a start button');
 for(const {page} of people)await page.waitForFunction(()=>window.__characterPvp.world()?.pvp&&window.__characterPvp.launch()?.fighter,null,{timeout:120000});
 for(let i=0;i<200&&room.pvp.view().startAt===null;i++)await new Promise(r=>setTimeout(r,30));assert.notEqual(room.pvp.view().startAt,null);setTime(room.pvp.view().startAt);room.pvp.publish();
 for(const [index,{page,original}] of people.entries()){
  await page.waitForFunction(()=>window.__characterPvp.world().coop.started);
  const spawn=await page.evaluate(()=>window.__characterPvp.spawn());assert.ok(spawn.reachable);assert.ok(Math.hypot(spawn.actual[0]-spawn.expected[0],spawn.actual[1]-spawn.expected[1])<spawn.cell*2,JSON.stringify(spawn));
  const state=await page.evaluate(()=>{const t=window.__characterPvp,g=t.world(),f=t.launch().fighter;g.god=true;g.autoPick=true;g.autoChest=true;return {fighter:f,pet:g.loadout.pet,petLook:g.loadout.petLook,perks:g.perksLeft,actual:Object.fromEntries(['str','agi','vit','int','dex','luk','atk','matk','def'].map(k=>[k,g.stats[k]])),expected:t.stats(f)};});
  assert.equal(state.fighter.level,60);assert.deepEqual(state.fighter.equipped,original.equipped);assert.deepEqual(state.fighter.inventory,original.inventory);assert.deepEqual(state.fighter.talents,original.talents);assert.equal(state.pet,'poring');assert.equal(state.petLook,'poring_acc');assert.equal(state.perks.reroll,3);assert.equal(state.perks.revive,0);assert.deepEqual(state.actual,state.expected);assert.equal(await page.evaluate(()=>window.__characterPvp.snapshot()),before[index]);
 }
 report.checks.push('native equipment, refinement, cards, talents, pet intimacy/accessory and enabled account perks apply without mutating the save');console.log('Native character bonuses verified');
 const first=people[0].page;
 for(let i=0;i<200&&!room.pvp.view().teams.every(t=>t.players.every(p=>p.hp>0&&p.mhp>1));i++)await new Promise(r=>setTimeout(r,30));
 assert.ok(room.pvp.view().teams.every(t=>t.players.every(p=>p.hp>0&&p.mhp>1)));room.pvp.publish();
 await first.waitForFunction(()=>[...document.querySelectorAll('#pvp-scoreboard meter')].every(m=>m.value>0&&m.max>1));
 for(const [label,viewport]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]]){await first.setViewportSize(viewport);await first.waitForTimeout(200);await first.screenshot({path:fileURLToPath(new URL('orc-battle-'+report.format+'-'+label+'.png',results)),animations:'disabled'});}
 await first.setViewportSize({width:1280,height:900});await first.locator('[data-pvp-configure]').click();await first.getByText('角色裝備戰配置',{exact:true}).waitFor();await first.getByRole('button',{name:'返回對戰',exact:true}).click();
 const statsBefore=await first.evaluate(()=>JSON.stringify(window.__characterPvp.world().stats));await first.evaluate(()=>window.__characterPvp.change());const changed=await first.evaluate(()=>window.__characterPvp.snapshot());assert.equal(await first.evaluate(()=>JSON.stringify(window.__characterPvp.world().stats)),statsBefore);
 await first.reload({waitUntil:'domcontentloaded'});await first.waitForFunction(()=>window.__characterPvp&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});await first.locator('#sp-play').click();await first.locator('#charselect:not(.hidden)').waitFor();await first.evaluate(id=>window.__characterId=id,people[0].original.id);await first.locator('#btn-town').click();
 await first.waitForFunction(()=>window.__characterPvp.world()?.pvp&&window.__characterPvp.world().coop.started,null,{timeout:120000});
 const restored=await first.evaluate(()=>{const t=window.__characterPvp,g=t.world();g.god=true;g.autoPick=true;g.autoChest=true;return {fighter:t.launch().fighter,pet:g.loadout.pet,petLook:g.loadout.petLook,perks:g.perksLeft,actual:Object.fromEntries(['str','agi','vit','int','dex','luk','atk','matk','def'].map(k=>[k,g.stats[k]])),expected:t.stats(t.launch().fighter)};});
 assert.equal(restored.fighter.stats.str,30);assert.ok(Object.keys(restored.fighter.equipped).length);assert.equal(restored.pet,'poring');assert.equal(restored.petLook,'poring_acc');assert.equal(restored.perks.reroll,3);assert.deepEqual(restored.actual,restored.expected);assert.equal(await first.evaluate(()=>window.__characterPvp.snapshot()),changed);report.checks.push('reloading after changing the underlying character, pet account and perks restores the original match snapshot');console.log('Character snapshot restored');
 for(let i=0;i<150&&!room.pvp.view().teams.every(t=>t.players.every(p=>p.hp>0));i++)await new Promise(r=>setTimeout(r,30));assert.ok(room.pvp.view().teams.every(t=>t.players.every(p=>p.hp>0)));
 for(const {page} of people.slice(0,duel?1:2))await page.evaluate(()=>{const g=window.__characterPvp.world();g.god=false;g.hp=0;g.player.die();g.coop.sendMe();});
 for(let i=0;i<150&&!room.pvp.view().teams[0].players.every(p=>p.down);i++)await new Promise(r=>setTimeout(r,30));assert.ok(room.pvp.view().teams[0].players.every(p=>p.down));setTime(time+300);
 for(const {page} of people)await page.getByText('PVP 結算',{exact:true}).waitFor();assert.equal(room.pvp.view().result.reason,'elimination');assert.equal(room.pvp.view().result.winner,1);assert.ok(time-room.pvp.view().startAt<600000);await first.screenshot({path:fileURLToPath(new URL('result-'+report.format+'.png',results)),animations:'disabled'});report.checks.push('an eliminated team ends the match immediately in this format and the original character save stays intact');
 await first.getByRole('button',{name:'返回南門',exact:true}).click();await first.locator('#south-gate-town').waitFor();assert.equal(await first.evaluate(()=>window.__characterPvp.snapshot()),changed);assert.deepEqual(report.errors,[]);report.ok=true;
}
}catch(error){report.failure=error.stack;console.error(error.stack);for(const [i,p] of people.entries())await p.page.screenshot({path:fileURLToPath(new URL('failure-'+report.format+'-'+i+'.png',results))}).catch(()=>{});process.exitCode=1;}
finally{await writeFile(new URL(queueUiOnly?'report-queue-ui-only.json':uiOnly?'report-ui-only.json':'report-'+report.format+(quick?'-quick':'')+(premade?'-premade':'')+'.json',results),JSON.stringify(report,null,2));let timer;await Promise.race([browser?.close(),new Promise(r=>timer=setTimeout(r,10000))]);clearTimeout(timer);server.kill('SIGTERM');await app.close();}
console.log(JSON.stringify(report,null,2));process.exit(process.exitCode??0);
