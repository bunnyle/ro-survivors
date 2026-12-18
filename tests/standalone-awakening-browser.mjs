// A Ninja awakens at the end of Prontera Castle: the paladin's lines, a 2nd-job
// body (HP, power growth, one more skill slot) and Job Lv up to 100, whose talent
// points (one per Job Lv) reach 100.
//
//   node tests/standalone-awakening-browser.mjs
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const root=new URL("../",import.meta.url),results=new URL("../test-results/awakening/",import.meta.url);
await mkdir(results,{recursive:true});
const server=spawn("python3",["serve_local.py","--no-browser","--port","0"],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  let output="";const timer=setTimeout(()=>reject(Error("Local game did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once("error",reject);
});
const main=await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8");
const hook=`
window.__awakeTest={
 world:()=>W,character:id=>st(id),
 make(job,extra={}){const c={...OI(job),id:crypto.randomUUID(),name:'覺醒測試',slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:35,jobLevel:50,...extra};io(c);return c.id;},
 start:async(id,stage)=>{cl();await Zi(st(id),undefined,{...An,bank:1},stage);await W.world3d.whenReady();},
 body:()=>({maxHp:W.stats.maxHp,power:W.stats.powerRanged,slots:W.maxSkills,awakened:!!W.look?.awakened,jobMax:W.charExp?.jobMax}),
 jobCap:id=>Wi(st(id).job,st(id)),
 jobExpRule:(id,stage)=>{const x=new Iw(st(id),{jobCap:pt[stage].jobCap,jobRank:stageJobRank(stage)});return{cap:x.jobCap,decay:x.jobDecay};},talentPoints:id=>{const c=st(id);return Rk(c.job,c.jobLevel,c.job);},expFor:(id,level)=>xh(level,st(id)),
 settle(id,stage,jobExp){const c=st(id);Rw(c,{time:0,level:1,kills:0,mvps:[pt[stage].bosses.at(-1).id],stage,win:true,loot:[],cards:[],eggs:[],baseExp:0,jobExp,killsBy:{}});io(c);return{jobLevel:c.jobLevel,cleared:c.stagesCleared??[]};},
 picker:()=>!document.getElementById('picker').classList.contains('hidden'),
 lines:[],
 drive(on){clearInterval(window.__awakeDrive);if(!on)return;W.hurtPlayer=()=>{};W.autoPick=true;W.autoChest=true;window.__awakeDrive=setInterval(()=>{const s=W?.story;if(!s)return;const text=document.getElementById('story-text')?.textContent;if(text&&window.__awakeTest.lines.at(-1)!==text)window.__awakeTest.lines.push(text);if(window.__awakeTest.picker())window.dispatchEvent(new KeyboardEvent('keydown',{key:'1'}));else s.advance();},60);},
};`;
const report={errors:[]};let browser;
try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader","--disable-background-timer-throttling","--disable-renderer-backgrounding"]});
  const page=await (await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:"block"})).newPage();
  page.on("pageerror",error=>{report.errors.push(error.message);console.error(error.stack);});
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.__awakeTest&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await page.evaluate(()=>localStorage.setItem("ro-survivors.lang","zh"));

  const id=await page.evaluate(()=>window.__awakeTest.make("ninja",{stagesCleared:["prontera","sewer","sunken","byalan","payon","payon_cave"]}));
  assert.equal(await page.evaluate(id=>window.__awakeTest.jobCap(id),id),50,"a Ninja is capped at Job Lv 50 before the castle");

  // Before: the plain first-job body in an ordinary battle.
  await page.evaluate(id=>window.__awakeTest.start(id,"payon"),id);
  const before=await page.evaluate(()=>window.__awakeTest.body());
  report.before=before;
  assert.deepEqual([before.awakened,before.slots,before.jobMax],[false,4,50]);

  // The castle: play to the defence, then the ending.
  await page.evaluate(id=>window.__awakeTest.start(id,"prt_castle"),id);
  await page.evaluate(()=>window.__awakeTest.drive(true));
  await page.waitForFunction(()=>window.__awakeTest.world().story?.phase==="defend",null,{timeout:120000});
  await page.evaluate(()=>{window.__awakeTest.drive(false);window.__awakeTest.world().story.ending();window.__awakeTest.drive(true);});
  await page.waitForFunction(()=>window.__awakeTest.world().look?.awakened,null,{timeout:60000});
  const during=await page.evaluate(()=>window.__awakeTest.body());
  report.duringEnding=during;
  await page.screenshot({path:fileURLToPath(new URL("castle-awakening.png",results))});
  await page.locator("#gameover:not(.hidden)").waitFor({timeout:90000});
  await page.evaluate(()=>window.__awakeTest.drive(false));
  report.lines=await page.evaluate(()=>window.__awakeTest.lines.filter(line=>/覺醒|喚醒/.test(line)));
  assert.equal(report.lines.length,2,"the paladin's two awakening lines play");
  assert.equal(during.slots,5);
  assert.ok(during.power/before.power>1.2,`2nd-job power growth (${before.power} -> ${during.power})`);

  const after=await page.evaluate(id=>({cleared:window.__awakeTest.character(id).stagesCleared,cap:window.__awakeTest.jobCap(id)}),id);
  report.afterCastle=after;
  assert.ok(after.cleared.includes("prt_castle"));assert.equal(after.cap,100);

  // A later battle keeps the awakened body.
  await page.evaluate(id=>window.__awakeTest.start(id,"geffen"),id);
  const later=await page.evaluate(()=>window.__awakeTest.body());
  report.laterBattle=later;
  assert.deepEqual([later.awakened,later.slots,later.jobMax],[true,5,100]);
  // Both fresh battles start at run level 1, so their HP compares directly.
  assert.ok(Math.abs(later.maxHp/before.maxHp-2.5)<0.05,`HP x2.5 (${before.maxHp} -> ${later.maxHp})`);

  // Job Lv 51-100 cost what Job Lv 1-50 do, and every Job Lv is a talent point.
  const curve=await page.evaluate(id=>[1,25,49].map(l=>[window.__awakeTest.expFor(id,l),window.__awakeTest.expFor(id,l+50)]),id);
  for(const [a,b] of curve)assert.equal(b,a);
  const levelled=await page.evaluate(id=>window.__awakeTest.settle(id,"geffen",1e12),id);
  report.levelled=levelled;
  assert.equal(levelled.jobLevel,100,"Job Lv now reaches 100");
  assert.equal(await page.evaluate(id=>window.__awakeTest.talentPoints(id),id),100,"100 talent points at Job Lv 100");

  // Job EXP past a stage's cap: halved per level on 2nd-job stages, as for a 2nd job,
  // and cut tenfold per level back on first-job stages, also as for a 2nd job.
  const rules=await page.evaluate(id=>({geffen:window.__awakeTest.jobExpRule(id,"geffen"),payonCave:window.__awakeTest.jobExpRule(id,"payon_cave")}),id);
  report.jobExpRules=rules;
  assert.deepEqual(rules,{geffen:{cap:70,decay:0.5},payonCave:{cap:49,decay:0.1}});
  const plain=await page.evaluate(()=>window.__awakeTest.jobExpRule(window.__awakeTest.make("ninja"),"payon_cave"));
  assert.deepEqual(plain,{cap:49,decay:0.5},"a Ninja that has not awakened keeps the first-job rule");
  // A Gunslinger awakens the same way; a Taekwon is promoted instead.
  const gs=await page.evaluate(()=>{const id=window.__awakeTest.make("gunslinger",{stagesCleared:["prt_castle"]});return window.__awakeTest.jobCap(id);});
  const tk=await page.evaluate(()=>{const id=window.__awakeTest.make("taekwon",{stagesCleared:["prt_castle"]});return window.__awakeTest.jobCap(id);});
  assert.deepEqual([gs,tk],[100,50]);
  assert.deepEqual(report.errors,[]);report.ok=true;
}catch(error){
  report.ok=false;report.error=error.stack;console.error(error);
  for(const context of browser?.contexts()??[])for(const page of context.pages())await page.screenshot({path:fileURLToPath(new URL("failure.png",results))}).catch(()=>{});
  process.exitCode=1;
}finally{
  await browser?.close();server.kill("SIGKILL");
  await writeFile(new URL("report.json",results),JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report,null,2));process.exit(process.exitCode??0);
