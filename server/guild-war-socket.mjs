import {WebSocket,WebSocketServer} from "ws";
import {WAR_PROTOCOL} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {createGuildWar} from "./guild-war.mjs";
const tokenPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function guildWarFromEnv(env){
  if(env.GUILD_WAR!=="on")return null;
  const url=new URL("/rest/v1/rpc/ro_redeem_guild_war_pass",env.GUILD_WAR_SUPABASE_URL);
  const key=env.GUILD_WAR_PUBLIC_KEY;
  if(url.protocol!=="https:" || !key?.startsWith("sb_publishable_") || !env.GUILD_WAR_FILE)
    throw Error("Configure guild war with the HTTPS account service, publishable key and a persistent journal.");
  return {
    arena:createGuildWar({file:env.GUILD_WAR_FILE,log:console.error}),
    async redeem(token){
      const response=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
        headers:{"content-type":"application/json",apikey:key},body:JSON.stringify({p_token:token})});
      if(!response.ok)throw Error("Guild membership service unavailable");
      return response.json();
    },
  };
}

// All members of all guilds join the same arena. Only accept an opaque,
// single-use token from the game client, never a client-supplied guild ID.
export function mountGuildWar({arena,redeem},{allowedOrigin,limited,clientAddress,rateNow,warRoom,warWaiting}){
  const sockets=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
  const connections=new Map();
  const waiting=new Map();
  function upgrade(request,socket,head){
    const ip=clientAddress(request);
    if(!allowedOrigin(request.headers.origin)||sockets.clients.size>=256||limited("war:"+ip,1,60,60000)){
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");socket.destroy();return;
    }
    sockets.handleUpgrade(request,socket,head,ws=>sockets.emit("connection",ws,request));
  }
  function dismiss(ws,error,extra={}){
    if(ws.readyState!==WebSocket.OPEN)return;
    ws.send(JSON.stringify({t:"error",error,...extra}));
    ws.close(1008,error);
  }
  function welcome(ws,user,start,joined,status){
    const old=connections.get(user.seat);
    ws.seat=user.seat;ws.guild=user.guild;ws.round=start;ws.epoch=status.epoch;ws.id=joined.id;
    connections.set(user.seat,ws);
    if(old)dismiss(old,"replaced");
    // The round is shared, but the chest history belongs to this seat alone.
    ws.send(JSON.stringify({t:"welcome",me:ws.id,spawn:joined.spawn,profile:joined.profile,
      rollSeed:joined.rollSeed,picks:joined.picks,...status}));
  }
  function release(group){
    waiting.delete(group.room);
    for(const peer of group.peers.values()){
      peer.group=null;peer.proof=null;peer.entry=null;
    }
    warWaiting(group.room,false);
  }
  function cancel(group,error,detail){
    release(group);
    for(const [index,peer] of [...group.peers.values()].entries()){
      if(detail?.index===index)dismiss(peer,detail.error,{job:detail.job,build:detail.build});
      else dismiss(peer,error);
    }
  }
  function validGroup(group){
    for(const peer of group.peers.values()){
      if(peer.readyState!==WebSocket.OPEN||warRoom(peer.proof)!==group.room)return false;
    }
    return true;
  }
  // Wait for the whole live lobby before requesting short-lived account passes.
  // No waiting socket participates in combat or receives another player's kit.
  function assemble(ws,msg){
    const room=warRoom?.(msg.party);
    if(!room)return dismiss(ws,"party");
    if(msg.start!==arena.start)return dismiss(ws,"ended");
    let group=waiting.get(room);
    if(group&&!validGroup(group)){cancel(group,"party");return dismiss(ws,"party");}
    if(!group){
      group={room,start:msg.start,epoch:arena.epoch,peers:new Map(),until:rateNow()+120000};
      waiting.set(room,group);
      warWaiting(room,true);
    }
    if(group.peers.has(msg.party.mid))return dismiss(ws,"party");
    ws.group=group;ws.proof=msg.party;
    group.peers.set(msg.party.mid,ws);
    const count=group.peers.size,total=room.members.size;
    if(count===total){
      group.authorizing=true;
      group.until=rateNow()+15000;
    }
    const notice=JSON.stringify({t:group.authorizing?"authorize":"waiting",count,total});
    for(const peer of group.peers.values())peer.send(notice);
  }
  function admitParty(group){
    if(group.epoch!==arena.epoch)return cancel(group,"restarted");
    const peers=[...group.peers.values()];
    if(peers.some(p=>!p.entry))return;
    if(!validGroup(group))return cancel(group,"party");
    const entries=peers.map(p=>p.entry);
    const result=arena.joinParty(entries,group.start);
    if(result.error)return cancel(group,result.index===undefined?result.error:"party_cancelled",result);
    release(group);
    const status=arena.status();
    peers.forEach((peer,i)=>welcome(peer,entries[i].user,group.start,result.joined[i],status));
  }
  function detach(ws){
    if(ws.group)cancel(ws.group,"party_cancelled");
    if(ws.id && connections.get(ws.seat)===ws){
      connections.delete(ws.seat);
      if(arena.start===ws.round&&arena.epoch===ws.epoch)arena.leave(ws.id);
    }
  }
  sockets.on("connection",ws=>{
    ws.until=rateNow()+10000;
    ws.on("error",()=>{});
    ws.on("close",()=>detach(ws));
    ws.on("message",async(raw,binary)=>{
      if(ws.readyState!==WebSocket.OPEN)return;
      if(ws.id&&(ws.round!==arena.start||ws.epoch!==arena.epoch||connections.get(ws.seat)!==ws))return;
      let msg;
      try{if(binary)throw Error();msg=JSON.parse(raw.toString());}catch{return dismiss(ws,"invalid");}
      if(!msg||typeof msg!=="object")return dismiss(ws,"invalid");
      if(ws.id&&msg.t==="native"){
        if(limited("war:move:"+ws.seat,1,50,1000))return dismiss(ws,"rate");
        arena.control(ws.id,msg);
        return;
      }
      if(ws.id&&(msg.t==="gems"||msg.t==="chest")){
        if(limited("war:loot:"+ws.seat,1,30,1000))return dismiss(ws,"rate");
        if(msg.t==="gems"){
          if(arena.collect(ws.id,msg.ids))ws.send(JSON.stringify({t:"gems",ids:msg.ids}));
        }else{
          const choice=arena.pickChest(ws.id,msg.index,msg.choice,msg.box);
          if(choice===null){
            const status=arena.status();
            if(status.paused||status.start!==ws.round)return;
            return dismiss(ws,"build");
          }
          ws.send(JSON.stringify({t:"chest",index:msg.index,choice}));
        }
        return;
      }
      if(!ws.id&&msg.v!==WAR_PROTOCOL)return dismiss(ws,"upgrade");
      if(!ws.id&&!ws.pending&&!ws.group&&msg.t==="party")return assemble(ws,msg);
      if(ws.pending||ws.entry||msg.party!==undefined||msg.t!==(ws.id?"renew":"join")||!tokenPattern.test(msg.token)||
          (ws.group&&(!ws.group.authorizing||msg.start!==ws.group.start))||
          (ws.id && rateNow()-ws.checked<5000))return dismiss(ws,"invalid");
      ws.pending=true;
      const epoch=arena.epoch;
      try{
        const user=await redeem(msg.token);
        if(ws.readyState!==WebSocket.OPEN)return;
        if(epoch!==arena.epoch)return dismiss(ws,"restarted");
        if(ws.group&&(!user?.guild||!user.seat))return cancel(ws.group,"party_guild");
        if(!user?.guild||!user.seat || (ws.id&&(user.seat!==ws.seat||user.guild!==ws.guild)))
          return dismiss(ws,"membership");
        ws.checked=rateNow();
        ws.until=ws.checked+35000;
        if(ws.id)return;
        if(ws.group){
          ws.entry={user,profile:msg.profile,build:msg.build};
          return admitParty(ws.group);
        }
        if(msg.reconnect&&(msg.epoch??0)!==arena.epoch)return dismiss(ws,"restarted");
        const joined=arena.join(user,msg.profile,msg.build,msg.start,msg.reconnect===true);
        if(joined.error)return dismiss(ws,joined.error,{job:joined.job,build:joined.build});
        welcome(ws,user,msg.start,joined,arena.status());
      }catch{dismiss(ws,"unavailable");}
      finally{ws.pending=false;}
    });
  });
  let lastRevision=-1,metadata;
  const tick=setInterval(()=>{
    const state=arena.tick();
    if(!sockets.clients.size)return;
    for(const group of waiting.values()){
      if(group.start!==state.start)cancel(group,"ended");
      else if(group.epoch!==state.epoch)cancel(group,"restarted");
      else if(group.until<=rateNow())cancel(group,"party_timeout");
      else if(!validGroup(group))cancel(group,"party");
    }
    const frame=JSON.stringify({t:"frame",...state});
    if(lastRevision!==state.revision||state.events.some(e=>e.kind==="capture"||e.kind==="kill")){
      metadata=JSON.stringify({t:"roster",entities:arena.roster(),rows:arena.rank()});
      lastRevision=state.revision;
      for(const ws of connections.values())ws.updated=false;
    }
    let restart;
    for(const ws of sockets.clients){
      if(ws.readyState!==WebSocket.OPEN||ws.group)continue;
      if(ws.id&&state.start!==ws.round){
        ws.send(JSON.stringify({t:"result",...arena.status().previous}));ws.close(1000,"ended");continue;
      }
      if(ws.id&&state.epoch!==ws.epoch){
        restart??=JSON.stringify({t:"restart",...arena.status()});
        ws.send(restart);ws.close(1000,"restarted");continue;
      }
      if(ws.until<=rateNow()){dismiss(ws,"expired");continue;}
      if(!ws.id)continue;
      if(ws.bufferedAmount>524288){ws.terminate();continue;}
      if(!ws.updated){ws.send(metadata);ws.updated=true;}
      ws.send(frame);
    }
  },100);
  tick.unref();
  return {upgrade,status:arena.status,history:arena.history,close(){
    clearInterval(tick);
    for(const ws of sockets.clients){detach(ws);ws.terminate();}
    sockets.close();
    arena.close();
  }};
}
