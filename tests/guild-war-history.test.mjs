import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {createGuildWar, newRound, standings} from "../server/guild-war.mjs";
import {createGuildWarHistory} from "../server/guild-war-history.mjs";
import {createPartyServer} from "../server/party-server.mjs";
import {warNoticeText} from "../ro-survivors-frontend-2026-12-02/standalone-town-war-news.js";
import {HOUR,METAL_HP} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";

const guild=(id,name=id,emblem=0)=>({id,name,emblem});
const home=guild("private-home","原城",1),first=guild("private-first","先鋒",5),last=guild("private-last","後衛",10);
const row=(g,captures,kills,reached)=>({...g,captures,kills,reached});
const tied=[row(home,1,0,0),row(first,1,0,1),row(last,1,0,2)];
function journal(t){
  const dir=mkdtempSync(join(tmpdir(),"war-history-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,"guild-war.json");
}

test("only the last defender gets five points on settlement; never re-score archived decisions",t=>{
  const file=journal(t);
  const previous={start:0,end:HOUR,winner:home,rows:tied.map((r,i)=>({...r,openingOwner:i===0,score:1}))};
  const round={...newRound(HOUR,home,previous),rows:tied,sequence:2,holder:last.id};
  writeFileSync(file,JSON.stringify({v:3,maxMetal:METAL_HP,round,seats:[],serial:0}));
  let at=HOUR+10;
  let arena=createGuildWar({file,now:()=>at});
  const posted=[];
  arena.subscribe(value=>posted.push(value));
  assert.equal(arena.history.list().total,1);
  assert.equal(arena.history.detail(0).winner.name,home.name);
  assert.equal(arena.status().holdPoints,5);
  assert.ok(arena.rank().every(r=>r.score===1 && r.holdBonus===undefined));
  assert.equal(arena.history.detail(HOUR),null);
  at=HOUR*2;
  const result=arena.status().previous;
  assert.equal(result.winner.id,last.id);
  assert.equal(posted[0].guild,last.name);
  assert.equal(posted[0].score,6);
  assert.equal(posted[0].holdBonus,5);
  const detail=arena.history.detail(HOUR);
  assert.deepEqual(detail.rows.map(r=>[r.captures,r.holdBonus,r.score]),[[1,5,6],[1,0,1],[1,0,1]]);
  assert.deepEqual(detail.rows.map(r=>[r.name,r.captures,r.kills,r.winner,r.openingOwner]),[
    [last.name,1,0,true,false],[home.name,1,0,false,true],[first.name,1,0,false,false],
  ]);
  assert.equal(arena.status().owner.id,last.id);
  assert.equal(arena.status().rows[0].score,1);
  arena.close();
  arena=createGuildWar({file,now:()=>at});
  assert.deepEqual(arena.history.detail(HOUR),detail);
  assert.equal(arena.history.list().total,2);
  assert.equal(arena.history.detail(0).rows[0].winner,true);
  assert.equal(arena.history.detail(0).rows[0].holdBonus,undefined);
  at+=HOUR;
  assert.equal(arena.status().previous.winner.id,last.id);
  assert.equal(arena.status().previous.rows[0].score,6,"uncontested defense includes opening credit");
  assert.equal(arena.status().previous.rows[0].captures,1);
  assert.equal(arena.history.detail(2*HOUR).rows[0].holdBonus,5);
  assert.equal(arena.history.list().total,3);
  arena.close();
});

test("two captures plus five points, preserved tie order, and no automatic win for the last holder",()=>{
  const order=(rows,original,holder)=>standings(rows,original,holder)[0].id;
  const defenders=row(last,2,9,14);
  const ranked=standings([row(home,6,2,10),defenders],home.id,last.id);
  assert.deepEqual([ranked[0].id,ranked[0].captures,ranked[0].holdBonus,ranked[0].score],[last.id,2,5,7]);
  assert.equal(defenders.captures,2);
  assert.equal(order([row(home,7,0,12),defenders],home.id,last.id),home.id);
  assert.equal(order([row(first,8,0,13),defenders],null,last.id),first.id);
  assert.equal(order([row(first,7,8,13),defenders],null,last.id),last.id);
  assert.equal(order([row(first,7,9,13),defenders],null,last.id),first.id);
  assert.ok(standings(tied.slice(1),null,null).every(r=>r.holdBonus===0));
});

test("the last defender keeps its five points even if another guild wins",t=>{
  const file=journal(t);
  // Seven attacks on the castle held at the start, with a last-minute
  // counterattack by a third guild. The defending bonus cannot erase a six-point lead.
  const round={...newRound(0,home),holder:last.id,sequence:15,
    rows:[row(home,8,1,14),row(first,6,0,11),row(last,2,0,15)]};
  writeFileSync(file,JSON.stringify({v:3,maxMetal:METAL_HP,round,seats:[],serial:0}));
  const arena=createGuildWar({file,now:()=>HOUR});
  const events=[];
  arena.subscribe(event=>events.push(event));
  const done=arena.status().previous;
  assert.equal(done.winner.id,home.id);
  assert.deepEqual(done.rows.map(r=>[r.captures,r.holdBonus,r.score]),[[8,0,8],[2,5,7],[6,0,6]]);
  const {rows}=arena.history.detail(0);
  assert.deepEqual(rows.map(r=>[r.name,r.winner,r.holdBonus,r.score]),[
    [home.name,true,0,8],[last.name,false,5,7],[first.name,false,0,6],
  ]);
  assert.match(warNoticeText(events[0]).detail,/結算 8 分 · 後衛 守城 \+5/);
  assert.equal(arena.status().rows[0].score,1);
  assert.equal(events.length,1);
  arena.close();
});

test("the archive is immutable, atomic, paginated, and preserves empty rounds",()=>{
  const db=createGuildWarHistory();
  try{
    const match={start:HOUR,end:HOUR*2,rows:tied,winner:home};
    assert.throws(()=>db.archive({...match,rows:[tied[0],{...tied[1],kills:-1}]}));
    assert.equal(db.list().total,0);
    assert.ok(db.archive(match));
    assert.equal(db.archive({...match,winner:last}),false);
    assert.equal(db.detail(HOUR).winner.name,home.name);
    assert.equal(db.detail(HOUR,1,2).rows[0].place,3);
    assert.ok(db.archive({start:0,end:HOUR,rows:[],winner:null}));
    assert.deepEqual(db.list(1,1).rounds,[{start:0,end:HOUR,guilds:0,winner:null}]);
    assert.deepEqual(db.detail(0).rows,[]);
    assert.deepEqual(db.list(1,2).rounds,[]);
  }finally{db.close();}
});

test("backfill uses only previous, supports both old score and new capture counts, never imports seats",t=>{
  const file=journal(t),source=file+".before";
  const previous={start:0,end:HOUR,winner:home,rows:[
    {...row(home,5,7,10),bonus:1,score:6},{...row(first,6,2,11),bonus:0,score:6},
  ]};
  writeFileSync(source,JSON.stringify({previous,rows:[{name:"unsettled"}],seats:["private-seat"]}));
  execFileSync(process.execPath,["scripts/import-guild-war-history.mjs",file,source,source],{stdio:"pipe"});
  const db=createGuildWarHistory(file);
  assert.equal(db.list().total,1);
  assert.deepEqual(db.detail(0).rows.map(r=>[r.name,r.captures,r.kills]),[[home.name,6,7],[first.name,6,2]]);
  assert.doesNotMatch(JSON.stringify(db.detail(0)),/private-|unsettled/);
  db.close();
});

test("public history routes expose completed results only, including on a boundary read",async t=>{
  let at=0;
  const arena=createGuildWar({owner:home,now:()=>at});
  const app=createPartyServer({guildWar:{arena,redeem:()=>null},allowLocal:false,origins:["https://game.example"]});
  const url=await app.listen()+"/guild-war/";
  t.after(()=>app.close());
  const get=path=>fetch(url+path);
  assert.equal((await (await get("history")).json()).total,0);
  at=HOUR;
  const res=await get("history?limit=1&offset=0");
  assert.equal(res.status,200);
  assert.equal((await res.json()).rounds[0].winner.name,home.name);
  assert.equal((await (await get("history/0")).json()).rows[0].captures,1);
  for(const suffix of ["?limit=101","?limit=0","?offset=-1","?limit=1.2","?offset=notanumber"]){
    assert.equal((await get("history"+suffix)).status,400);
  }
  for(const path of ["history/"+HOUR,"history/not-an-id","history/0/extra","guild-war.json","history.sqlite"]){
    assert.equal((await get(path)).status,404);
  }
  assert.equal((await fetch(url+"history",{method:"POST"})).status,404);
  const page=await get("records");
  assert.match(page.headers.get("content-security-policy"),/frame-ancestors 'none'/);
  assert.match(await page.text(),/公會戰歷史戰績/);
  const origin="https://"+new URL(url).host;
  for(const path of ["history.js","history.css","emblem.js"]){
    const asset=url+"standalone-guild-war-"+path;
    assert.equal((await fetch(asset,{headers:{origin}})).status,200);
    assert.equal((await fetch(asset,{headers:{origin:origin+".other.example"}})).status,403);
  }
  assert.equal((await fetch(url+"history",{headers:{origin}})).status,200);
  assert.equal((await fetch(new URL("/health",url),{headers:{origin}})).status,403);
  assert.equal((await fetch(url+"history",{method:"POST",headers:{origin}})).status,403);
});
