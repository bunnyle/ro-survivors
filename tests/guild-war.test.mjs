import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createGuildWar,standings,newRound,creditCapture,allowedPoint} from "../server/guild-war.mjs";
import {warLoadout} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-loadout.js";
import {warNoticeText} from "../ro-survivors-frontend-2026-12-02/standalone-town-war-news.js";
import {warStanding} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-ranking.js";
import {freshBuild,warBuild,warStats,WAR_JOBS,WAR_CARDS,WAR_MONSTERS,WAR_WEAPONS,WAR_ACTIONS,WAR_TALENTS,warSkillPool,warSkillSelection,gearOptions,warSlots,skillFits,equipWeapon,validWarTalents,HOUR,METAL_HP,PVP_RATIO,WAR_PROTOCOL,CENTER,CELL} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";

const hero={name:"守衛",look:{job:"swordsman",gender:"m",equip:{weapon:1252}},cards:[4147],level:99};
const user=(id,guild=id)=>({seat:id,guild,name:guild,emblem:1});
const build=()=>({...freshBuild("swordsman"),skills:["bash","magnum","sword_dance","shield_bash"]});
const team=(id,captures,kills=0,reached=0)=>({id,name:id,emblem:1,captures,kills,reached});

test("each corner is walkable, connected to the metal and drawn only once per party",()=>{
  const reachable=new Set(),queue=[[CENTER.x+CELL/2,CENTER.y+CELL/2]];
  for(const [x,y] of queue){
    const key=x+","+y;
    if(!allowedPoint(x,y)||reachable.has(key))continue;
    reachable.add(key);
    queue.push([x+CELL,y],[x-CELL,y],[x,y+CELL],[x,y-CELL]);
  }
  let draws=0;
  const arena=createGuildWar({now:()=>1000,random:()=>((draws++%4)+.5)/4});
  const entries=["a","b","c"].map(id=>({user:user(id,"guild"),profile:hero,build:build()}));
  for(const [i,[left,top]] of [[true,true],[false,true],[true,false],[false,false]].entries()){
    const {joined}=arena.joinParty(entries,0);
    assert.equal(draws,i+1);
    assert.equal(new Set(joined.map(p=>p.spawn[1])).size,3);
    for(const {spawn:[,x,y]} of joined){
      assert.ok(reachable.has(x+","+y));
      assert.ok(left?x<56*CELL:x>84*CELL);
      assert.ok(top?y<21*CELL:y>75*CELL&&y<77*CELL);
      assert.ok(Math.hypot(x-joined[0].spawn[1],y-joined[0].spawn[2])<=CELL);
    }
  }
  const one=()=>arena.join(user("solo"),hero,build(),0);
  const first=one();
  arena.control(first.id,{t:"native",life:1,seq:1,x:first.spawn[1]+10,y:first.spawn[2]});
  arena.leave(first.id);
  assert.equal(arena.join(user("solo"),hero,build(),0,true).spawn[1],first.spawn[1]+10);
  assert.equal(draws,5);
  const second=one();
  assert.equal(draws,6);
  assert.ok(first.spawn[1]<56*CELL&&second.spawn[1]>84*CELL);
  assert.equal(second.id,first.id);
});

test("failed group admission neither moves current players nor locks anyone else's loadout",()=>{
  let draws=0;
  const arena=createGuildWar({now:()=>1000,random:()=>draws++/4});
  const a={user:user("a","one"),profile:hero,build:build()};
  const b={...a,user:user("b","one")};
  const c={...a,user:user("c","one")};
  const first=arena.join(a.user,hero,a.build,0);
  const attempt=other=>arena.joinParty([b,c,other],0);
  assert.equal(attempt({...a,user:user("x","two")}).error,"party_guild");
  assert.equal(attempt({...a,user:user("x",null)}).error,"party_guild");
  assert.equal(attempt(b).error,"party");
  assert.equal(attempt({...a,build:{}}).error,"build");
  assert.equal(attempt({...a,build:{...build(),cards:[4147]}}).error,"locked");
  assert.equal(draws,1);
  assert.deepEqual(arena.tick().entities,[first.spawn]);
  assert.equal(arena.join(b.user,hero,{...build(),cards:[4147]},0).id,2);
});

test("war loadout survives a fresh module and is isolated by membership and job",async()=>{
  const data=new Map(),storage=()=>({getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)});
  const loadout=warLoadout("one","swordsman",storage);
  const kit={...build(),cards:[4147,4146]};
  kit.gear.weapon=9;
  kit.talents={"swordsman.0.tempered":2};
  loadout.save(kit,0);
  const {warLoadout:afterReload}=await import("../ro-survivors-frontend-2026-12-02/standalone-guild-war-loadout.js?fresh");
  assert.deepEqual(afterReload("one","swordsman",storage).read(),{start:0,build:kit});
  assert.equal(afterReload("two","swordsman",storage).read(),null);
  assert.equal(afterReload("one","mage",storage).read(),null);
  const draft={...kit,skills:kit.skills.slice(0,2)};
  loadout.save(draft);
  assert.deepEqual(loadout.read(),{start:null,build:draft});
  assert.deepEqual(warBuild("swordsman",draft).skills,draft.skills);
  assert.equal(warSkillSelection("swordsman",draft).needsConfirmation,true);
  loadout.save(draft,123);
  assert.equal(loadout.read().start,123,"a confirmed partial kit is locked on reentry");
  const key=[...data.keys()][0];
  for(const bad of [{...kit,cards:[4147,4147]},{...kit,skills:["unknown"]},{...kit,level:20},{...kit,gear:{}}]){
    data.set(key,JSON.stringify({build:bad,start:0}));
    assert.equal(loadout.read(),null);
  }
  data.set(key,"{invalid");
  assert.equal(loadout.read(),null);
});

test("unavailable browser storage falls back to a copy in the current tab",()=>{
  const memory=()=>warLoadout("offline","swordsman",()=>{throw Error("storage blocked");});
  assert.equal(memory().read(),null);
  const kit=build();
  memory().save(kit,123);
  kit.skills.length=0;
  assert.deepEqual(memory().read(),{start:123,build:build()});
});

test("five guild war records keep independent builds without copying the hourly lock or changing the draft",async()=>{
  const data=new Map(),storage=()=>({getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)});
  const saved=warLoadout("one","hunter",storage,"m");
  const kit=freshBuild("hunter");
  kit.spec=0;
  kit.talents={"archer.0.owls_eye":5,"hunter.0.blitz":1};
  kit.skills=["double_strafe","arrow_shower","arrow_rain","fire_arrow","blitz_beat"];
  kit.cards=[4625,4291,4010];
  saved.save(kit,3600000);
  const before=saved.read();
  assert.ok(before?.start);
  for(let i=1;i<=5;i++){
    kit.talents["archer.0.owls_eye"]=i;
    saved.saveRecord(i,"  測試"+i+"  ",kit);
  }
  const {warLoadout:reload}=await import("../ro-survivors-frontend-2026-12-02/standalone-guild-war-loadout.js?records");
  const memory=reload("one","hunter",storage,"m");
  for(let i=1;i<=5;i++){
    const entry=memory.readRecord(i);
    assert.equal(entry.name,"測試"+i);
    assert.equal(entry.start,undefined);
    assert.deepEqual(entry.build,{...kit,talents:{...kit.talents,"archer.0.owls_eye":i}});
    entry.build.cards.length=0;
    assert.equal(memory.readRecord(i).build.cards.length,3);
  }
  assert.equal(reload("two","hunter",storage,"m").readRecord(1),null);
  assert.equal(reload("one","archer",storage,"m").readRecord(1),null);
  for(const i of [0,-1,1.5,6,"1"])assert.throws(()=>memory.saveRecord(i,"bad",kit),RangeError);
  assert.throws(()=>memory.saveRecord(1,"bad",{...kit,level:20}));
  assert.equal(memory.readRecord(1).name,"測試1");
  memory.saveRecord(2,"",freshBuild("hunter"));
  assert.equal(memory.readRecord(2).name,"配置 2");
  assert.equal(memory.readRecord(2).build.skills.length,0);
  memory.deleteRecord(5);
  assert.equal(memory.readRecord(5),null);
  assert.deepEqual(memory.read(),before);
  data.set([...data.keys()].find(k=>k.endsWith(".record.3")),"broken");
  assert.equal(memory.readRecord(3).invalid,true);
  assert.equal(memory.readRecord(4).name,"測試4");
  const blocked=warLoadout("one","hunter",()=>{throw Error("blocked");},"m");
  assert.throws(()=>blocked.saveRecord(1,"",kit),/儲存失敗/);
  assert.throws(()=>blocked.readRecord(1),/無法讀取/);
  assert.throws(()=>blocked.deleteRecord(1),/刪除失敗/);
});

test("castle sprites carry the same visible layers for self and peers without importing personal gear",()=>{
  const arena=createGuildWar({now:()=>1000});
  const job="hunter";
  const kit=freshBuild(job);
  kit.gear.weapon=1;
  kit.skills=WAR_JOBS[job].skills.slice(0,5);
  const look={job:"archer",promotion:job,gender:"m",hair:5,hairColor:7,cloth:2,advancedOutfit:true,
    peco:true,pet:"poring",equip:{headTop:5528,headMid:2201,headLow:2262,weapon:1718,shield:2102,
      offhand:1201,cart:2,falcon:true,armor:2303,cards:[4147]}};
  const visitor={name:"測試獵人",look,inventory:[{itemId:2303,refine:10}],talents:{},stats:{dex:99}};
  const joined=arena.join(user("seat"),visitor,kit,0);
  const expected={job,gender:"m",hair:5,hairColor:7,cloth:2,advancedOutfit:true,
    equip:{headTop:5528,headMid:2201,headLow:2262,weapon:1718,falcon:true}};
  assert.deepEqual(joined.profile.look,expected);
  assert.deepEqual(arena.roster()[0].look,expected);
  assert.equal(joined.spawn[3],warStats(job,kit).mhp);
  assert.deepEqual(kit.cards,[]);

  // Re-entering during the same hour can change a costume, not a locked build.
  arena.leave(joined.id);
  const changed=arena.join(user("seat"),{...visitor,look:{...look,equip:{headTop:99999,weapon:1104,shield:99999}}},kit,0);
  assert.equal(changed.id,joined.id);
  assert.equal(changed.spawn[3],joined.spawn[3]);
  assert.deepEqual(changed.profile.look.equip,{weapon:1701});
  assert.deepEqual(arena.roster()[0].look,changed.profile.look);
  assert.equal(arena.join(user("seat"),visitor,{...kit,gear:{...kit.gear,armor:2}},0).error,"locked");
  assert.equal(arena.join(user("seat"),visitor,{...kit,gear:{...kit.gear,weapon:0}},0).error,"build");
});

test("riding and carts are display-only and restricted to their jobs",()=>{
  const arena=createGuildWar({now:()=>1000});
  for (const job of ["knight","crusader","merchant","blacksmith","alchemist","mage"]){
    const kit={...freshBuild(job),skills:WAR_JOBS[job].skills.slice(0,WAR_JOBS[job].limit)};
    const {profile,spawn}=arena.join(user(job),{name:"測試",look:{job,gender:"f",peco:true,equip:{cart:0,falcon:true}}},kit,0);
    assert.equal(!!profile.look.peco,["knight","crusader"].includes(job));
    assert.equal(profile.look.equip.cart,["merchant","blacksmith","alchemist"].includes(job)?0:undefined);
    assert.equal(profile.look.equip.falcon,undefined);
    assert.equal(spawn[3],warStats(job,kit).mhp);
  }
});

test("guild war uses the current Tower pools and all distinct monster cards, including MVPs",()=>{
  execFileSync(process.execPath,["scripts/build-guild-war-catalog.mjs","--check"]);
  for(const [job,def] of Object.entries(WAR_JOBS)){
    assert.ok(warBuild(job,{...freshBuild(job),skills:def.skills.slice(0,def.limit)}),job);
  }
  for(const id of Object.keys(WAR_CARDS)){
    const next={...build(),cards:[Number(id)]};
    assert.ok(warBuild("swordsman",next),id);
    assert.ok(Object.values(warStats("swordsman",next)).every(Number.isFinite));
  }
  for(const id of [4146,4147,4168,4128,4625])assert.ok(WAR_CARDS[id].mvp);
  assert.equal(Object.keys(WAR_CARDS).length,147);
});

test("Tower starts empty and each class can choose its innate skill in any slot",()=>{
  for(const [job,def] of Object.entries(WAR_JOBS)){
    const draft=freshBuild(job);
    assert.deepEqual(draft.skills,[]);
    assert.ok(warBuild(job,draft));
    assert.ok(warSkillSelection(job,draft).needsConfirmation);
    // Taekwon promotions have exactly five innate skills. Learn a sixth
    // before testing a kit with the starter removed.
    if(warSkillPool(job,draft).length===def.limit){
      const id=def.skills.map(key=>WAR_ACTIONS[key].talent).find(key=>key&&WAR_TALENTS[key].row===0);
      draft.spec=WAR_TALENTS[id].branch;
      draft.talents[id]=1;
    }
    const skills=warSkillPool(job,draft).filter(id=>id!==def.start).slice(0,def.limit);
    assert.equal(skills.length,def.limit,job);
    assert.deepEqual(warBuild(job,{...draft,skills})?.skills,skills,job);
    const reordered=[...skills.slice(1),def.start];
    assert.deepEqual(warBuild(job,{...draft,skills:reordered})?.skills,reordered,job);
    assert.equal(warBuild(job,{...draft,skills:[...skills,def.start]}),null);
  }
});

test("Tower start talents are fixed ahead of manual choices and cannot be bypassed",()=>{
  const talents={"swordsman.0.shout_weaken":5,"swordsman.0.shout_dread":2,
    "swordsman.2.hard_skin":2,"swordsman.2.endure_cd":3,"swordsman.2.endure_heal":1};
  const kit={...freshBuild("knight"),talents,skills:["bash","magnum","sword_dance"]};
  const plan=warSkillSelection("knight",kit);
  assert.deepEqual(plan.fixed,["demoralizing_shout","endure"]);
  assert.deepEqual(plan.equipped,[...plan.fixed,...kit.skills]);
  assert.equal(plan.needsConfirmation,false);
  assert.ok(warBuild("knight",kit));
  const full={...kit,skills:[...kit.skills,"provoke"]};
  assert.deepEqual(warSkillSelection("knight",full).chosen,kit.skills);
  assert.equal(warBuild("knight",full),null);
  assert.equal(warBuild("knight",{...kit,skills:["endure"]}),null);
  const empty={...kit,skills:[]};
  const arena=createGuildWar({now:()=>1000});
  const {id}=arena.join(user("k"),{name:"騎士",look:{job:"knight",gender:"f"}},empty,0);
  assert.ok(id);
  arena.control(id,{t:"native",life:1,seq:1,casts:[["endure",1,null],["bash",1,null]]});
  assert.deepEqual(arena.tick().events.filter(e=>e.kind==="cast").map(e=>e.cast[0]),["endure"]);
  const memory=warLoadout("prior","knight",()=>({getItem:()=>JSON.stringify({build:full,start:0,name:"舊配置",at:1})}));
  const restored=memory.read();
  assert.deepEqual(memory.readRecord(1).build,restored.build);
  assert.deepEqual(restored.build.skills,kit.skills);
  assert.deepEqual(warSkillSelection("knight",restored.build).equipped,plan.equipped);
});

test("Tower slots follow active equipment conditions and preserve talent-granted skills",()=>{
  const kit=freshBuild("swordsman");
  kit.talents={"swordsman.2.bulldozer":1};
  assert.deepEqual(warSkillSelection("swordsman",kit).fixed,["shield_bash"]);
  equipWeapon(kit,10);
  const without=warSkillSelection("swordsman",kit);
  assert.deepEqual(without.fixed,[]);
  assert.ok(!without.pool.includes("shield_bash"));
  equipWeapon(kit,0);
  assert.deepEqual(warSkillSelection("swordsman",kit).fixed,["shield_bash"]);
});

test("only native starter skills and learned, equippable nodes appear in war",()=>{
  const sword=freshBuild("swordsman");
  assert.ok(warSkillPool("swordsman",sword).includes("bash"));
  equipWeapon(sword,10);
  assert.ok(!warSkillPool("swordsman",sword).includes("shield_bash"));
  const hunter=freshBuild("hunter");
  const pool=()=>warSkillPool("hunter",hunter);
  assert.deepEqual(pool(),warSkillPool("archer",freshBuild("archer")));
  hunter.skills=[...pool().slice(0,4),"blitz_beat"];
  assert.equal(warBuild("hunter",hunter),null);
  hunter.spec=0;
  hunter.talents["hunter.0.hawk_eye"]=5;
  assert.ok(!pool().includes("blitz_beat"),"passives cannot unlock a different skill");
  hunter.talents["hunter.0.blitz"]=1;
  assert.ok(warBuild("hunter",hunter));
  assert.ok(pool().includes("blitz_beat"));
  assert.ok(!pool().includes("detecting"));
  assert.ok(!warSkillPool("ninja",freshBuild("ninja")).includes("mirror_image"));
});

test("each advanced route requires a point in the exact mastery and a valid specialization",()=>{
  let routes=0;
  const seen=new Set();
  for(const [job,def] of Object.entries(WAR_JOBS))for(const gender of job==="bard"?["m","f"]:["m"]){
    const ids=def.skills.filter(id=>id.startsWith("advanced_"));
    if(!ids.length)continue;
    routes++;
    let count=0;
    for(const id of ids){
      const talent=WAR_ACTIONS[id].talent,node=WAR_TALENTS[talent];
      assert.equal(node.job,job);
      assert.equal(node.advanced,true);
      assert.equal(node.max,5);
      const kit=freshBuild(job);
      kit.spec=node.branch;
      kit.skills=[...warSkillPool(job,kit,gender).slice(0,4),id];
      assert.equal(warBuild(job,kit,gender),null);
      kit.talents[talent]=1;
      if(node.gender&&node.gender!==gender){
        assert.equal(warBuild(job,kit,gender),null);
        assert.ok(!warSkillPool(job,kit,gender).includes(id));
        continue;
      }
      count++;seen.add(id);
      assert.deepEqual(warSkillPool(job,kit,gender).filter(key=>key.startsWith("advanced_")),[id]);
      assert.ok(warBuild(job,kit,gender),id);
      assert.equal(warBuild(job,{...kit,spec:(node.branch+1)%3},gender),null);
      kit.talents[talent]=6;
      assert.equal(warBuild(job,kit,gender),null);
    }
    assert.equal(count,6,job);
  }
  assert.equal(routes,13);assert.equal(seen.size,73);
});

test("stale drafts lose unlearned skills and a previous server lock remains playable",t=>{
  const dir=mkdtempSync(join(tmpdir(),"ro-war-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const opts={now:()=>1000,file:join(dir,"war.json")};
  const profile={name:"獵人",look:{job:"hunter",gender:"m"}};
  const kit={...freshBuild("hunter"),cards:[4147],skills:WAR_JOBS.hunter.skills.slice(0,5)};
  let arena=createGuildWar(opts);
  const {id}=arena.join(user("a"),profile,kit,0);
  arena.save();
  const journal=JSON.parse(readFileSync(opts.file,"utf8"));
  const old=journal.seats[0][1].build;
  old.skills[4]="blitz_beat";
  const storage=()=>({getItem:()=>JSON.stringify({build:old,start:0})});
  const saved=warLoadout("old","hunter",storage,"m").read();
  assert.equal(saved.start,null);
  assert.deepEqual(saved.build.skills,kit.skills.slice(0,4));
  assert.deepEqual(saved.build.cards,kit.cards);
  writeFileSync(opts.file,JSON.stringify(journal));
  arena=createGuildWar(opts);
  assert.equal(arena.join(user("a"),profile,old,0).error,"build");
  assert.equal(arena.join(user("a"),profile,saved.build,0).id,id);
});

test("only a creator with the selected skill can emit caster-centered guild potion healing",()=>{
  const arena=createGuildWar({now:()=>1200});
  const role={name:"藥師",look:{job:"alchemist",gender:"f"}};
  const src="advanced_slim_pitcher";
  const kit={...freshBuild("alchemist"),spec:2,skills:[...WAR_JOBS.alchemist.skills.slice(0,4),src]};
  assert.equal(arena.join(user("a"),role,kit,0).error,"build");
  kit.talents[src+".mastery"]=1;
  const {id,spawn}=arena.join(user("a"),role,kit,0);
  const other=arena.join(user("b"),role,{...kit,skills:WAR_JOBS.alchemist.skills.slice(0,5)},0);
  const good={src,heal:120,area:[spawn[1]+50,spawn[2],220],guild:"b"};
  const send=(id,support)=>arena.control(id,{t:"native",seq:1,life:1,support});
  send(other.id,[good]);
  send(id,[good,{...good,area:null},{...good,area:[spawn[1],spawn[2],521]}]);
  const effects=arena.tick().events.filter(e=>e.kind==="support");
  assert.equal(effects.length,1);
  assert.equal(effects[0].guild,"a");
  assert.deepEqual(effects[0].effect,{src,heal:120,area:[spawn[1],spawn[2],220]});
});

test("no saved gear, card copies, temporary duplicates, invalid slots or injected skill stats",()=>{
  const validate=patch=>warBuild("swordsman",{...build(),...patch});
  for(const patch of [
    {cards:[4147,4147]},{cards:[4147,94147]},{cards:[94148]},{cards:[888888]},
    {cards:[4146,4128]},{cards:[4060,4025,4147]},{cards:["4146"]},
    {inventory:[{itemId:1101}]},{equipped:{}},{gear:{...build().gear,weapon:1101}},
    {gear:{...build().gear,armor:-1}},{gear:{...build().gear,refine:7}},
    {skills:["bash","bash","bash","bash"]},{skills:["bash","magnum","provoke","endure","hp_recovery"]},
    {skills:["bash","magnum","endure","meteor_storm"]},{skills:["magnum","endure","shield_bash","firebolt"]},
  ])assert.equal(validate(patch),null,JSON.stringify(patch));
  assert.ok(validate({cards:[4147,4025,4146,4003,4006,4100,4004,4015,4010]}));
  assert.equal(validate({gear:{...build().gear,weapon:2}}),null);
  assert.equal(warStats("swordsman",validate({cards:[4146]})).mayaCounter,.1);
});

test("every offered weapon and armor set fits its job and the advertised card slots",()=>{
  for(const [job,def] of Object.entries(WAR_JOBS))for(const gender of ["m","f"]){
    for(const weapon of gearOptions(job,"weapon",gender)){
      const kit=freshBuild(job);
      equipWeapon(kit,weapon);
      kit.skills=def.skills.filter(id=>skillFits(id,weapon)).slice(0,def.limit);
      const slots=warSlots(weapon);
      assert.equal("shield" in kit.gear,!WAR_WEAPONS[weapon].twoHanded);
      assert.ok(WAR_WEAPONS[weapon].jobs.includes(job));
      for(const [key,[,count]] of Object.entries(slots)){
        kit.cards.push(...Object.keys(WAR_CARDS).filter(id=>WAR_CARDS[id].slot===key).slice(0,count).map(Number));
        if(key!=="weapon")for(const index of gearOptions(job,key,gender))
          assert.ok(warBuild(job,{...kit,gear:{...kit.gear,[key]:index}},gender),job+" "+key);
      }
      assert.equal(kit.cards.length,slots.shield?9:8);
      assert.deepEqual(warBuild(job,kit,gender)?.gear,kit.gear,job);
    }
  }
  const thief=freshBuild("thief");
  thief.cards=[4146,4147];
  equipWeapon(thief,1);
  assert.deepEqual(thief.cards,[4147]);
  equipWeapon(thief,3);
  assert.equal(thief.gear.shield,0);
  const bard={...freshBuild("bard"),skills:WAR_JOBS.bard.skills.slice(0,5)};
  equipWeapon(bard,15);
  assert.equal(warBuild("bard",bard,"f"),null);
  assert.ok(warBuild("bard",bard,"m"));
  const sword=build();
  equipWeapon(sword,10);
  assert.equal(warBuild("swordsman",sword),null,"shield bash needs a shield");
});

test("a promoted hunter uses a bow, has no shield slot and cannot send cross-job attacks or gear",()=>{
  const profile={name:"獵人",look:{job:"archer",promotion:"hunter",gender:"m"}};
  const kit={...freshBuild("hunter"),skills:WAR_JOBS.hunter.skills.slice(0,5)};
  const arena=createGuildWar({now:()=>1234});
  const join=patch=>arena.join(user("archer"),profile,{...kit,...patch},0);
  assert.equal(kit.gear.weapon,1);
  for(const change of [{weapon:0,shield:0},{weapon:2,shield:1},{shield:0},{armor:0},{headgear:0},{shoes:0}])
    assert.equal(join({gear:{...kit.gear,...change}}).error,"build");
  assert.equal(join({cards:[4146]}).error,"build");
  const {id}=join({});
  assert.deepEqual(arena.roster()[0].look.equip,{weapon:1701});
  arena.control(id,{t:"native",life:1,seq:1,casts:[["atk_bow",1,null],["atk_sword",1,null]]});
  assert.deepEqual(arena.tick().events.filter(e=>e.kind==="cast").map(e=>e.cast[0]),["atk_bow"]);
});

test("native tree constraints, locked talents and HP survive a rejoin",()=>{
  const profile={name:"獵人",look:{job:"hunter",gender:"m"}};
  const talents={"archer.0.owls_eye":5,"hunter.0.hawk_eye":4,"hunter.0.blitz":1,"hunter.0.blitz_cd":1};
  const kit={...freshBuild("hunter"),skills:WAR_JOBS.hunter.skills.slice(0,5),talents,spec:0};
  const check=patch=>warBuild("hunter",{...kit,...patch});
  assert.ok(check({}));
  for(const spec of [1,null,-1,3,"0"])assert.equal(check({spec}),null);
  for(const patch of [{"hunter.0.blitz":0},{"hunter.0.blitz":2},{"hunter.0.blitz_dmg":1},
    {"hunter.0.hawk_eye":3},{"hunter.0.hawk_eye":1.1},{"hunter.0.detecting":1},
    {"mage.0.inner_heat":1},{"archer.0.ds_cd":1},{"archer.0.kiting":-1},{constructor:1}])
    assert.equal(check({talents:{...talents,...patch}}),null,JSON.stringify(patch));
  const excess={"archer.0.owls_eye":5,"archer.0.ds_dmg":5,"archer.0.bow_mastery":3,"archer.0.kiting":5,
    "archer.0.ds_cd":3,"archer.1.haste":5,"archer.1.arcane_dmg":5,"archer.1.pulse_area":3,
    "archer.1.live_flame":5,"archer.2.shower_dmg":5,"archer.2.rain_dmg":5,"archer.2.repel_dmg":1};
  assert.ok(validWarTalents("hunter",{...talents,...excess},0));
  assert.equal(validWarTalents("hunter",{...excess,"archer.2.repel_dmg":2},0),false);
  const arena=createGuildWar({now:()=>1234});
  const join=loadout=>arena.join(user("a"),profile,loadout,0);
  const {id}=join(kit);
  assert.ok(id);
  assert.equal(join({...kit,talents:Object.fromEntries(Object.entries(talents).reverse())}).id,id);
  assert.equal(join({...kit,talents:{}}).error,"locked");
  assert.equal(join({...kit,talents:{"hunter.0.blitz_cd":1}}).error,"build");
  const tank={...build(),talents:{"swordsman.2.hard_skin":5}};
  assert.equal(warStats("swordsman",tank).mhp,Math.round(warStats("swordsman",build()).mhp*1.15));
});

test("a journal from the previous protocol replaces incompatible gear without unlocking skills",t=>{
  const dir=mkdtempSync(join(tmpdir(),"ro-war-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const opts={now:()=>1000,file:join(dir,"war.json")};
  let arena=createGuildWar(opts);
  const {id}=arena.join(user("a"),hero,build(),0);
  arena.save();
  const journal=JSON.parse(readFileSync(opts.file,"utf8"));
  const saved=journal.seats[0][1];
  delete saved.build.talents;
  delete saved.build.spec;
  saved.build.gear.weapon=1;
  writeFileSync(opts.file,JSON.stringify(journal));
  arena=createGuildWar(opts);
  assert.equal(arena.join(user("a"),hero,build(),0).id,id);
  assert.equal(arena.join(user("a"),hero,{...build(),skills:[...build().skills].reverse()},0).error,"locked");
});

test("the castle ships the RO Emperium mesh and its matching texture",()=>{
  const base=new URL("../ro-survivors-frontend-2026-12-02/assets/props/emperium/",import.meta.url);
  const read=name=>readFileSync(new URL(name,base));
  const {sources,outputs}=JSON.parse(read("import-provenance.json"));
  const {models,textures}=JSON.parse(read("models.json"));
  assert.equal(models[0].file,"data/model/길드전/엠펠리움.rsm");
  assert.ok(sources.some(s=>s.file.endsWith("/"+models[0].file)));
  assert.ok(sources.some(s=>s.file.endsWith("/empelium_01.bmp")));
  const [mesh]=models[0].meshes;
  assert.equal(read("models.bin").length,mesh.count*5*Float32Array.BYTES_PER_ELEMENT);
  assert.equal(textures[mesh.tex],"empelium_01.png");
  assert.deepEqual(outputs.map(o=>o.file).sort(),["empelium_01.png","models.bin","models.json"]);
  for(const {file,sha256} of outputs)assert.equal(createHash("sha256").update(read(file)).digest("hex"),sha256,file);
});

test("public town notices distinguish a capture from the final owner and exclude private identities",()=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,owner:team("城主",0)});
  const posted=[];
  const stop=arena.subscribe(value=>posted.push(value));
  const {id}=arena.join(user("private-seat","挑戰者"),hero,build(),0);
  for(let seq=1;seq<=Math.ceil(METAL_HP/3000);seq++){
    at+=2000;
    arena.control(id,{t:"native",seq,life:1,hits:[[0,3000,0]]});
  }
  // A status read can cross the hour before the next frame or SSE heartbeat.
  at=HOUR;
  arena.status();arena.tick();arena.status();
  assert.deepEqual(posted,[
    {kind:"capture",start:0,sequence:1,guild:"挑戰者",emblem:1,openingOwner:false,score:1,captures:1,kills:0},
    {kind:"result",start:0,sequence:1,guild:"挑戰者",emblem:1,openingOwner:false,score:6,holdBonus:5,captures:1,kills:0},
  ]);
  assert.match(warNoticeText(posted[0]).title,/挑戰者 攻佔/);
  assert.deepEqual(warNoticeText(posted[1]),{title:"挑戰者 佔領普隆德拉",detail:"攻佔 1 次 · 擊殺 0 人 · 守城 +5 · 結算 6 分"});
  assert.equal(warNoticeText(posted[0]).detail,"攻佔 1 次 · 擊殺 0 人");
  assert.equal(warNoticeText({...posted[0],emblem:-1}),null);
  stop();
  at+=HOUR;
  arena.tick();
  assert.equal(posted.length,2);
  const vacant=createGuildWar({now:()=>at});
  vacant.subscribe(value=>posted.push(value));
  at+=HOUR;
  vacant.tick();
  assert.match(warNoticeText(posted[2]).detail,/無城主/);
});

test("ranking never adds another capture and uses owner, kills, then earliest capture for ties",()=>{
  const a=team("a",3,0,7),b=team("b",3,10,5),c=team("c",3,9,4);
  assert.deepEqual(standings([b,c,a],"a").map(x=>x.id),["a","b","c"]);
  assert.equal(standings([b,c,a],"a")[0].captures,3);
  assert.equal(a.captures,3);
  assert.equal(standings([b,c,a],"other")[0].id,"b");
  c.kills=10;
  assert.equal(standings([b,c,a],"other")[0].id,"c");
  assert.equal(standings([b,c,team("d",4,0,8)],"a")[0].id,"d");
  const r=newRound(HOUR+500,a);
  assert.equal(r.holder,"a");
  assert.equal(r.rows[0].captures,1);
  assert.equal(r.sequence,0);
  assert.equal(creditCapture(r,r.rows[0],HOUR+500),false);
  r.rows.push(team("b",0));
  assert.equal(creditCapture(r,r.rows[1],HOUR+500),true);
  assert.equal(creditCapture(r,r.rows[1],HOUR+30500),false);
  assert.equal(creditCapture(r,r.rows[0],HOUR+30500),true);
  assert.equal(creditCapture(r,r.rows[1],HOUR+60500),true);
  assert.deepEqual(r.rows.map(x=>[x.captures,x.reached]),[[2,2],[2,3]]);
  assert.equal(standings(r.rows,"a")[0].id,"a");
});

test("opening credit, eleven alternating breaks and the hourly result all use one count",()=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,owner:team("home",0)});
  const notices=[];
  arena.subscribe(notice=>notices.push(notice));
  arena.join(user("home"),hero,build(),0);
  arena.join(user("away"),hero,build(),0);
  const counts=rows=>Object.fromEntries(rows.map(row=>[row.id,row.captures]));
  assert.deepEqual(counts(arena.status().rows),{home:1,away:0});
  assert.equal(arena.status().epoch,0);
  assert.equal(arena.status().metal,METAL_HP);
  assert.deepEqual(notices,[]);
  let seq=0;
  for(let epoch=0;epoch<11;epoch++){
    const {id,spawn}=arena.join(user(epoch%2===0?"away":"home"),hero,build(),0);
    if(epoch)at+=30000;
    for(let hit=0;hit<Math.ceil(METAL_HP/3000);hit++){
      at+=2000;
      arena.control(id,{t:"native",seq:++seq,life:spawn[6],hits:[[0,3000,epoch]]});
    }
    const captures=1+Math.ceil(epoch/2);
    const event=arena.tick().events.find(e=>e.kind==="capture");
    assert.equal(event.captures,captures);
    assert.equal(notices[epoch].captures,captures);
    assert.equal(notices[epoch].openingOwner,epoch%2===1);
    assert.equal(warNoticeText(notices[epoch]).detail,"攻佔 "+captures+" 次 · 擊殺 0 人");
  }
  assert.equal(arena.status().holder,"away");
  assert.deepEqual(counts(arena.rank()),{home:6,away:6});
  at=HOUR;
  const next=arena.status();
  assert.equal(next.previous.winner.id,"away");
  assert.deepEqual(counts(next.previous.rows),{home:6,away:6});
  assert.deepEqual(next.previous.rows.map(r=>[r.score,r.holdBonus]),[[11,5],[6,0]]);
  assert.deepEqual(counts(next.rows),{away:1});
  assert.equal(next.epoch,0);
  assert.equal(notices.length,12);
  assert.equal(notices.at(-1).kind,"result");
  assert.equal(notices.at(-1).captures,6);
  assert.equal(warNoticeText(notices.at(-1)).detail,"攻佔 6 次 · 擊殺 0 人 · 守城 +5 · 結算 11 分");
});

test("a legacy journal credits the original guild once, including when the prior winner changed",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-counts-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"war.json");
  let at=HOUR+1;
  const owner={id:"home",name:"home",emblem:1};
  const previous={start:0,end:HOUR,winner:owner,rows:[
    {...team("home",3,1,5),score:3,bonus:0},
    {...team("prior",1,4,2),score:2,bonus:1},
  ]};
  const round={start:HOUR,end:2*HOUR,owner,holder:"away",hp:12345,sequence:11,
    rows:[team("home",5,7,10),team("away",6,2,11)],previous};
  writeFileSync(file,JSON.stringify({v:1,round,seats:[],serial:0}));
  const opts={file,now:()=>at};
  for(let i=0;i<3;i++){
    const arena=createGuildWar(opts);
    const status=arena.status();
    assert.deepEqual(status.rows.map(r=>[r.id,r.captures,r.openingOwner]),[["home",6,true],["away",6,false]]);
    assert.deepEqual(status.previous.rows.map(r=>[r.id,r.captures,r.openingOwner]),[["home",3,false],["prior",2,true]]);
    assert.equal(status.holder,"away");
    assert.equal(status.metal,12345/18000*METAL_HP);
    assert.equal(status.epoch,11);
    assert.deepEqual(arena.tick().events,[]);
    arena.save();
    assert.equal(JSON.parse(readFileSync(file,"utf8")).v,3);
  }
  at=2*HOUR;
  const next=createGuildWar(opts).status();
  assert.equal(next.owner.id,"away");
  assert.deepEqual(next.previous.rows.map(r=>[r.captures,r.kills,r.score]),[[6,2,11],[6,7,6]]);
  assert.equal(next.rows[0].captures,1);
});

for(const v of [2,3])test("v"+v+" siege health converts once and the next capture restores the new maximum",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-metal-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"war.json");
  let at=1;
  const opts={file,now:()=>at};
  const round={...newRound(at),hp:v===2?9000:18000};
  delete round.metalProtectedUntil;
  writeFileSync(file,JSON.stringify({v,...v===3?{maxMetal:36000}:{},round,seats:[],serial:0}));
  const migrated=createGuildWar(opts);
  assert.equal(migrated.status().metal,71000);
  assert.equal(migrated.status().maxMetal,142000);
  assert.equal(migrated.status().metalProtectedUntil,0);
  migrated.save();
  const arena=createGuildWar(opts);
  assert.equal(arena.status().metal,71000);
  const {id}=arena.join(user("away"),hero,build(),0);
  for(let seq=1;seq<=Math.ceil(71000/3000);seq++){
    at+=2000;
    arena.control(id,{t:"native",seq,life:1,hits:[[0,3000,0]]});
  }
  assert.equal(arena.status().holder,"away");
  assert.equal(arena.status().metal,142000);
  assert.equal(createGuildWar(opts).status().metal,142000);
});

test("only a break starts the global 30s protection, including across restart and late entry",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-protection-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let at=100;
  const options={file:join(dir,"war.json"),now:()=>at,random:()=>.2};
  let arena=createGuildWar(options);
  const enter=(id,reconnect=false)=>arena.join(user(id),hero,build(),0,reconnect);
  const hit=(seat,seq,epoch,damage=3000)=>arena.control(seat.id,{
    t:"native",seq,life:seat.spawn[6],hits:[[0,damage,epoch]],
  });
  const a=enter("a");
  assert.equal(arena.status().metalProtectedUntil,0);
  hit(a,1,0);
  assert.equal(arena.status().metal,139000,"no delay on first entry");
  for(let i=2;i<=48;i++){
    at+=2000;hit(a,i,0);
  }
  const brokenAt=at;
  const deadline=at+30000;
  assert.equal(arena.status().metalProtectedUntil,deadline);
  assert.equal(arena.tick().metalProtectedUntil,deadline);
  assert.equal(arena.status().holder,"a");
  assert.equal(arena.status().metal,142000);
  assert.equal(enter("a",true).error,"restarted");
  const early=enter("b");
  hit(early,1,1);
  assert.equal(arena.status().metal,142000);
  arena.close();
  at=brokenAt+20000;
  arena=createGuildWar(options);
  const b=enter("b",true),late=enter("late"),defender=enter("a");
  assert.equal(arena.status().metalProtectedUntil-at,10000);
  hit(b,1,1);hit(late,1,1);
  at=deadline-1;
  hit(late,2,1);
  assert.equal(arena.status().metal,142000);
  at=deadline;
  hit(defender,1,1);hit(b,2,0);
  assert.equal(arena.status().metal,142000,"holder and old hits still rejected");
  hit(late,3,1);hit(b,3,1);
  assert.equal(arena.status().metal,136000,"both attackers unlock on the same millisecond");
  hit(enter("new"),1,1);
  assert.equal(arena.status().metal,133000,"a later join has no private wait");
  at=HOUR;
  assert.equal(arena.status().metalProtectedUntil,0);
  arena.close();
});

test("old and updated services give identical rankings and notices during rollout",()=>{
  const raw={kind:"result",guild:"守城旅團",emblem:5,start:0,sequence:11,captures:5,score:6,kills:7};
  const current={...raw,captures:6,openingOwner:true};
  assert.deepEqual(warStanding({...raw,bonus:1}),warStanding(current));
  assert.deepEqual(warNoticeText(raw),warNoticeText(current));
  assert.equal(warNoticeText(raw).detail,"攻佔 6 次 · 擊殺 7 人");
  assert.equal(warStanding({captures:2,openingOwner:true}).captures,2);
});

test("one shared metal, respawning monsters, rejoin, disk recovery and exact hourly rollover",t=>{
  const dir=mkdtempSync(join(tmpdir(),"ro-war-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let at=HOUR+1000;
  const options={now:()=>at,random:()=>0,file:join(dir,"castle.json")};
  let arena=createGuildWar(options);
  const b=build();
  assert.equal(arena.status().end,2*HOUR);
  assert.equal(arena.join(user("a"),hero,b,0).error,"ended");
  const {id}=arena.join(user("a"),hero,b,HOUR);
  assert.ok(id);
  assert.deepEqual(arena.roster()[0].look.equip,{weapon:1101,shield:2101});
  assert.equal(arena.join(user("a","b"),hero,b,HOUR).error,"switched");
  assert.equal(arena.join(user("a"),hero,{...b,cards:[4147]},HOUR).error,"locked");
  let seq=0;
  const send=hits=>arena.control(id,{t:"native",seq:++seq,life:1,hits});
  send([]);
  at+=1000;
  let frame=arena.tick();
  assert.equal(frame.host,id);
  assert.ok(frame.entities.some(e=>e[0]<0));
  assert.equal(frame.hp,METAL_HP,"no simulated skills while native client is idle");
  send([[0,1000,0]]);
  assert.equal(arena.tick().hp,METAL_HP-1000);
  let captures=0;
  for(let i=0;i<Math.ceil(METAL_HP/1500);i++){
    at+=1000;
    send([[0,1500,0]]);
    frame=arena.tick();
    captures+=frame.events.filter(e=>e.kind==="capture").length;
    if(captures)assert.equal(frame.hp,METAL_HP);
  }
  send([[0,1000,1]]);
  assert.equal(arena.tick().hp,METAL_HP,"defender cannot damage objective");
  assert.equal(captures,1);
  assert.equal(arena.rank()[0].kills,0);
  assert.equal(arena.rank()[0].openingOwner,false);
  assert.equal(arena.status().holder,"a");
  arena.leave(id);arena.save();arena=createGuildWar(options);
  assert.equal(arena.status().holder,"a");
  assert.equal(arena.join(user("a"),hero,b,HOUR).id,id);
  at=2*HOUR-1;
  assert.equal(arena.status().start,HOUR);
  at++;
  const next=arena.status();
  assert.equal(next.previous.winner.id,"a");
  assert.equal(next.owner.id,"a");
  assert.equal(next.holder,"a");
  assert.deepEqual(next.rows.map(r=>[r.openingOwner,r.captures,r.kills]),[[true,1,0]]);
  assert.equal(arena.roster().length,0);
  at+=HOUR;
  assert.equal(createGuildWar(options).status().previous.winner.id,"a");
});

test("enemy players take 10% before defenses, allies are immune and only one kill is credited",()=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,random:()=>.25});
  const b=build(); b.gear.shield=1;b.gear.armor=0;b.gear.shoes=1;
  const a=arena.join(user("a"),hero,b,0).id;
  const ally=arena.join(user("ally","a"),hero,b,0).id;
  const enemy=arena.join(user("b"),hero,b,0).id;
  const send=(id,seq,data={})=>arena.control(id,{t:"native",seq,life:1,...data});
  for(const id of [a,ally,enemy])send(id,1);
  at=2300;
  const attack={hits:[[ally,100,1],[enemy,100,1]]};
  send(a,2,attack);send(a,2,attack);
  const first=arena.tick().events.filter(e=>e.kind==="hurt");
  assert.equal(first.length,1);
  assert.equal(first[0].to,enemy);
  assert.equal(first[0].amount,10);
  const ack={receipts:[[first[0].id,4]]};
  send(ally,2,ack);
  send(enemy,2,ack);
  send(enemy,3,ack);
  const hp=()=>arena.tick().entities.find(e=>e[0]===enemy)[3];
  const remaining=warStats("swordsman",b).mhp-4;
  assert.equal(hp(),remaining);
  const damagePerHit=3000*PVP_RATIO;
  for(let i=0;i<Math.ceil(remaining/damagePerHit);i++){
    at+=2000;send(a,3+i,{hits:[[enemy,3000,1]]});
    at+=950;
    assert.equal(hp(),Math.max(0,remaining-(i+1)*damagePerHit),"unanswered hits still deal 10%");
  }
  assert.equal(arena.rank().find(r=>r.id==="a").kills,1);
  at+=7000;
  assert.equal(hp(),warStats("swordsman",b).mhp);
  assert.equal(arena.status().metal,METAL_HP);
});

test("monster attacks and hits against monsters and the Emperium keep full damage",()=>{
  let at=0;
  // Walk down the upper-left wing to the first monster's gate.
  const arena=createGuildWar({now:()=>at,random:()=>.2});
  const {id,spawn}=arena.join(user("a"),hero,build(),0);
  const send=(seq,data={})=>arena.control(id,{t:"native",seq,life:1,...data});
  send(1);
  at=1;
  const [mob,x,y,hp]=arena.tick().entities.find(e=>e[0]<0);
  const {kind}=arena.roster().find(p=>p.id===mob);
  for(let step=1;step<=3;step++){
    at=500*step;
    send(step+1,{x:spawn[1],y:spawn[2]+step*5*CELL});
  }
  at=2300;
  send(5,{mobs:[[mob,x,y,0,id]],hits:[[mob,100,0],[0,100,0]]});
  const frame=arena.tick();
  const hit=frame.events.find(e=>e.kind==="hurt"&&e.from===mob&&e.to===id);
  assert.equal(hit.amount,WAR_MONSTERS[kind].damage);
  assert.equal(frame.entities.find(e=>e[0]===mob)[3],hp-100);
  assert.equal(frame.hp,METAL_HP-100);
});

for(const mode of ["online","rejoin during countdown","rejoin after countdown","Osiris card"]){
  test("revive at the exact death position: "+mode,()=>{
    let at=0;
    const arena=createGuildWar({now:()=>at,random:()=>0});
    const kit=build(),instant=mode==="Osiris card";
    if(instant)kit.cards.push(4144);
    const attacker=arena.join(user("a"),hero,build(),0);
    const join=()=>arena.join(user("b"),hero,kit,0);
    const {id,spawn}=join();
    const position=[spawn[1]+7.25,spawn[2]-4.5];
    const row=()=>arena.tick().entities.find(e=>e[0]===id);
    const move=(seq,x,y)=>arena.control(id,{t:"native",life:1,seq,x,y});
    move(1,...position);
    assert.deepEqual(row().slice(1,3),position);
    at=2300;
    for(let seq=1;seq<=Math.ceil(spawn[3]/(3000*PVP_RATIO));seq++){
      arena.control(attacker.id,{t:"native",life:1,seq,hits:[[id,3000,1]]});
      at+=900;
      const target=row();
      if(!target[3]||target[6]!==1)break;
      at+=1100;
    }
    const checkAlive=target=>{
      assert.deepEqual(target.slice(1,4),[...position,spawn[3]]);
      assert.equal(target[5],0);
      assert.equal(target[6],2);
    };
    if(instant){
      checkAlive(row());
      assert.equal(arena.rank().find(r=>r.id==="a").kills,0);
      return;
    }
    const due=at+7000;
    assert.equal(row()[5],due);
    move(2,spawn[1],spawn[2]);
    if(mode!=="online"){
      arena.leave(id);
      at+=5001;
      assert.equal(row(),undefined);
      if(mode==="rejoin after countdown"){
        at=due+100;
        checkAlive(join().spawn);
        return;
      }
      assert.equal(join().spawn[5],due);
    }
    at=due-1;
    assert.deepEqual(row().slice(1,4),[...position,0]);
    at=due;
    checkAlive(row());
    move(3,spawn[1],spawn[2]);
    checkAlive(row());
  });
}

test("one player gets the confirmed monster kill even in a full event frame",()=>{
  let now=1;
  const arena=createGuildWar({now:()=>now,random:()=>.2});
  const a=arena.join(user("a"),hero,build(),0);
  const b=arena.join(user("b"),hero,build(),0);
  const send=(p,seq,data={})=>arena.control(p.id,{t:"native",seq,life:1,...data});
  send(a,1);send(b,1);
  const monster=arena.tick().entities.find(row=>row[0]<0)[0];
  const hits=[[monster,3000,0]];
  send(a,2,{hits});
  assert.equal(arena.tick().events.some(e=>e.kind==="slain"),false);
  now+=1000;
  for(let i=0;i<32;i++)send(a,i+3,{casts:Array(8).fill(["bash",1,null])});
  send(b,2,{hits});send(b,2,{hits});send(a,35,{hits});
  const frame=arena.tick();
  assert.deepEqual(frame.events.filter(e=>e.kind==="slain"),[{kind:"slain",by:b.id,id:monster}]);
  assert.ok(!arena.roster().some(row=>row.id===monster));
  assert.ok(arena.rank().every(row=>!row.kills&&!row.captures));
  assert.ok(!arena.tick().events.length);
});

test("castle walk grid, host migration, stale captures and native monster reports",()=>{
  let now=1;
  const arena=createGuildWar({now:()=>now,random:()=>0});
  const a=arena.join(user("a"),hero,build(),0);
  const b=arena.join(user("b"),hero,build(),0);
  assert.ok(allowedPoint(CENTER.x,CENTER.y));
  assert.ok(!allowedPoint(0,0));
  const send=(p,seq,fields={})=>arena.control(p.id,{t:"native",seq,life:p.spawn[6],...fields});
  send(a,1,{x:0,y:0});send(b,1);
  const start=arena.tick(),m=start.entities.find(e=>e[0]<0);
  assert.equal(start.host,a.id);
  assert.equal(start.entities[0][1],a.spawn[1]);
  const mobs=[[m[0],m[1]+3,m[2],0,0]];
  send(b,2,{mobs});
  assert.equal(arena.tick().entities.find(e=>e[0]===m[0])[1],m[1]);
  send(a,2,{mobs});
  assert.equal(arena.tick().entities.find(e=>e[0]===m[0])[1],m[1]+3);
  let seq=2;
  for(let i=0;i<Math.ceil(METAL_HP/3000);i++){
    assert.equal(arena.status().holder,null);
    now+=2000;send(a,++seq,{hits:[[0,3000,0]]});send(b,seq);
  }
  assert.equal(arena.status().holder,"a");
  assert.equal(arena.roster().length,0);
  assert.equal(arena.tick().host,null);
  now+=30000;
  const returned=arena.join(user("b"),hero,build(),0);
  send(returned,++seq,{hits:[[0,1000,0]]});
  assert.equal(arena.status().metal,METAL_HP);
  send(returned,++seq,{hits:[[0,1000,1]]});
  assert.equal(arena.status().metal,METAL_HP-1000);
  assert.equal(arena.tick().host,b.id);
});

test("party sockets bind each live slot and reject mixed, incomplete or stale groups before admission",{timeout:12000},async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {openParty}=await import("../ro-survivors-frontend-2026-12-02/standalone-party-client.js");
  const {WebSocket}=await import("ws");
  const {randomUUID}=await import("node:crypto");
  const {on,once}=await import("node:events");
  let at=1000,clock=0;
  const arena=createGuildWar({now:()=>at,random:()=>.99});
  const passes=new Map(),clients=[];
  const app=createPartyServer({now:()=>at,rateNow:()=>clock,guildWar:{arena,redeem:key=>passes.get(key)}});
  const url=await app.listen();
  class LocalSocket extends WebSocket{constructor(address){super(address,{origin:"http://127.0.0.1"});}}
  t.after(async()=>{for(const client of clients)client.close();await app.close();});
  async function add(name){
    const client=await openParty({serverUrl:url,WebSocketImpl:LocalSocket,profile:{...hero,name},
      code:clients[0]?.room.code,storage:null});
    clients.push(client);
    const deadline=Date.now()+5000;
    while(clients.some(c=>!c.online||c.room.members.length!==clients.length||!c.warParty())){
      assert.ok(Date.now()<deadline,"all party members should be online");
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    return client;
  }
  async function queue(client,patch={}){
    const ws=new LocalSocket(url.replace("http:","ws:")+"/guild-war/socket");
    const packets=on(ws,"message");
    await once(ws,"open");
    const send=data=>ws.send(JSON.stringify({v:WAR_PROTOCOL,start:0,...data}));
    send({t:"party",party:{...client.warParty(),...patch}});
    return {
      read:async()=>JSON.parse((await packets.next()).value[0].toString()),
      join(member,kit=build()){
        const token=randomUUID();passes.set(token,member);
        send({t:"join",token,guild:"forged",profile:hero,build:kit});
      },
      close:()=>ws.close(),
    };
  }
  const a=await add("甲方"),b=await add("乙方");
  assert.ok(!JSON.stringify(a.room).includes(b.warParty().key));
  assert.equal((await (await queue(a,{mid:b.me})).read()).error,"party");
  const stale=await queue(a);
  assert.equal((await stale.read()).t,"waiting");
  const c=await add("丙方");
  assert.equal((await stale.read()).error,"party");
  assert.equal((await (await queue(a,{mids:[a.me,b.me]})).read()).error,"party");
  const one=await queue(a);
  assert.equal((await one.read()).count,1);
  const two=await queue(b);
  assert.equal((await one.read()).count,2);
  two.close();
  assert.match((await one.read()).error,/^party/);
  const slow=await queue(c);
  assert.equal((await slow.read()).t,"waiting");
  clock+=120001;
  assert.equal((await slow.read()).error,"party_timeout");
  assert.equal(app.rooms.get(a.room.code).warWaiting,false);
  assert.equal(arena.roster().length,0);
  const attempt=async(last,kit)=>{
    const x=await queue(a);
    assert.equal((await x.read()).t,"waiting");
    const y=await queue(b);
    assert.equal((await x.read()).count,2);assert.equal((await y.read()).count,2);
    const z=await queue(c);
    for(const socket of [x,y,z])assert.equal((await socket.read()).t,"authorize");
    x.join(user("x","same"));y.join(user("y","same"));z.join(last,kit);
    return Promise.all([x.read(),y.read(),z.read()]);
  };
  for(const other of [user("z","different"),null]){
    assert.deepEqual((await attempt(other)).map(p=>p.error),Array(3).fill("party_guild"));
    assert.equal(arena.roster().length,0);
  }
  assert.deepEqual((await attempt(user("x","same"))).map(p=>p.error),Array(3).fill("party"));
  assert.deepEqual((await attempt(user("z","same"),{})).map(p=>p.error),["party_cancelled","party_cancelled","build"]);
  assert.equal(arena.rank().length,0);
  const welcomes=await attempt(user("z","same"));
  assert.ok(welcomes.every(p=>p.t==="welcome"&&p.spawn[1]>84*CELL&&p.spawn[2]===76.5*CELL));
  for(const welcome of welcomes){
    assert.equal(welcome.level,1);
    assert.equal(welcome.exp,0);
    assert.ok(Number.isSafeInteger(welcome.rollSeed));
    assert.deepEqual(welcome.picks,[]);
  }
  assert.equal(new Set(welcomes.map(p=>p.me)).size,3);
  assert.deepEqual(arena.rank().map(row=>row.id),["same"]);
  const waiting=await queue(b);
  assert.equal((await waiting.read()).t,"waiting");
  at=HOUR;
  assert.equal((await waiting.read()).error,"ended");
  assert.equal(arena.roster().length,0);
});

test("both sides including the last hitter return to preparation, with stale reconnects fenced out",{timeout:10000},async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {WebSocket}=await import("ws");
  const {randomUUID}=await import("node:crypto");
  const {on,once}=await import("node:events");
  let at=1;
  const arena=createGuildWar({now:()=>at,owner:team("home",0)});
  const users=new Map();
  const app=createPartyServer({guildWar:{arena,redeem:token=>users.get(token)}});
  const url=(await app.listen()).replace("http:","ws:")+"/guild-war/socket";
  t.after(()=>app.close());
  async function open(name,extra={}){
    const token=randomUUID(),ws=new WebSocket(url,{origin:"http://localhost:8214"});
    users.set(token,user(name));
    const stream=on(ws,"message",{signal:t.signal});
    const send=packet=>ws.send(JSON.stringify(packet));
    const read=async type=>{
      for(;;){
        const packet=JSON.parse((await stream.next()).value[0].toString());
        if(packet.t===type||packet.t==="error")return packet;
      }
    };
    await once(ws,"open");
    send({t:"join",v:WAR_PROTOCOL,start:0,profile:hero,build:build(),token,...extra});
    return {send,read,info:await read("welcome")};
  }
  const home=await open("home"),away=await open("away");
  assert.equal(home.info.t,"welcome");
  assert.equal(away.info.t,"welcome");
  for(let seq=1;seq<=47;seq++){
    at+=2000;
    arena.control(away.info.me,{t:"native",seq,life:1,hits:[[0,3000,0]]});
  }
  assert.equal(arena.status().metal,1000);
  at+=2000;
  away.send({t:"native",seq:48,life:1,hits:[[0,1000,0],[0,3000,1]]});
  for(const peer of [home,away]){
    const reset=await peer.read("restart");
    assert.equal(reset.t,"restart");
    assert.equal(reset.metalProtectedUntil,at+30000);
    assert.equal(reset.holder,"away");
    assert.equal(reset.epoch,1);
    assert.equal(reset.metal,METAL_HP);
    assert.ok(!("rollSeed" in reset||"picks" in reset));
  }
  assert.deepEqual(arena.roster(),[]);
  const stale=await open("home",{reconnect:true,epoch:0});
  assert.equal(stale.info.error,"restarted");
  assert.deepEqual(arena.roster(),[]);
  at+=20000;
  const again=await open("home");
  assert.equal(again.info.metalProtectedUntil-at,10000);
  assert.equal(again.info.level,1);
  assert.deepEqual(again.info.picks,[]);
  assert.equal((await again.read("frame")).metalProtectedUntil,at+10000);
});

test("live socket uses redeemed membership, rejects forged damage and closes with the old round's winner",async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {WebSocket}=await import("ws");
  const {randomUUID}=await import("node:crypto");
  const {once}=await import("node:events");
  let at=HOUR-350;
  const arena=createGuildWar({now:()=>at,owner:team("castle",0)});
  const secret=randomUUID();
  const server=createPartyServer({guildWar:{arena,redeem:token=>token===secret?user("seat","castle"):null}});
  const url=await server.listen();
  t.after(()=>server.close());
  function open(token,buildData){
    const ws=new WebSocket(url.replace("http:","ws:")+"/guild-war/socket",{origin:"http://localhost:8214"});
    ws.once("open",()=>ws.send(JSON.stringify({t:"join",v:WAR_PROTOCOL,token,guild:"fake",start:0,profile:hero,build:buildData})));
    return ws;
  }
  const read=async ws=>JSON.parse((await once(ws,"message"))[0].toString());
  const invalid=open(randomUUID(),build());
  assert.equal((await read(invalid)).error,"membership");
  const bad=open(secret,{...build(),cards:[4146,4146]});
  assert.equal((await read(bad)).error,"build");
  const spoof=open(secret,build());
  const info=await read(spoof);
  assert.equal(info.rows.length,1);
  assert.equal(info.rows[0].name,"castle");
  assert.ok(!JSON.stringify(info).includes(secret));
  spoof.send(JSON.stringify({t:"damage",amount:1e15}));
  await once(spoof,"close");
  assert.equal(arena.status().metal,METAL_HP);
  const player=open(secret,build());
  const welcome=await read(player);
  assert.equal(info.me,welcome.me);
  const result=new Promise((resolve,reject)=>{
    player.on("message",data=>{
      const msg=JSON.parse(data);
      if(msg.t==="result")resolve(msg);
    });
    player.on("close",()=>reject(Error("No result")));
  });
  at=HOUR;
  const done=await result;
  assert.equal(done.winner.id,"castle");
  assert.equal(done.rows[0].openingOwner,true);
  assert.equal(done.rows[0].captures,1);
  const next=await (await fetch(url+"/guild-war")).json();
  assert.equal(next.start,HOUR);
  assert.equal(next.previous.winner.id,"castle");
  assert.equal(next.rows[0].captures,1);
});

test("native skill and support forwarding is bound to the locked selection and actual guild",()=>{
  const arena=createGuildWar({now:()=>13000,random:()=>0});
  const kit={...freshBuild("acolyte"),skills:["heal","holy_light","ruwach","blessing"]};
  const {id}=arena.join(user("priest","a"),{...hero,look:{job:"acolyte",gender:"f"}},kit,0);
  const skills=[["holy_light",1,null],["meteor_storm",1,null]];
  const support=[{src:"heal",heal:65,guild:"b"},{src:"sanctuary",heal:50}];
  const frame={t:"native",seq:1,life:1,casts:skills,support};
  arena.control(id,frame);
  arena.control(id,frame);
  const events=arena.tick().events;
  assert.deepEqual(events.filter(e=>e.kind==="cast").map(e=>e.cast),[skills[0]]);
  const buffs=events.filter(e=>e.kind==="support");
  assert.equal(buffs.length,1);
  assert.equal(buffs[0].guild,"a");
  assert.deepEqual(buffs[0].effect,{src:"heal",heal:65});
});
