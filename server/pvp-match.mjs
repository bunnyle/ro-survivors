import {PVP_SECONDS,PVP_DELAY_MS,PVP_ELIMINATION_DELAY_MS,PVP_CHEST_SECONDS,PVP_TIMED_CHEST_LIMIT,validPvpMonster,forwardedPvpMonster,pvpWinner} from "../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js";

// Captains own combat. This service owns the clock, delivery journal and final score.
export function createPvpMatch(room,{now,send,broadcast,live}) {
  const teams=[0,1].map(team=>({team,kills:0,lastNid:0,seen:new Set(),players:new Map(),reported:false,waves:[],nextWave:1,chests:[]}));
  const members=[...room.members.values()];
  for(const m of members)teams[m.team].players.set(m.mid,{mid:m.mid,hp:0,mhp:1,down:false});
  let loadingAt=now();
  let startAt=null,result=null,cancelled=null,lastBroadcast=-Infinity,eliminationAt=null,nextChest=1;
  const locked=()=>startAt!==null&&now()>=startAt;
  const view=()=>({startAt,serverNow:now(),duration:PVP_SECONDS,result,cancelled,preparing:members.filter(m=>m.preparing).map(m=>m.mid),teams:teams.map(t=>({team:t.team,kills:t.kills,lastNid:t.lastNid,
    survivors:[...t.players.values()].filter(p=>!p.down&&p.hp>0&&live(room.members.get(p.mid))).length,
    players:[...t.players.values()].map(p=>({...p,online:live(room.members.get(p.mid))})),
    waves:t.waves.map(w=>({id:w.id,dueAt:w.dueAt,count:w.monsters.length})),chests:t.chests.map(c=>c.id)}))});
  function publish(){broadcast(room,{t:"pvp",d:view()});lastBroadcast=now();}
  function settle(reason){
    if(result||cancelled)return;
    // An alive opponent briefly disconnected when the last enemy falls is
    // still a survivor; disconnects themselves never trigger elimination.
    const scores=reason==="elimination"?teams.map(t=>({survivors:[...t.players.values()].filter(p=>!p.down&&p.hp>0).length,kills:t.kills})):view().teams.map(t=>({survivors:t.survivors,kills:t.kills}));
    result={winner:pvpWinner(scores),teams:scores,...reason?{reason}:{}};room.phase="finished";publish();
  }
  function tick(){
    if(result||cancelled)return;
    if(!locked()&&members.some(m=>m.preparing&&m.editing&&live(m)))loadingAt=now();
    if(startAt===null&&(now()-loadingAt>=120000||members.some(m=>!room.members.has(m.mid)))){
      cancelled="有玩家未完成載入或已離開，這場 PVP 已取消。請返回南門重新組隊。";
      room.phase="finished";publish();return;
    }
    if(startAt===null&&members.every(m=>m.running&&live(m)&&!m.preparing)){startAt=now()+PVP_DELAY_MS;publish();}
    if(startAt!==null&&now()>=startAt+PVP_SECONDS*1000){settle();return;}
    if(locked()&&teams.every(t=>t.reported)&&teams.some(t=>[...t.players.values()].every(p=>p.down))){
      // Allow both captains' last HP/kill reports to arrive in the same window.
      eliminationAt??=now()+PVP_ELIMINATION_DELAY_MS;
      if(now()>=eliminationAt){settle("elimination");return;}
    }
    if(locked()){
      const due=Math.min(PVP_TIMED_CHEST_LIMIT,Math.floor((now()-startAt)/(PVP_CHEST_SECONDS*1000)));
      while(nextChest<=due){for(const t of teams)t.chests.push({id:nextChest});nextChest++;}
    }
    if(now()-lastBroadcast>=1000)publish();
    for(const t of teams){
      const host=room.members.get(room.hosts[t.team]);
      if(host?.running&&live(host))for(const w of t.waves)if(now()>=w.dueAt&&now()-(w.sentAt??-Infinity)>=1000){
        send(host,{t:"pvpWave",d:{id:w.id,monsters:w.monsters}});w.sentAt=now();
      }
      if(host?.running&&live(host))for(const chest of t.chests)if(now()-(chest.sentAt??-Infinity)>=1000){
        send(host,{t:"pvpChest",d:{id:chest.id}});chest.sentAt=now();
      }
    }
  }
  function handle(member,packet){
    tick();
    if(result||cancelled)return;
    const t=teams[member.team];
    if(member.mid!==room.hosts[member.team]||!member.running)return send(member,{t:"error",error:"host_only"});
    if(packet.t==="pvpAck"){
      t.waves=t.waves.filter(w=>w.id!==packet.id);return;
    }
    if(packet.t==="pvpChestAck"){
      if(Number.isSafeInteger(packet.id))t.chests=t.chests.filter(c=>c.id!==packet.id);return;
    }
    if(startAt===null||now()<startAt)return;
    if(packet.t==="pvpState"){
      if(!Array.isArray(packet.players)||packet.players.length!==t.players.size)return;
      const ids=new Set();
      for(const p of packet.players){
        if(!p||ids.has(p.mid)||!t.players.has(p.mid)||![p.hp,p.mhp].every(n=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=1e12)||p.mhp<1||typeof p.down!=="boolean")return;
        ids.add(p.mid);
      }
      for(const p of packet.players){const prev=t.players.get(p.mid);t.players.set(p.mid,{mid:p.mid,hp:prev.down||p.down?0:Math.min(p.hp,p.mhp),mhp:p.mhp,down:prev.down||p.down});}
      t.reported=true;tick();
    }else if(packet.t==="pvpKills"){
      if(!Array.isArray(packet.kills)||packet.kills.length>256)return;
      // Validate the whole batch before recording any kills.
      if(!packet.kills.every(k=>Number.isSafeInteger(k?.nid)&&k.nid>0&&validPvpMonster(k.monster)))return;
      const accepted=[];
      for(const k of packet.kills){
        if(t.seen.has(k.nid))continue;
        t.seen.add(k.nid);t.lastNid=Math.max(t.lastNid,k.nid);t.kills++;
        accepted.push(forwardedPvpMonster(k.monster));
      }
      for(const peer of room.members.values())if(peer.team===member.team)send(peer,{t:"pvpKillsAck",ids:packet.kills.map(k=>k.nid)});
      if(accepted.length){const target=teams[1-member.team];target.waves.push({id:target.nextWave++,dueAt:now()+PVP_DELAY_MS,monsters:accepted});publish();}
    }
  }
  function welcome(member){
    send(member,{t:"pvp",d:view()});
    if(member.mid===room.hosts[member.team])for(const w of teams[member.team].waves)delete w.sentAt;
    if(member.mid===room.hosts[member.team])for(const chest of teams[member.team].chests)delete chest.sentAt;
  }
  function prepare(member,preparing,editing=preparing){
    if(result||cancelled||locked())return false;
    member.preparing=preparing;member.editing=preparing&&editing;
    if(preparing){startAt=null;loadingAt=now();}
    publish();return true;
  }
  return {view,tick,handle,welcome,publish,prepare};
}
