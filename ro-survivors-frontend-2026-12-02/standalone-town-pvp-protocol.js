const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const peer=value=>typeof value==="string"&&UUID.test(value);
const mid=value=>Number.isSafeInteger(value)&&value>=0&&value<=1000000;
export const PVP_CHALLENGE_MS=60000;
export const PVP_CHALLENGE_PENDING="ro-party.pvp-challenge-pending.v1";

export function validPvpParty(value){
  if(!value||!peer(value.id)||!mid(value.mid)||value.mid<1||!mid(value.leader)||value.leader<1||!Array.isArray(value.roster)||value.roster.length>3||!value.roster.length||!value.roster.every(n=>mid(n)&&n>0)||new Set(value.roster).size!==value.roster.length||!value.roster.includes(value.mid)||!value.roster.includes(value.leader)||value.mode!=="coop"||value.phase!=="lobby")return null;
  return {id:value.id,mid:value.mid,leader:value.leader,roster:[...value.roster],mode:"coop",phase:"lobby"};
}
export function challengeParty(room,me){
  return room&&validPvpParty({id:room.id,mid:me,leader:room.leader,roster:room.members.map(m=>m.mid),mode:room.mode??"coop",phase:room.phase});
}
export function validPvpChallenge(value){
  if(!value||!peer(value.inviteId)||typeof value.type!=="string")return null;
  const base={type:value.type,inviteId:value.inviteId};
  if(["pvp-request","pvp-team","pvp-stage"].includes(value.type)){
    const {size,teams,rooms,mids,expiresAt}=value;
    if(value.rules!==undefined&&!["character","duel"].includes(value.rules)||value.rules==="duel"&&size!==1)return null;
    if(![1,2].includes(size)||!Number.isSafeInteger(expiresAt)||!Array.isArray(teams)||teams.length!==2||!teams.every(t=>Array.isArray(t)&&t.length===size&&t.every(peer))||new Set(teams.flat()).size!==size*2||!Array.isArray(rooms)||rooms.length!==2||!rooms.every(r=>r===null||peer(r))||!Array.isArray(mids)||mids.length!==2||!mids.every(t=>Array.isArray(t)&&t.length===size&&t.every(mid)&&new Set(t).size===size)||size===2&&rooms.some(r=>!r)||rooms[0]&&rooms[0]===rooms[1]||rooms.some((room,i)=>room===null?size!==1||mids[i][0]!==0:mids[i].some(n=>n<1)))return null;
    const data={...base,...value.rules==="duel"?{rules:"duel"}:{},size,teams:teams.map(t=>[...t]),rooms:[...rooms],mids:mids.map(t=>[...t]),expiresAt};
    if(value.type==="pvp-stage"){
      if(typeof value.code!=="string"||!/^[A-HJ-NP-Z2-9]{6}$/.test(value.code)||!Number.isInteger(value.slot)||value.slot<1||value.slot>=size*2)return null;
      data.code=value.code;data.slot=value.slot;
    }
    return data;
  }
  if(value.type==="pvp-answer")return ["accepted","declined","busy","changed"].includes(value.status)?{...base,status:value.status}:null;
  if(value.type==="pvp-seated")return Number.isInteger(value.slot)&&value.slot>=1&&value.slot<4?{...base,slot:value.slot}:null;
  if(["pvp-armed","pvp-launch","pvp-launch-ack","pvp-cancel"].includes(value.type))return base;
  return null;
}
export const challengeIdentity=c=>JSON.stringify([c.inviteId,c.size,c.teams,c.rooms,c.mids,c.expiresAt,c.rules??"character"]);
