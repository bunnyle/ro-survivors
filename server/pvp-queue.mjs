import {randomUUID} from 'node:crypto';
import {PVP_TEAM_SIZES,PVP_CAPABILITY} from '../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js';

const supports = member => Array.isArray(member.capabilities)&&member.capabilities.includes('pvp-character-v1')&&member.capabilities.includes('pvp-quick-v1')&&member.capabilities.includes(PVP_CAPABILITY);
// Each waiting party keeps its own room. Whole parties move only after both
// teams are complete, so cancelling a search never breaks up a premade duo.
export function createPvpQueue({rooms,now,live,announce,createMatch}) {
  function enqueue(room,member,teamSize,{initial=false}={}) {
    if(room.phase!=='lobby')return 'started';
    if(member.mid!==room.leader)return 'leader_only';
    if(!PVP_TEAM_SIZES.includes(teamSize))return 'bad_request';
    if(room.members.size>teamSize)return 'quick_party_size';
    if(room.mode==='pvp'&&room.members.size>1&&new Set([...room.members.values()].map(m=>m.team)).size>1)return 'quick_same_team';
    if(room.version!==2||[...room.members.values()].some(m=>!supports(m)))return 'quick_upgrade_required';
    if(!initial&&[...room.members.values()].some(m=>!live(m)))return 'quick_not_ready';
    if(room.quickQueue?.teamSize===teamSize)return null;
    room.quickQueue={id:randomUUID(),teamSize,at:now()};
    for(const m of room.members.values())m.ready=false;
    announce(room);match();return null;
  }
  function cancel(room) {
    if(room.phase!=='lobby'||!room.quickQueue)return false;
    delete room.quickQueue;
    for(const m of room.members.values())m.ready=false;
    announce(room);return true;
  }
  function find(teamSize) {
    const groups=[...rooms.values()].filter(r=>r.phase==='lobby'&&r.quickQueue?.teamSize===teamSize&&r.members.size>0&&r.members.size<=teamSize&&[...r.members.values()].every(m=>m.ready&&live(m)&&supports(m)))
      .sort((a,b)=>a.quickQueue.at-b.quickQueue.at).slice(0,64);
    const sides=groups.filter(r=>r.members.size===teamSize).map(r=>[r]);
    if(teamSize===2){
      const solos=groups.filter(r=>r.members.size===1);
      for(let i=0;i<solos.length;i++)for(let j=i+1;j<solos.length;j++)sides.push([solos[i],solos[j]]);
    }
    sides.sort((a,b)=>Math.min(...a.map(r=>r.quickQueue.at))-Math.min(...b.map(r=>r.quickQueue.at)));
    for(let i=0;i<sides.length;i++)for(let j=i+1;j<sides.length;j++)if(sides[i].every(r=>!sides[j].includes(r)))return [sides[i],sides[j]];
    return null;
  }
  function match() {
    for(const teamSize of PVP_TEAM_SIZES){
      let sides;
      while((sides=find(teamSize)))createMatch(sides,teamSize);
    }
  }
  return {enqueue,cancel,match};
}
