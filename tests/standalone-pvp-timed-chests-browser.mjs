import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createPartyServer} from '../server/party-server.mjs';
const solo=process.argv.includes('--duel'),size=solo?1:2,format=`${size}v${size}`,root=new URL('../',import.meta.url),results=new URL(`../test-results/pvp-timed-${format}/`,import.meta.url);await mkdir(results,{recursive:true});
let time=Date.now();const app=createPartyServer({now:()=>time,rateNow:Date.now}),base=await app.listen();
const server=spawn('python3',['serve_local.py','--no-browser','--port','0','--party-server',base],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{let text='';server.stdout.on('data',d=>{text+=d;const m=text.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m)resolve(m[0]);});server.once('error',reject);});
const main=await readFile(new URL('../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js',import.meta.url),'utf8');
const hook=`Be.fpsCap=true;Be.fpsLimit=15;window.__timedTest={world:()=>W,snapshot:()=>JSON.stringify({characters:Tn(),pets:Ln(),perks:wa()}),make(index){const job=['swordsman','mage','archer','acolyte'][index],c={...OI(job),id:crypto.randomUUID(),name:'寶箱測試'+index,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:60,jobLevel:50};io(c);rC(st(c.id));window.dispatchEvent(new Event('ro-local-save-imported'));}};`;
const town=`export async function createTownNetwork(o){queueMicrotask(()=>{o.onStatus('online');o.onCount(1);});return {online:true,sendMotion:async()=>true,sendLook:async()=>true,peer:()=>undefined,sendWhisper:async()=>({ok:false}),sendChat:async()=>({ok:true}),sendEmote:async()=>true,resync(){},async close(){}};}`;
const people=[],assets=new Map(),report={format,checks:[],errors:[]};let browser;
const wait=async fn=>{const end=Date.now()+15000;while(!fn()){if(Date.now()>end)throw Error('timed chest state did not converge');await new Promise(r=>setTimeout(r,20));}};
const boxes=p=>p.page.evaluate(()=>window.__timedTest.world().pickups.filter(p=>p.kind==='chest'&&p.value===1&&!p.dead).length);
async function picture(page,name,size){if(size)await page.setViewportSize(size);await page.waitForTimeout(200);await page.screenshot({path:fileURLToPath(new URL(name+'.png',results)),animations:'disabled'});}
try{
 const chrome=process.env.CHROME_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
 for(let index=0;index<size*2;index++){
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>{report.errors.push(e.stack);console.error(e.stack);});page.on('console',m=>{if(m.type()==='error'&&/TypeError|ReferenceError|RangeError/.test(m.text())){report.errors.push(m.text());console.error(m.text());}});
  await page.route('**/build/main-B5fPZH1M.js',r=>r.fulfill({contentType:'text/javascript',body:main+hook}));await page.route('**/standalone-town-network.js',r=>r.fulfill({contentType:'text/javascript',body:town}));
  await page.route('**/assets/**',async route=>{const path=decodeURIComponent(new URL(route.request().url()).pathname.split('/assets/')[1]??'');if(!path||path.split('/').includes('..'))return route.abort();try{if(!assets.has(path))assets.set(path,await readFile(new URL('../ro-survivors-frontend-2026-12-02/assets/'+path,import.meta.url)));await route.fulfill({body:assets.get(path),contentType:({png:'image/png',json:'application/json',mp3:'audio/mpeg',woff2:'font/woff2'})[path.split('.').at(-1)]??'application/octet-stream'});}catch{await route.continue();}});
  await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__timedTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});await page.locator('#sp-play').click();await page.locator('#charselect:not(.hidden)').waitFor();await page.evaluate(i=>window.__timedTest.make(i),index);await page.locator('#btn-town').click();await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:30000});await page.locator('#loading').waitFor({state:'hidden',timeout:120000});await page.locator('#town-party').click();
  assert.equal(await page.locator('[data-party-action="create-duel"]').count(),0);
  if(index===0)await page.locator(`[data-party-action="${solo?'create-pvp-1v1':'create-pvp'}"]`).click();else{await page.locator('.party-more summary').click();await page.locator('#party-room-code').fill([...app.rooms.keys()][0]);await page.locator('[data-party-action="join"]').click();}
  await page.locator('.party-members').waitFor();people.push({page,context,save:await page.evaluate(()=>window.__timedTest.snapshot())});console.log('Timed chest player',index+1,'joined');
 }
 const room=[...app.rooms.values()][0],first=people[0].page,setTime=t=>{time=t;for(const m of room.members.values())m.lastSeenAt=time;room.pvp.tick();};
 assert.equal(room.trip.stage,'orc_village');
 for(const [label,view]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]]){await picture(first,'room-'+label,view);const text=await first.locator('.party-trip-text').innerText();assert.match(text,/血量 10%、攻擊 5%/);assert.match(text,/每十秒每隊/);assert.match(text,/金幣/);}
 await first.setViewportSize({width:1280,height:900});for(const p of people)await p.page.locator('[data-party-action="ready"]').click();await first.locator('[data-party-action="start"]:not(:disabled)').click();
 for(const p of people)await p.page.waitForFunction(()=>window.__timedTest.world()?.pvp&&window.__timedTest.world().coop.me,null,{timeout:120000});await wait(()=>room.pvp.view().startAt!==null);setTime(room.pvp.view().startAt);room.pvp.publish();
 for(const p of people){await p.page.waitForFunction(()=>window.__timedTest.world().coop.started);await p.page.evaluate(()=>{const g=window.__timedTest.world();g.god=true;g.autoPick=true;g.autoChest=false;g.weapons=[];g.spawn=()=>{};g.zeny=0;g.stats.freeChest=0;g.difficulty.pick=10;for(const e of g.enemies)g.vanishEnemy(e);});}
 assert.match(await first.locator('#pvp-scoreboard > b').innerText(),/獸人村/);
 const opening=await first.evaluate(()=>{const g=window.__timedTest.world(),e=g.spawnEnemy('orc_warrior',1,false),stats={hp:e.maxHp,attack:e.damage,speed:e.def.speed,gem:e.gemMult,heroSpeed:g.classDef.speed};g.vanishEnemy(e);return stats;});
 report.opening=opening;
 setTime(room.pvp.view().startAt+9999);await first.waitForTimeout(200);for(const p of people)assert.equal(await boxes(p),0);
 setTime(room.pvp.view().startAt+10000);for(const p of people)await p.page.waitForFunction(()=>window.__timedTest.world().pickups.filter(p=>p.kind==='chest'&&p.value===1&&!p.dead).length===1);
 report.checks.push('no box before ten seconds; each team receives exactly one native timed chest and teammates share its pickup');
 room.members.get(room.hosts[0]).ws.send(JSON.stringify({t:'pvpChest',d:{id:1}}));await first.waitForTimeout(200);assert.equal(await boxes(people[0]),1);
 for(const [label,view]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]])await picture(first,'drop-'+label,view);await first.setViewportSize({width:1280,height:900});
 await first.evaluate(()=>{const g=window.__timedTest.world(),p=g.pickups.find(p=>p.kind==='chest'&&p.value===1);g.player.x=p.x;g.player.y=p.y+20;});await first.waitForTimeout(250);assert.equal(await first.evaluate(()=>window.__timedTest.world().chestsOpened),0);assert.equal(await first.evaluate(()=>window.__timedTest.world().state),'playing');
 const fee=await first.evaluate(()=>{const g=window.__timedTest.world(),fee=g.chestCost();g.zeny=1000;return fee;});assert.ok(fee>0);
 for(const p of people.slice(0,size))await p.page.locator('#picker:not(.hidden) #pk-cards .pk-card').first().waitFor();
 for(const [label,view]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]])await picture(first,'cards-'+label,view);await first.setViewportSize({width:1280,height:900});
 for(const p of people.slice(0,size)){await p.page.keyboard.press('1');await p.page.waitForFunction(()=>window.__timedTest.world().state==='playing');}
 await first.waitForFunction(value=>window.__timedTest.world().zeny===value,1000-fee);
 for(const p of people.slice(0,size))await p.page.waitForFunction(()=>window.__timedTest.world().chestsOpened===1);
 for(const p of people.slice(size))assert.equal(await p.page.evaluate(()=>window.__timedTest.world().chestsOpened),0);
 for(const p of people)assert.equal(await p.page.evaluate(()=>window.__timedTest.snapshot()),p.save);
 report.checks.push('zero gold cannot open the timed pickup; paying the original fee opens one real card per teammate, no opponent cards and no permanent save change');
 for(const p of people)await p.page.evaluate(()=>{const g=window.__timedTest.world();g.zeny=0;g.difficulty.pick=1;});setTime(room.pvp.view().startAt+20000);
 for(const p of people.slice(0,size))await p.page.waitForFunction(()=>window.__timedTest.world().pickups.filter(p=>p.kind==='chest'&&p.value===1&&!p.dead).length===1);
 for(const p of people.slice(size))await p.page.waitForFunction(()=>window.__timedTest.world().pickups.filter(p=>p.kind==='chest'&&p.value===1&&!p.dead).length===2);
 if(!solo){
  await first.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));});await people[1].page.waitForFunction(()=>window.__timedTest.world().coop.isHost);
  room.members.get(room.hosts[0]).ws.send(JSON.stringify({t:'pvpChest',d:{id:2}}));await people[1].page.waitForTimeout(200);assert.equal(await boxes(people[1]),1);assert.equal(await people[1].page.evaluate(()=>window.__timedTest.world().chestsOpened),1);
  setTime(room.pvp.view().startAt+30000);for(const p of people.slice(0,size))await p.page.waitForFunction(()=>window.__timedTest.world().pickups.filter(p=>p.kind==='chest'&&p.value===1&&!p.dead).length===2);
  report.checks.push('a replay after real captain handoff produces no duplicate; the next ten-second chest reaches both players through the new captain');
  // Consume every timed pickup before handing back. The allocation cursor must
  // survive even when no live pickup remains to provide its highest old ID.
  for(const p of people.slice(0,size))await p.page.evaluate(()=>{const g=window.__timedTest.world();g.updatePickups=()=>g.sweepPickups();});
  let highest=0;
  for(let opened=1;opened<3;opened++){
   for(const p of people.slice(0,size))await p.page.evaluate(()=>{window.__timedTest.world().autoChest=true;});
   highest=Math.max(highest,await people[1].page.evaluate(()=>{const g=window.__timedTest.world(),p=g.pickups.find(p=>p.kind==='chest'&&p.value===1&&!p.dead);g.zeny=10000;g.player.x=p.x;g.player.y=p.y+20;g.tryOpenChest(p);return p.nid;}));
   for(const p of people.slice(0,size))await p.page.waitForFunction(count=>window.__timedTest.world().chestsOpened===count&&window.__timedTest.world().state==='playing',opened+1);
  }
  for(const p of people.slice(0,size)){await p.page.waitForFunction(()=>!window.__timedTest.world().pickups.some(p=>p.kind==='chest'&&p.value===1));await p.page.evaluate(()=>window.__timedTest.world().zeny=0);}
  await first.waitForTimeout(250);await first.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
  await people[1].page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));});await first.waitForFunction(()=>window.__timedTest.world().coop.isHost);
  setTime(room.pvp.view().startAt+40000);for(const p of people.slice(0,size))await p.page.waitForFunction(()=>window.__timedTest.world().pickups.filter(p=>p.kind==='chest'&&p.value===1&&!p.dead).length===1);
  assert.ok(await first.evaluate(high=>window.__timedTest.world().pickups.find(p=>p.kind==='chest'&&p.value===1&&!p.dead).nid>high,highest));
  report.checks.push('a second handoff after all prior boxes are opened preserves the ID cursor, so a new delivery cannot reuse a consumed pickup ID');

 }
 // Exercise the new balance through the native spawn, movement and death
 // paths, after verifying the unchanged native fee/card/handoff behavior.
 for(const p of people)await p.page.evaluate(()=>{const g=window.__timedTest.world();g.weapons=[];for(const e of g.enemies)g.vanishEnemy(e);});
 const growth=[];
 for(const seconds of [120,180,300,390,480,599]){
  setTime(room.pvp.view().startAt+seconds*1000);room.pvp.publish();
  for(const p of people)await p.page.waitForFunction(t=>Math.abs(600-window.__timedTest.world().pvp.remaining()-t)<1&&Math.abs(window.__timedTest.world().waveTime-t)<1&&Math.abs(window.__timedTest.world().difficulty.speed-(1+Math.max(0,(t-180)/420)*.5))<.01,seconds);
  const actual=await first.evaluate(()=>{
   const g=window.__timedTest.world(),e=g.spawnEnemy('orc_warrior',1,false),stats={hp:e.maxHp,attack:e.damage,speed:e.def.speed,worldSpeed:g.difficulty.speed,heroSpeed:g.classDef.speed,seconds:600-g.pvp.remaining()};
   const base=Object.getPrototypeOf(g).spawnEnemy.call(g,'orc_warrior',1,false);stats.baseHp=base.maxHp;stats.baseAttack=base.damage;stats.baseGem=base.gemMult;g.vanishEnemy(base);
   // leadPoint uses the real movement formula, including the same world speed
   // factor as live pursuit. An already spawned creature must accelerate too.
   const walk=g.walk;g.walk=null;e.x=g.player.x-300;e.y=g.player.y;e.speedMult=1;
   const mover=g.__timedMover??=Object.getPrototypeOf(g).spawnEnemy.call(g,'orc_warrior',1,false);mover.hp=mover.maxHp=1e9;mover.x=e.x;mover.y=e.y;mover.speedMult=1;const point=g.leadPoint(mover,1);stats.lead=Math.hypot(point.x-mover.x,point.y-mover.y);g.walk=walk;g.vanishEnemy(e);
   const capture=forwarded=>{
    const enemy=g.spawnEnemy('orc_warrior',1,false);enemy.pvpExtra=forwarded;
    enemy.gemMult=999; // Simulate a replica/default or stale host multiplier.
    g.stats.extraGemChance=0;g.stats.ext.orcArcherChance=0;
    const values=[],drop=g.dropGem;g.dropGem=(x,y,value)=>values.push(value);
    try{g.killEnemy(enemy);}finally{g.dropGem=drop;}
    return {mult:enemy.gemMult,gems:values.reduce((a,b)=>a+b,0),expected:enemy.def.exp*enemy.gemMult/g.coop.partyScale().count};
   };
   stats.natural=capture(false);stats.forwarded=capture(true);return stats;
  });
  const age=actual.seconds,late=Math.max(0,(age-120)/480)**1.25;
  growth.push({...actual,seconds});report.growth=growth;
  assert.ok(Math.abs(actual.hp/actual.baseHp-(1+age/600+late*.5))<.02,JSON.stringify(actual));
  assert.ok(Math.abs(actual.attack/actual.baseAttack-(1+age/1200+late*.25))<.02,JSON.stringify(actual));
  assert.equal(actual.speed,opening.speed);assert.equal(actual.heroSpeed,opening.heroSpeed);
  assert.ok(Math.abs(actual.forwarded.mult/actual.natural.mult-.5)<.001,JSON.stringify(actual));
  for(const reward of [actual.natural,actual.forwarded])assert.ok(Math.abs(reward.gems-reward.expected)<=1,JSON.stringify(actual));
  if(seconds===120)assert.ok(Math.abs(actual.natural.mult/actual.baseGem-1.8)<.005);
  if(seconds>=480)assert.ok(Math.abs(actual.natural.mult/actual.baseGem-2)<.005);
 }
 assert.ok(Math.abs(growth.at(-1).lead/growth[0].lead-1.5)<.01,JSON.stringify(growth));
 const lateChests=await first.evaluate(()=>{
  const g=window.__timedTest.world(),count=()=>g.pickups.filter(p=>p.kind==='chest'&&!p.dead).length;
  g.zeny=0;g.autoChest=false;g.stats.freeChest=0;const fee=g.chestCost(),speed=g.difficulty.speed;g.difficulty.speed=1;const baseFee=g.chestCost();g.difficulty.speed=speed;
  const before=count();for(const forwarded of [false,true]){const e=g.spawnEnemy('orc_warrior',1,false,undefined,true);if(!e.elite)throw Error('native elite fixture failed');e.pvpExtra=forwarded;g.killEnemy(e);}
  return {added:count()-before,fee,baseFee};
 });
 assert.equal(lateChests.added,2);assert.equal(lateChests.fee,lateChests.baseFee);
 report.checks.push('both native and forwarded elites still drop their guaranteed chest late in the match; time acceleration does not change the native opening fee');
 for(const p of people)assert.equal(await p.page.evaluate(()=>window.__timedTest.snapshot()),p.save);
 report.growth=growth;report.checks.push('native PvP HP/attack preserve the opening then reach the new cap; actual movement accelerates after three minutes without speeding up the hero or compounding transfers; kill-time EXP caps at 2x and forwarded kills receive half even with stale gem metadata');
 assert.deepEqual(report.errors,[]);report.ok=true;
}catch(e){report.failure=e.stack;console.error(e.stack);report.state=[...app.rooms.values()].map(r=>r.pvp?.view());for(const [i,p]of people.entries())await p.page.screenshot({path:fileURLToPath(new URL('failure-'+i+'.png',results))}).catch(()=>{});process.exitCode=1;}
finally{await writeFile(new URL('report.json',results),JSON.stringify(report,null,2));await browser?.close();server.kill('SIGTERM');await app.close();}
console.log(JSON.stringify(report,null,2));
