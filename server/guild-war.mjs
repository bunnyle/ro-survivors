// The native engine reports movement and hits, as in cooperative battles.
// Only this ledger resolves HP, eliminations, ownership and the hourly winner.
import {existsSync,readFileSync,writeFileSync,renameSync} from "node:fs";
import {randomInt} from "node:crypto";
import {CENTER,HOUR,METAL_HP,METAL_PROTECTION_MS,PVP_RATIO,RESPAWN,CELL,HALL,WAR_MAP,WAR_PROTOCOL,WAR_MONSTERS,WAR_WEAPONS,warAppearance,warBuild,warStats,
  freshBuild,gearOptions,skillFits,equipWeapon,warSkillSelection,warXpNext,guaranteedChests,chestLimit}
  from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {PARTY_LIMIT,validatePartyProfile} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

import {validDuelCast} from "../ro-survivors-frontend-2026-12-02/standalone-duel-protocol.js";
import {createGuildWarHistory} from "./guild-war-history.mjs";

// Same mask as the native map. The server never accepts a location in the
// disconnected city portion of the castle story or inside an obstacle.
const mapRoot=new URL("../ro-survivors-frontend-2026-12-02/assets/maps/"+WAR_MAP+"/",import.meta.url);
const walk=readFileSync(new URL("walk.bin",mapRoot));
const walkWidth=344;
export function allowedPoint(x,y) {
  return x>=HALL.x0 && x<=HALL.x1 && y>=HALL.y0 && y<=HALL.y1 &&
    walk[Math.floor(y/CELL)*walkWidth+Math.floor(x/CELL)]===1;
}
function moved(unit,x,y,limit) {
  if(!Number.isFinite(x)||!Number.isFinite(y)||!allowedPoint(x,y))return false;
  const d=Math.hypot(x-unit.x,y-unit.y);
  if(d>limit)return false;
  for(let f=8;f<d;f+=8){
    if(!allowedPoint(unit.x+(x-unit.x)*f/d,unit.y+(y-unit.y)*f/d))return false;
  }
  unit.x=x;unit.y=y;
  return true;
}
// In the south wings the foreground roof starts hiding players at row 78.
// Row 76 keeps the whole party and their HP bars visible in both corners.
const corners=[[53,18],[86,18],[53,76],[86,76]];
const gates=[[70,32],[70,63],[55,35],[85,35],[64,37],[76,37]].map(([x,y])=>({x:(x+.5)*CELL,y:(y+.5)*CELL}));
const kinds=Object.keys(WAR_MONSTERS);
// A previous deployment allowed unlearned skills. Keep the seat, point
// allocation and HP ratio. Only replace slots invalidated by the new rules.
function migrateSeat(p){
  const {job,gender}=p.look, old=p.build, next=freshBuild(job);
  next.skills=old.skills;
  next.talents=old.talents??{};
  next.spec=old.spec??null;
  next.cards=old.cards;
  const weapons=gearOptions(job,"weapon",gender);
  const preferred=[old.gear.weapon,next.gear.weapon,...weapons].find(w=>
    weapons.includes(w)&&next.skills.every(id=>skillFits(id,w)));
  equipWeapon(next,preferred);
  for(const k of Object.keys(next.gear)){
    if(k!=="weapon"&&gearOptions(job,k,gender).includes(old.gear[k]))next.gear[k]=old.gear[k];
  }
  next.skills=warSkillSelection(job,next,gender).chosen;
  p.build=warBuild(job,next,gender);
  if(!p.build)throw Error("Invalid guild war seat");
  p.stats=warStats(job,p.build);
  p.hp=p.hp/p.mhp*p.stats.mhp;
  p.mhp=p.stats.mhp;
}
const pose=a=>[a.id,a.x,a.y,Math.ceil(a.hp),a.face,a.respawn||0,a.life||0,a.attack||0,a.ready?1:0];
const MAX_HIT=3000;
const FINAL_HOLD_POINTS=5;

function captureFields(captures, openingOwner, holdBonus) {
  return {captures, openingOwner, score:captures+(holdBonus??0),
    ...(holdBonus===undefined?{}:{holdBonus})};
}

// Supply a holder only at the cutoff. The bonus belongs to the settled
// standings, never the live ledger, capture sequence or next opening count.
export function standings(rows,original,finalHolder) {
  return rows.map(row=>{
    const bonus=finalHolder===undefined ? undefined : row.id===finalHolder ? FINAL_HOLD_POINTS : 0;
    return {...row,...captureFields(row.captures,row.id===original,bonus)};
  }).sort((a,b)=>b.score-a.score || Number(b.openingOwner)-Number(a.openingOwner) ||
    b.kills-a.kills || a.reached-b.reached);
}

export function newRound(now,owner=null,previous=null) {
  const start=Math.floor(now/HOUR)*HOUR;
  // The opening credit is not a strike: the first real break still uses epoch 0.
  const rows=owner?[{...identity(owner),captures:1,kills:0,reached:0}]:[];
  return {start,end:start+HOUR,owner,holder:owner?.id??null,hp:METAL_HP,sequence:0,metalProtectedUntil:0,rows,previous,
    level:1,exp:0};
}

function migrateCaptureCounts(round) {
  // v1 saved the active round as raw breaks. Its previous result, however,
  // was already ranked and marks that round's original owner with bonus.
  const incumbent=round.rows.find(row=>row.id===round.owner?.id);
  if(incumbent)incumbent.captures++;
  if(round.previous){
    round.previous.rows=round.previous.rows.map(({bonus,score,...row})=>{
      return {...row,...captureFields(score ?? row.captures + Number(bonus===1),bonus===1)};
    });
  }
}

export function creditCapture(round,row,at) {
  if (round.holder===row.id || at<round.metalProtectedUntil) return false;
  row.captures++;
  row.reached=++round.sequence;
  round.holder=row.id;
  round.hp=METAL_HP;
  round.metalProtectedUntil=at+METAL_PROTECTION_MS;
  round.level=1;round.exp=0;
  return true;
}

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const living=p=>p.hp>0;
const identity=({id,name,emblem})=>({id,name,emblem});
export function createGuildWar({now=Date.now,random=Math.random,file=null,owner=null,log=()=>{}}={}) {
  let round=newRound(now(),owner),last=now(),lastSave=last,dirty=false,failed=false;
  let seats=new Map(),serial=0,revision=0,events=[],mobSerial=0,nextSpawn=0;
  const players=new Map(),monsters=new Map(),pending=new Map(),budgets=new Map();
  let host=null,nextReceipt=0;
  const eligible=p=>p?.ready&&!p.offline&&living(p)&&now()-p.lastPacket<=2200;
  if(file&&existsSync(file)){
    // Fail closed rather than silently replacing a corrupt impact ledger.
    const saved=JSON.parse(readFileSync(file,"utf8"));
    // Pre-v3 journals used 18,000 HP and did not store the maximum. Preserve
    // the fraction left in the active siege, even across repeated restarts.
    const savedMax=saved.v===3?saved.maxMetal:18000;
    if(![1,2,3].includes(saved.v)||!Array.isArray(saved.round?.rows)||saved.round.end!==saved.round.start+HOUR||
       !Number.isSafeInteger(savedMax)||!Number.isFinite(saved.round.hp)||
       !(saved.round.hp>0&&saved.round.hp<=savedMax))throw Error("Invalid guild war journal");
    round=saved.round;
    round.metalProtectedUntil??=0;
    round.level??=1;
    round.exp??=0;
    mobSerial=saved.mobSerial??0;
    if(!Number.isSafeInteger(round.metalProtectedUntil)||!Number.isSafeInteger(round.level)||round.level<1||!Number.isSafeInteger(round.exp)||
       round.exp<0||round.exp>=warXpNext(round.level)||!Number.isSafeInteger(mobSerial)||mobSerial<0)
      throw Error("Invalid guild war progress");
    if(savedMax!==METAL_HP){
      round.hp=round.hp/savedMax*METAL_HP;
      dirty=true;
    }
    if(saved.v===1){
      migrateCaptureCounts(round);
      dirty=true;
    }
    seats=new Map(saved.seats);
    serial=saved.serial;
    for(const p of seats.values()){
      if(!warBuild(p.look.job,p.build,p.look.gender)){
        migrateSeat(p);
        dirty=true;
      }
      p.ready=false;
      if(!p.waiting&&!allowedPoint(p.x,p.y))assignSpawnPoint(p);
    }
  }
  const history=createGuildWarHistory(file);
  let archivedStart;
  // Publish the journal first. A crash between the two writes is repaired
  // on startup using the exact settled result, never a re-ranked replay.
  function archivePrevious() {
    if(round.previous && archivedStart!==round.previous.start){
      history.archive(round.previous);
      archivedStart=round.previous.start;
    }
  }
  try { archivePrevious(); } catch(error) { history.close(); throw error; }
  function save() {
    if(file) {
      const body=JSON.stringify({v:3,maxMetal:METAL_HP,round,seats:[...seats],serial,mobSerial});
      writeFileSync(file+".tmp",body,{mode:0o600,flush:true});
      renameSync(file+".tmp",file);
    }
    archivePrevious();
    lastSave=now();
    dirty=failed=false;
  }
  function persist(){
    try{save();}catch(error){
      if(!failed)log("Guild war paused: "+error.message);
      failed=true;
    }
  }
  function record(kind,detail){
    // Monster kill credit now drives private progression, even on busy frames.
    if(events.length>=256&&!["capture","kill","revive","slain"].includes(kind))return;
    events.push({kind,...detail});
  }
  const rank=()=>standings(round.rows,round.owner?.id);
  // Publish at the scoring boundary. A status read can roll the round over
  // before the next socket tick, even with no fighters left in the room.
  const town = new Set();
  function subscribe(listener) {
    town.add(listener);
    return () => town.delete(listener);
  }
  function announce(kind, match, row) {
    if (failed || !town.size) return;
    const notice = {kind, start:match.start, sequence:match.sequence, guild:row?.name ?? null};
    if (row) Object.assign(notice, {
      emblem:row.emblem, kills:row.kills, ...captureFields(row.captures,row.id===match.owner?.id,row.holdBonus),
    });
    if(kind==="result" && match.holder && match.holder!==row?.id){
      const defender=match.rows.find(r=>r.id===match.holder);
      if(defender)notice.defender={name:defender.name,holdBonus:FINAL_HOLD_POINTS};
    }
    for (const send of town) send(notice);
  }
  function boundary(at) {
    if(failed){
      if(at-lastSave>1000){lastSave=at;persist();}
      if(failed)return;
    }
    if(at<round.end)return;
    // Count attacks that reached the server before the cutoff even when the
    // defense response is still in flight. Never apply these to the next round.
    for(const receipt of pending.values())resolveHit(receipt,receipt.amount,round.end-1);
    const rows=standings(round.rows,round.owner?.id,round.holder);
    const top=rows[0];
    // With a vacant castle and no captures, a unique kill lead breaks the
    // zero-capture tie. No guild reached a capture if everyone stayed at zero.
    const winner=top && (top.score>0 || top.kills>(rows[1]?.kills??0)) ? identity(top) : null;
    const finished=round;
    const result={start:round.start,end:round.end,winner,rows};
    round=newRound(at,winner,result);
    players.clear();monsters.clear();seats.clear();events=[];pending.clear();budgets.clear();host=null;
    revision++;serial=0;mobSerial=0;nextSpawn=0;last=at;
    persist();
    announce("result",finished,winner ? top : null);
  }
  function status() {
    const at=now();boundary(at);
    return {protocol:WAR_PROTOCOL,now:at,start:round.start,end:round.end,owner:round.owner,holder:round.holder,holdPoints:FINAL_HOLD_POINTS,
      epoch:round.sequence,metalProtectedUntil:round.metalProtectedUntil,metal:round.hp,maxMetal:METAL_HP,rows:rank(),previous:round.previous,paused:failed,
      level:round.level,exp:round.exp};
  }
  const drawCorner=()=>corners[Math.floor(random()*corners.length)];
  function assignSpawnPoint(p,[x,y]=drawCorner(),slot=0) {
    p.x=(x+.5+[0,-1,1][slot])*CELL;
    p.y=(y+.5)*CELL;
  }
  // A downed seat cannot move. Its last accepted position is also its
  // revival position, even if the player reconnects after the countdown.
  function beginLife(p,at) {
    p.hp=p.mhp;p.face=0;p.respawn=0;p.protect=at+2200;p.life=(p.life||0)+1;
    p.attack=0;p.lastMove=at;
    dirty=true;
  }
  function prepare({user,profile:rawProfile,build:loadout}) {
    const clean=validatePartyProfile(rawProfile);
    const job=clean?.look.promotion??clean?.look.job;
    const build=clean&&warBuild(job,loadout,clean.look.gender);
    if(!build)return {error:"build"};
    if(rawProfile.look.equip?.falcon===true)clean.look.equip.falcon=true;
    const look=warAppearance(job,clean.look,build.gear.weapon);
    const old=seats.get(user.seat);
    if(old&&old.guild!==user.guild)return {error:"switched"};
    if(old&&(old.look.job!==job||JSON.stringify(old.build)!==JSON.stringify(build)))return {error:"locked",build:old.build,job:old.look.job};
    return {user,clean,job,look,build,old};
  }
  function admit({user,clean,job,look,build,old},at,corner,slot) {
    let row=round.rows.find(r=>r.id===user.guild);
    if(!row){
      row={id:user.guild,name:user.name,emblem:user.emblem,captures:0,kills:0,reached:0};
      round.rows.push(row);
    }
    let p=old;
    if(!p||p.waiting) {
      const stats=warStats(job,build);
      p={id:old?.id??++serial,life:old?.life??0,name:clean.name,guild:user.guild,build,stats,mhp:stats.mhp,
        revive:stats.revives||0};
      beginLife(p,at);
      seats.set(user.seat,p);
    }
    if(corner)assignSpawnPoint(p,corner,slot);
    if(p.rollSeed===undefined){
      p.rollSeed=randomInt(0x100000000);
      p.picks=[];
      p.gems={};
      p.boxes={};
    }
    // A visit can refresh the display without resetting the locked kit or HP.
    p.look=look;
    p.skills=warSkillSelection(job,build,clean.look.gender).equipped;
    p.offline=0;p.ready=false;p.seq=0;p.lastPacket=at;p.lastMove=at;
    p.moveCredit=48;
    if(p.respawn && at>=p.respawn)beginLife(p,at);
    players.set(p.id,p);revision++;
    dirty=true;
    return {id:p.id,spawn:pose(p),profile:{name:p.name,look:p.look},rollSeed:p.rollSeed,picks:[...p.picks]};
  }
  // The client sends pickup IDs, never an XP amount. A monster can contribute
  // to the whole battlefield once, and only its credited killer can collect it.
  function collect(id,ids){
    const p=players.get(id);
    if(!p||p.offline||failed||now()>=round.end||!Array.isArray(ids)||ids.length>64)return false;
    for(const nid of ids){
      if(!Number.isSafeInteger(nid)||nid>=0||!Object.hasOwn(p.gems,nid))continue;
      round.exp+=p.gems[nid];
      delete p.gems[nid];
      dirty=true;
    }
    const before=round.level;
    while(round.exp>=warXpNext(round.level)){
      round.exp-=warXpNext(round.level);
      round.level++;
    }
    if(before!==round.level)persist();
    return !failed;
  }
  function pickChest(id,index,choice,box){
    const p=players.get(id);
    if(!p||p.offline||failed||now()>=round.end||!Number.isSafeInteger(index)||index<0||
       index>=chestLimit(round.level)||index>p.picks.length||!Number.isInteger(choice)||choice<0||choice>2)return null;
    if(index===p.picks.length){
      const paid=index>=guaranteedChests(round.level);
      if(paid&&(!Number.isSafeInteger(box)||!Object.hasOwn(p.boxes,box)))return null;
      if(Number.isSafeInteger(box))delete p.boxes[box];
      p.picks.push(choice);
      persist();
    }
    return failed?null:p.picks[index];
  }
  // A party has a single admission boundary. Validate every seat before
  // touching the roster, the ranking or anyone's hourly loadout lock.
  function joinParty(entries,start,reconnect=false){
    const at=now();boundary(at);
    if(failed)return {error:"unavailable"};
    if(start!==round.start)return {error:"ended"};
    if(!entries.length||entries.length>PARTY_LIMIT||
       new Set(entries.map(e=>e.user.seat)).size!==entries.length)return {error:"party"};
    if(entries.some(e=>!e.user.seat||!e.user.guild||e.user.guild!==entries[0].user.guild))
      return {error:"party_guild"};
    const seatsToJoin=entries.map(prepare);
    for(const [index,seat] of seatsToJoin.entries()){
      if(seat.error)return {...seat,index};
      if(entries.length>1&&seat.old?.respawn>at)return {error:"respawning"};
    }
    const old=seatsToJoin[0].old;
    if(reconnect&&(!old||old.waiting))return {error:"restarted"};
    const resume=entries.length===1&&old&&(reconnect||old.respawn);
    const corner=resume?null:drawCorner();
    // Persist every new roll sequence together before welcoming any member.
    const firstRoll=seatsToJoin.some(seat=>seat.old?.rollSeed===undefined);
    const joined=seatsToJoin.map((seat,i)=>admit(seat,at,corner,i));
    if(firstRoll)persist();
    return failed?{error:"unavailable"}:{joined};
  }
  function join(user,profile,build,start,reconnect=false){
    const result=joinParty([{user,profile,build}],start,reconnect);
    return result.joined?.[0]??result;
  }
  function leave(id){
    const p=players.get(id);
    if(!p)return;
    p.offline=now()+5000;
  }
  function spawn(at) {
    if(at<nextSpawn||monsters.size>=Math.min(45,6+players.size*2))return;
    nextSpawn=at+850;
    const id=++mobSerial,kind=kinds[(id-1)%kinds.length],def=WAR_MONSTERS[kind];
    const gate=gates[(id+Math.floor(random()*gates.length))%gates.length];
    const elite=id%9===0;
    const mhp=elite?def.hp*2:def.hp;
    monsters.set(-id,{id:-id,kind,...gate,hp:mhp,mhp,elite,face:0,next:at+500,attack:0});
    revision++;
  }
  function resolveHit(receipt,damage,at){
    if(!pending.delete(receipt.id))return;
    const target=players.get(receipt.to);
    if(!target||!living(target)||target.life!==receipt.life)return;
    if(receipt.from>0)record("impact",{from:receipt.from,to:receipt.to,amount:Math.min(target.hp,damage)});
    target.hp=Math.max(0,target.hp-damage);
    if(target.hp===0){
      if(target.revive>0){
        target.revive--;target.hp=target.mhp;target.protect=at+1000;
        target.life++;
        record("revive",{to:target.id});
      }else{
        target.respawn=at+RESPAWN;
        if(receipt.guild){
          round.rows.find(r=>r.id===receipt.guild).kills++;
          record("kill",{by:receipt.name,victim:target.name});
        }
      }
      persist();
    }
    dirty=true;
  }
  function hurt(from,target,damage,at){
    if(!target?.ready || !living(target) || target.protect>at || target.guild===from.guild)return;
    const amount=from.id>0?damage*PVP_RATIO:damage;
    const hit={id:++nextReceipt,from:from.id,to:target.id,life:target.life,amount,until:at+900,
      guild:from.guild,name:from.name};
    pending.set(hit.id,hit);
    record("hurt",{id:hit.id,from:from.id,to:hit.to,amount,life:hit.life});
  }
  // Clients resolve evasion, armor, immunity, shields and card reactions via
  // hurtPlayer. Missing receipts spend the original hit, never skip it.
  function settle(at){
    for(const hit of pending.values())if(at>=hit.until)resolveHit(hit,hit.amount,at);
  }
  function restartBattle(){
    // Keep the hourly identity and build locks, never the previous battle's
    // HP, death timer, drops, chest draws or pickup credits.
    for(const [key,{id,life,name,guild,look,build,stats,mhp}] of seats){
      seats.set(key,{id,life,name,guild,look,build,stats,mhp,hp:mhp,waiting:true});
    }
    players.clear();monsters.clear();pending.clear();budgets.clear();
    host=null;nextSpawn=0;events=[];revision++;
  }
  function damage(p,hit,at){
    if(!Array.isArray(hit))return;
    const [id,amount,epoch,stun,slow]=hit;
    const target=id===0?CENTER:id>0?players.get(id):monsters.get(id);
    if(!target || !Number.isSafeInteger(id) || !Number.isFinite(amount)||amount<=0||amount>1000000 ||
       distance(p,target)>1450 || id===0&&(at<round.metalProtectedUntil||p.guild===round.holder||epoch!==round.sequence) ||
       id>0&&(target.guild===p.guild||target.life!==epoch||!living(target)))return;
    // Limit repeated reports across reconnects, separately per target so
    // real area hits on a crowd don't consume another target's allowance.
    const key=p.id+":"+id;
    const budget=budgets.get(key)??{at,credit:MAX_HIT};
    budget.credit=Math.min(MAX_HIT,budget.credit+Math.max(0,at-budget.at)*1.5);
    const dealt=Math.min(amount,budget.credit);
    budgets.set(key,{at,credit:budget.credit-dealt});
    if(!dealt)return;
    p.protect=0;dirty=true;
    if(id===0){
      round.hp=Math.max(0,round.hp-dealt);
      if(round.hp===0){
        const row=round.rows.find(r=>r.id===p.guild);
        creditCapture(round,row,at);
        restartBattle();
        record("capture",{guild:row.name,by:p.name,captures:row.captures});
        persist();
        announce("capture",round,row);
      }
    }else if(id>0){
      hurt(p,target,dealt,at);
    }else{
      target.hp=Math.max(0,target.hp-dealt);
      if(!target.hp){
        monsters.delete(id);revision++;
        p.gems[id]=WAR_MONSTERS[target.kind].exp*(target.elite?5:1);
        const chest=target.elite||random()<.0025;
        if(chest)p.boxes[id]=true;
        record("slain",{id,by:p.id,...chest?{chest:true}:{}});
        p.hp=Math.min(p.mhp,p.hp+35*(1+(p.stats.potionMult||0)));
      }
    }
    if(id && (stun>0||slow>0)&&Number.isFinite(stun)&&Number.isFinite(slow))
      record("control",{to:id,stun:clamp(stun,0,1),slow:clamp(slow,0,2)});
  }
  function hostReport(list,at){
    if(!Array.isArray(list)||list.length>45)return;
    for(const row of list){
      if(!Array.isArray(row))continue;
      const [id,x,y,face,victim]=row, mob=monsters.get(id);
      if(!mob || !moved(mob,x,y,120))continue;
      if(Number.isInteger(face))mob.face=face&7;
      const target=players.get(victim), def=WAR_MONSTERS[mob.kind];
      if(!target || !target.ready || mob.next>at || distance(mob,target)>def.radius+90)continue;
      mob.next=at+1250;mob.attack=at;
      hurt(mob,target,def.damage*(mob.elite?1.5:1),at);
    }
  }
  function support(p,raw){
    const src=raw?.src;
    if(!p.skills.includes(src))return;
    const effect={src};
    if(src==="blessing" && Array.isArray(raw.buffs)){
      effect.buffs=raw.buffs.slice(0,4).filter(row=>Array.isArray(row)&&row.length===3&&
        ["blessing","castHaste","haste","regen"].includes(row[0])&&
        Number.isFinite(row[1])&&row[1]>=0&&row[1]<=1&&Number.isFinite(row[2])&&row[2]>0&&row[2]<=60);
    }else if(src==="potion_pitcher"){
      const potion=raw.potion;
      if(!potion||typeof potion.id!=="string"||potion.id.length!==36||
          players.get(potion.to)?.guild!==p.guild||!Number.isFinite(potion.amount)||!Number.isFinite(potion.regen))return;
      effect.potion={id:potion.id,to:potion.to,amount:clamp(potion.amount,0,500),regen:clamp(potion.regen,0,50)};
    }else if(["heal","sanctuary","aqua_benedicta","advanced_slim_pitcher"].includes(src)&&Number.isFinite(raw.heal)){
      effect.heal=clamp(raw.heal,0,500);
      if(src!=="heal"){
        if(!Array.isArray(raw.area)||raw.area.length!==3||!raw.area.every(Number.isFinite)||
            Math.hypot(raw.area[0]-p.x,raw.area[1]-p.y)>900||raw.area[2]<=0||raw.area[2]>520)return;
        // Slim Pitcher is centered on the caster, unlike a ground-targeted zone.
        effect.area=src==="advanced_slim_pitcher"?[p.x,p.y,raw.area[2]]:raw.area;
      }
    }else return;
    record("support",{from:p.id,guild:p.guild,effect,x:p.x,y:p.y});
  }
  function control(id,input){
    const p=players.get(id),at=now();
    if(!p||p.offline||at>=round.end||failed||input?.t!=="native"||
       !Number.isSafeInteger(input.seq)||input.seq<=p.seq||input.life!==p.life)return;
    p.seq=input.seq;
    if(!p.ready){
      p.ready=true;
      if(!p.entered){p.protect=at+2200;p.entered=true;}
      revision++;
    }
    p.lastPacket=at;
    settle(at);
    if(!living(p))return;
    p.moveCredit=Math.min(220,p.moveCredit+clamp(at-p.lastMove,0,500)*.55);p.lastMove=at;
    if(Number.isFinite(input.x)&&Number.isFinite(input.y)){
      const delta=Math.hypot(input.x-p.x,input.y-p.y);
      if(moved(p,input.x,input.y,p.moveCredit))p.moveCredit-=delta;
    }
    if(Number.isInteger(input.face))p.face=input.face&7;
    if(Array.isArray(input.receipts))for(const row of input.receipts.slice(0,64)){
      if(!Array.isArray(row))continue;
      const [key,value]=row, hit=pending.get(key);
      if(hit?.to===id&&Number.isFinite(value)&&value>=0&&value<=Math.ceil(hit.amount*1.2))
        resolveHit(hit,value,at);
    }
    if(!living(p))return;
    if(input.heal>0&&Number.isFinite(input.heal)){
      if(!p.healAt||at-p.healAt>=1000){p.healAt=at;p.healed=0;}
      const amount=Math.min(input.heal,Math.max(0,p.mhp*.35-p.healed),p.mhp-p.hp);
      p.healed+=amount;p.hp+=amount;
    }
    if(Array.isArray(input.casts))for(const cast of input.casts.slice(0,8)){
      if(!validDuelCast(cast))continue;
      const skill=cast[0].replace(/@bow$/,"");
      if(!p.skills.includes(skill)&&skill!==WAR_WEAPONS[p.build.gear.weapon].attack)continue;
      if(skill==="advanced_martyr")p.hp=Math.max(1,p.hp-p.mhp*.05);
      p.attack=at;
      record("cast",{from:id,cast});
    }
    if(Array.isArray(input.support))for(const effect of input.support.slice(0,8))support(p,effect);
    if(Array.isArray(input.hits))for(const hit of input.hits.slice(0,64)){
      damage(p,hit,at);
      if(!players.has(id))return;
    }
    if(id===host)hostReport(input.mobs,at);
    dirty=true;
  }
  function tick() {
    const at=now();
    boundary(at);
    if(!failed){
      settle(at);
      for(const p of players.values()){
        if(p.offline&&p.offline<=at){players.delete(p.id);revision++;continue;}
        if(p.respawn&&at>=p.respawn)beginLife(p,at);
      }
      if(!eligible(players.get(host)))host=[...players.values()].find(eligible)?.id??null;
      if(host)spawn(at);
      if(at-last>=5000){
        for(const [key,budget] of budgets)if(at-budget.at>5000)budgets.delete(key);
        last=at;
      }
      if(dirty&&at-lastSave>=5000)persist();
    }
    const updates=events;events=[];
    return {start:round.start,at,host,epoch:round.sequence,metalProtectedUntil:round.metalProtectedUntil,hp:round.hp,holder:round.holder,revision,events:updates,
      level:round.level,exp:round.exp,entities:[...players.values(),...monsters.values()].map(pose),paused:failed};
  }
  function roster(){
    return [...players.values(),...monsters.values()].map(p=>p.id>0?
      {id:p.id,name:p.name,guild:p.guild,look:p.look,mhp:p.mhp}:{id:p.id,kind:p.kind,mhp:p.mhp,elite:p.elite});
  }
  return {join,joinParty,leave,control,collect,pickChest,status,tick,save,roster,rank,subscribe,history,
    close(){try{save();}finally{history.close();}},
    get start(){return round.start;},get epoch(){return round.sequence;}};
}
