import {challengeParty,challengeIdentity,validPvpChallenge,PVP_CHALLENGE_MS} from "./standalone-town-pvp-protocol.js";

// Captains agree over the existing encrypted town inbox. Original co-op rooms
// stay connected until the unchanged battle server starts the private match.
export function createTownPvpChallenges({id,name,getNetwork,getParty,onChange=()=>{},notify=()=>{},now=Date.now,makeId=()=>crypto.randomUUID()}){
  let active=null,destroyed=false;
  const seen=new Set(),cooldowns=new Map();
  const state=()=>getParty()?.challengeState?.()??{room:null,me:null,blocked:true};
  function ownGroup(size){
    const p=state();if(p.blocked)return null;
    if(!p.room)return size===1?{room:null,mids:[0],peers:[id]}:null;
    const room=p.room,meta=challengeParty(room,p.me);
    if(!meta||room.quickQueue||room.members.length!==size||!room.members.every(m=>m.online))return null;
    const roster=[meta.leader,...meta.roster.filter(mid=>mid!==meta.leader)],members=roster.map(mid=>mid===p.me?{id}:(getNetwork()?.peers?.()??[]).find(peer=>peer.pvpChallenges&&peer.pvpParty?.id===meta.id&&peer.pvpParty.mid===mid));
    if(members.some(m=>!m))return null;
    return {room:room.id,mids:roster,peers:members.map(m=>m.id)};
  }
  function remoteGroup(peer,size){
    if(!peer?.pvpChallenges||peer.pvpBusy)return null;
    if(!peer.pvpParty)return size===1?{room:null,mids:[0],peers:[peer.id]}:null;
    const p=peer.pvpParty;if(p.roster.length!==size)return null;
    const roster=[p.leader,...p.roster.filter(mid=>mid!==p.leader)],members=roster.map(mid=>(getNetwork()?.peers?.()??[]).filter(other=>other.pvpChallenges&&!other.pvpBusy&&other.pvpParty?.id===p.id&&other.pvpParty.mid===mid));
    if(members.some(list=>list.length!==1))return null;
    return {room:p.id,mids:roster,peers:members.map(list=>list[0].id)};
  }
  const label=peerId=>peerId===id?name:getNetwork()?.peer(peerId)?.name??"已離線玩家";
  function emit(){onChange(active?{phase:active.phase,incoming:active.phase==="incoming",size:active.c.size,rules:active.c.rules??"character",teams:active.c.teams.map(t=>t.map(label)),canCancel:!["launching","starting"].includes(active.phase),expiresAt:active.deadline}:null);}
  function lock(value){getParty()?.lockChallenge(value);}
  const packet=(type,extra={})=>({type,inviteId:active.c.inviteId,...extra});
  async function send(to,data){try{const result=await getNetwork()?.sendParty(to,data);return result?.ok===true;}catch{return false;}}
  const wakeRetries=tx=>{for(const retry of tx.retries)retry.resolve();tx.retries.clear();};
  // Inbox ACKs can arrive after the authenticated reply or disappear when a
  // player leaves town for battle. Never roll back a newer handshake state.
  // Retry the same invitation within its existing deadline; receivers already
  // make every step idempotent. No extra wait is added to successful delivery.
  async function deliver(tx,to,data,confirmed=()=>false){
    while(active===tx){
      const ok=await send(to,data);
      if(active!==tx)return tx.committed;
      if(ok||confirmed())return true;
      await new Promise(resolve=>tx.retries.add({at:now()+1000,resolve}));
    }
    return tx.committed;
  }
  function current(c){
    const side=c.teams.findIndex(t=>t.includes(id)),group=ownGroup(c.size);
    return side>=0&&group&&group.room===c.rooms[side]&&JSON.stringify(group.peers)===JSON.stringify(c.teams[side])&&JSON.stringify(group.mids)===JSON.stringify(c.mids[side]);
  }
  function finish(message="",broadcast=true){
    const tx=active;if(!tx)return;
    if(tx.committed)return;
    active=null;wakeRetries(tx);tx.stage?.close();lock(false);emit();
    if(broadcast)for(const other of tx.c.teams.flat())if(other!==id)void send(other,{type:"pvp-cancel",inviteId:tx.c.inviteId});
    if(message)notify(message);
  }
  function make(c,phase){active={c,phase,deadline:c.expiresAt,armed:new Set([id]),seated:new Set(),launch:new Set(),retries:new Set(),stage:null,pending:false,committed:false};lock(true);emit();return active;}
  function eligibility(peerId,size,rules="character"){
    if(rules==="duel"&&!getNetwork()?.peer(peerId)?.pvpDuels)return "對方版本尚未支援決鬥，請對方更新遊戲。";
    if(destroyed||active)return "目前已有邀戰，請先完成或取消。";
    if(!getNetwork()?.online)return "南門連線中斷，請重新連線。";
    const group=ownGroup(size);
    if(!group||group.peers[0]!==id)return size===2?"2v2 請先組成兩人隊伍，並由隊長邀戰。":"1v1 請先離開多人隊伍。";
    if(group.peers.includes(peerId))return "不能邀請自己的隊伍對戰。";
    const other=remoteGroup(getNetwork().peer(peerId),size);
    if(!other)return size===2?"對方需是已連線、支援邀戰的兩人隊伍。":"對方需是未加入多人隊伍、支援邀戰的玩家。";
    if(other.peers.some(p=>group.peers.includes(p)))return "不能邀請自己的隊伍對戰。";
    return null;
  }
  async function request(peerId,size,rules="character"){
    const blocked=eligibility(peerId,size,rules);if(blocked){notify(blocked);return false;}
    if(now()-(cooldowns.get(peerId)??-Infinity)<10000){notify("已送過邀戰，請稍候再試。");return false;}
    const a=ownGroup(size),b=remoteGroup(getNetwork().peer(peerId),size);
    const names=[...a.peers,...b.peers].map(p=>label(p).toLocaleLowerCase());
    if(new Set(names).size!==names.length){notify("兩隊有同名角色，請先更換角色名稱後再邀戰。");return false;}
    const c={type:"pvp-request",inviteId:makeId(),...rules==="duel"?{rules}:{},size,teams:[a.peers,b.peers],rooms:[a.room,b.room],mids:[a.mids,b.mids],expiresAt:now()+PVP_CHALLENGE_MS};
    const tx=make(c,"waiting");seen.add(c.inviteId);cooldowns.set(peerId,now());if(cooldowns.size>500)cooldowns.delete(cooldowns.keys().next().value);
    const results=await Promise.all([deliver(tx,b.peers[0],c,()=>tx.accepted),...a.peers.slice(1).map(peer=>deliver(tx,peer,{...c,type:"pvp-team"},()=>tx.armed.has(peer)))]);
    if(active===tx&&results.some(ok=>!ok))finish("邀戰未能送達，原隊伍仍保留。請稍後再試。");
    return active===tx;
  }
  async function accept(){
    const tx=active;if(!tx||tx.phase!=="incoming")return;
    if(!current(tx.c)){finish("隊伍已改變，請重新邀戰。");return;}
    tx.phase="preparing";tx.deadline=now()+PVP_CHALLENGE_MS;emit();
    const ally=tx.c.teams[1].slice(1);
    if((await Promise.all(ally.map(peer=>deliver(tx,peer,{...tx.c,type:"pvp-team"})))).some(ok=>!ok)){if(active===tx)finish("隊友未能確認邀戰，原隊伍仍保留。");return;}
    if(active!==tx)return;
    const accepted=await deliver(tx,tx.c.teams[0][0],packet("pvp-answer",{status:"accepted"}),()=>tx.pending||!!tx.stage);
    if(active===tx&&!accepted)finish("未能確認接受邀戰，原隊伍仍保留。");
  }
  function decline(){const tx=active;if(!tx||tx.phase!=="incoming")return;void send(tx.c.teams[0][0],packet("pvp-answer",{status:"declined"}));finish("已拒絕邀戰。",false);}
  async function seat(tx,slot,code=null){
    if(active!==tx||tx.pending||tx.stage)return;
    if(!current(tx.c)){finish("隊伍已改變，邀戰取消。");return;}
    tx.pending=true;tx.phase="preparing";tx.deadline=now()+PVP_CHALLENGE_MS;emit();
    try{
      const stage=await getParty().stageChallenge({code,teamSize:tx.c.size,rules:tx.c.rules??"character",
        onRoom:()=>{if(active===tx)void progress(tx);},
        onStart:()=>{if(active===tx){tx.committed=true;active=null;wakeRetries(tx);emit();}},
        onError:()=>{if(active===tx)finish("對戰房準備失敗，原隊伍仍保留。請重新邀戰。");},
      });
      if(active!==tx){if(!tx.committed)stage?.close();return;}
      tx.stage=stage;tx.slot=slot;tx.pending=false;
      if(!stage)throw Error("missing");
      void progress(tx);
    }catch{if(active===tx)finish("無法準備對戰房，原隊伍仍保留。請稍後再試。");}
  }
  async function progress(tx){
    if(active!==tx||!tx.stage?.online)return;
    const room=tx.stage.room,mine=room.members.find(m=>m.mid===tx.stage.me);
    if(room.phase!=="lobby")return;
    if(room.mode!=="pvp"||room.pvpRules!==(tx.c.rules??"character")||room.teamSize!==tx.c.size||tx.stage.me!==tx.slot+1||mine?.team!==Math.floor(tx.slot/tx.c.size)||room.members.some(m=>m.mid<1||m.mid>tx.c.size*2||m.team!==Math.floor((m.mid-1)/tx.c.size))){finish("對戰房隊伍不符，邀戰取消，原隊伍仍保留。");return;}
    if(!mine.ready){tx.stage.ready(true);return;}
    if(!tx.reported){
      tx.reported=true;
      if(id===tx.c.teams[0][0])tx.seated.add(id);
      else if(!await deliver(tx,tx.c.teams[0][0],packet("pvp-seated",{slot:tx.slot}),()=>tx.phase==="launching")){if(active===tx)finish("未能確認入房，邀戰取消。");return;}
    }
    if(active!==tx)return;
    const total=tx.c.size*2;
    if(id!==tx.c.teams[0][0]){
      if(tx.launchAsked&&room.members.length===total&&room.members.every(m=>m.online&&m.ready)){
        tx.phase="launching";tx.deadline=now()+150000;tx.launchAsked=false;emit();
        if(!await deliver(tx,tx.c.teams[0][0],packet("pvp-launch-ack"))&&active===tx)finish("未能確認出發，原隊伍仍保留。");
      }
      return;
    }
    if(tx.seated.size<total){
      const next=tx.seated.size;
      if(next>0&&next<total&&tx.inviting!==next){tx.inviting=next;const peer=tx.c.teams.flat()[next];if(!await deliver(tx,peer,{...tx.c,type:"pvp-stage",code:room.code,slot:next},()=>tx.seated.has(peer))){if(active===tx)finish("隊員未能進入對戰房，原隊伍仍保留。");}}
      return;
    }
    if(room.members.length!==total||!room.members.every(m=>m.online&&m.ready))return;
    if(tx.phase!=="launching"&&tx.phase!=="starting"){
      tx.phase="launching";tx.deadline=now()+150000;tx.launch.add(id);emit();
      const sent=await Promise.all(tx.c.teams.flat().filter(p=>p!==id).map(p=>deliver(tx,p,packet("pvp-launch"),()=>tx.launch.has(p))));
      if(active===tx&&sent.some(ok=>!ok))finish("隊員未能確認出發，原隊伍仍保留。");
    }
    if(active===tx&&tx.phase==="launching"&&tx.launch.size===total){tx.phase="starting";emit();if(!tx.stage.start())finish("無法開始對戰，原隊伍仍保留。");}
  }
  async function receive(message){
    if(destroyed)return;
    const data=validPvpChallenge(message.data);if(!data)return;
    if(data.type==="pvp-request"||data.type==="pvp-team"){
      if(active?.c.inviteId===data.inviteId)return;
      const side=data.teams.findIndex(t=>t.includes(id)),leader=side>=0?data.teams[side][0]:null;
      const grace=data.type==="pvp-team"?PVP_CHALLENGE_MS:0;
      if(data.expiresAt+grace<=now()||data.expiresAt>now()+PVP_CHALLENGE_MS+5000||seen.has(data.inviteId)||side<0||!getNetwork()?.peer(message.id)?.pvpChallenges)return;
      if(data.type==="pvp-request"&&(side!==1||id!==leader||message.id!==data.teams[0][0]))return;
      if(data.type==="pvp-team"&&(id===leader||message.id!==leader))return;
      if(!current(data)||active){if(data.type==="pvp-request")void send(message.id,{type:"pvp-answer",inviteId:data.inviteId,status:active?"busy":"changed"});return;}
      seen.add(data.inviteId);if(seen.size>500)seen.delete(seen.values().next().value);
      const tx=make(data,data.type==="pvp-request"?"incoming":side===1?"preparing":"waiting");
      // A captain can accept near the invitation deadline. Give followers the
      // same preparation window instead of expiring while their seat opens.
      if(data.type==="pvp-team"){tx.deadline=Math.max(data.expiresAt,now())+PVP_CHALLENGE_MS;emit();}
      if(data.type==="pvp-team"&&!await deliver(tx,data.teams[0][0],packet("pvp-armed"),()=>tx.pending||!!tx.stage)&&active===tx)finish("未能確認隊伍邀戰，原隊伍仍保留。");
      return;
    }
    const tx=active;if(!tx||data.inviteId!==tx.c.inviteId)return;
    const all=tx.c.teams.flat(),coordinator=all[0];if(!all.includes(message.id))return;
    if(data.type==="pvp-cancel"){if(!tx.committed&&tx.phase!=="starting")finish("邀戰已取消，原隊伍仍保留。",id===coordinator);return;}
    if(data.type==="pvp-answer"&&id===coordinator&&message.id===tx.c.teams[1][0]&&tx.phase==="waiting"){
      if(data.status!=="accepted"){finish(data.status==="declined"?"對方隊長已拒絕邀戰。":"對方隊伍目前無法接受邀戰。");return;}
      tx.accepted=true;tx.armed.add(message.id);tx.phase="preparing";tx.deadline=now()+PVP_CHALLENGE_MS;emit();
    }else if(data.type==="pvp-armed"&&id===coordinator)tx.armed.add(message.id);
    else if(data.type==="pvp-stage"&&message.id===coordinator&&challengeIdentity(data)===challengeIdentity(tx.c)&&all[data.slot]===id){void seat(tx,data.slot,data.code);return;}
    else if(data.type==="pvp-seated"&&id===coordinator&&all[data.slot]===message.id&&data.slot===tx.seated.size){tx.seated.add(message.id);void progress(tx);return;}
    else if(data.type==="pvp-launch"&&message.id===coordinator&&tx.stage){
      tx.launchAsked=true;void progress(tx);return;
    }else if(data.type==="pvp-launch-ack"&&id===coordinator&&tx.phase==="launching"){tx.launch.add(message.id);void progress(tx);return;}
    if(active===tx&&id===coordinator&&tx.accepted&&tx.armed.size===all.length&&!tx.stage&&!tx.pending)void seat(tx,0);
  }
  function tick(){
    const tx=active;if(!tx)return;
    if(now()>=tx.deadline){finish("邀戰已逾時，原隊伍仍保留。請重新邀戰。");return;}
    if(!["launching","starting"].includes(tx.phase)&&(!current(tx.c)||tx.c.teams.flat().some(p=>p!==id&&!getNetwork()?.peer(p)))){finish("有隊員離線或隊伍改變，邀戰取消。");return;}
    for(const retry of tx.retries)if(now()>=retry.at){tx.retries.delete(retry);retry.resolve();}
  }
  return {request,receive,accept,decline,tick,eligibility,get busy(){return !!active;},presence:()=>challengeParty(state().room,state().me),cancel(){if(active&&!['launching','starting'].includes(active.phase))finish("已取消邀戰，原隊伍仍保留。");},destroy(){if(!destroyed){finish("",true);destroyed=true;}}};
}
