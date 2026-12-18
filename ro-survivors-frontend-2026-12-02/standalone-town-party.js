import {appendGuildLabel, guildService} from "./standalone-guilds.js";
import {DUEL_UI_ENABLED} from "./standalone-duel-protocol.js";
import {pvpRoomLimit} from "./standalone-pvp-protocol.js";
import {PARTY_LIMIT} from "./standalone-party-protocol.js";
import {TOWN_INVITE_LIFETIME, validTownPartyMessage} from "./standalone-town-party-protocol.js";

const failures = {missing:"對方已離開南門。",unsupported:"對方尚未支援直接邀請，請改用組隊視窗的分享連結。",offline:"南門連線中斷，請重新連線後再邀請。",timeout:"未確認送達。請稍後再試，或分享邀請連結。",wait:"邀請傳送中，請稍候。"};

// Guest invitations use south-gate session IDs, never a possibly duplicated name.
// Room admission and the three-person limit remain enforced by the party server.
export function mountTownPartyInvites({lobby,townFriends,getNetwork,getParty,system,whisperTo,getQuick=()=>null,getChallenge=()=>null,inspect=null}) {
  let incoming=null,accepting=false,destroyed=false,sending=false;
  const outgoing=new Map(),seen=new Set(),cooldowns=new Map(),receivedAt=new Map();
  const placeAbove=lobby.placeAbove;
  if(placeAbove)lobby.placeAbove=function(node,...position){
    placeAbove.call(this,node,...position);
    if(!node.classList.contains("town-player-menu"))return;
    const box=node.getBoundingClientRect(),dx=Math.max(8-box.left,Math.min(0,innerWidth-8-box.right)),dy=Math.max(8-box.top,Math.min(0,innerHeight-8-box.bottom));
    if(dx||dy)node.style.transform+=` translate(${dx}px, ${dy}px)`;
  };
  const panel=document.createElement("aside");panel.id="town-party-invitation";panel.className="ro-window";panel.hidden=true;
  const friends=document.getElementById("game-friends");
  const restorePanel=()=>{if(!destroyed&&friends?.contains(panel))document.getElementById("lobby-ui").append(panel);};
  panel.setAttribute("aria-label","組隊邀請");
  const title=document.createElement("div");title.className="ro-title";title.textContent="組隊邀請";
  const body=document.createElement("div");body.className="town-invite-body";
  const text=document.createElement("p");text.setAttribute("role","status");
  const note=document.createElement("p");note.className="party-note";
  const buttons=document.createElement("div");buttons.className="town-invite-actions";
  const accept=document.createElement("button"),decline=document.createElement("button");
  for(const button of [accept,decline]){button.type="button";button.className="ro-btn";}
  accept.className="ro-btn primary";
  accept.textContent="接受並入隊";accept.dataset.townParty="accept";
  decline.textContent="拒絕";decline.dataset.townParty="decline";
  buttons.append(accept,decline);body.append(text,note,buttons);panel.append(title,body);document.getElementById("lobby-ui").append(panel);
  panel.onkeydown=event=>event.stopPropagation();
  panel.onpointerdown=event=>{lobby.keys.clear();lobby.movePath=null;event.stopPropagation();};
  panel.onfocusin=()=>{lobby.keys.clear();lobby.movePath=null;};
  const reply=(invitation,status)=>getNetwork()?.sendParty(invitation.id,{type:"reply",inviteId:invitation.data.inviteId,status}).catch(()=>{});
  function clear(){incoming=null;panel.hidden=true;restorePanel();}
  function expire(){
    if(incoming&&!accepting&&(Date.now()>=incoming.data.expiresAt||!getNetwork()?.peer(incoming.id))){
      void reply(incoming,"expired");system("組隊邀請已失效，請對方重新邀請。");clear();
    }
    for(const [id,entry] of outgoing)if(Date.now()>=entry.expiresAt){outgoing.delete(id);if(!entry.quiet)system(`給 ${entry.name} 的邀請已過期。`);}
  }
  decline.onclick=()=>{
    if(!incoming||accepting)return;
    expire();if(!incoming)return;
    void reply(incoming,"declined");
    system(`已拒絕 ${incoming.name} 的組隊邀請。`);
    clear();
  };
  accept.onclick=async()=>{
    if(!incoming||accepting)return;
    expire();if(!incoming)return;
    const invitation=incoming,party=getParty();
    if(friends?.contains(panel))friends.close();
    if(!party||party.busy||party.room){void reply(invitation,"busy");clear();system("目前已有隊伍或正在加入，請先離隊再接受新的邀請。");return;}
    accepting=true;accept.disabled=true;decline.disabled=true;note.textContent="正在加入隊伍…";
    try{
      const joined=await party.joinInvitation(invitation.data.code);
      if(!destroyed){void reply(invitation,joined?"accepted":"unavailable");if(joined)system(`已加入 ${invitation.name} 邀請的隊伍。`);}
    }finally{accepting=false;accept.disabled=false;decline.disabled=false;clear();}
  };
  async function invite(peerId){
    const network=getNetwork(),peer=network?.peer(peerId),party=getParty(),now=Date.now();
    if(destroyed||sending)return;
    if(!network?.online){system(failures.offline);return;}
    if(!peer){system(failures.missing);return;}
    if(!peer.partyInvites){system(failures.unsupported);return;}
    if(!party||party.busy){system("組隊功能正在準備，請稍後再試。");return;}
    if(now-(cooldowns.get(peerId)??0)<10000){system("已邀請這位玩家，請等候回覆後再試。");return;}
    if(outgoing.size>=8){system("邀請已送出，請等候回覆。");return;}
    sending=true;
    try{
      const room=await party.ensureRoom();
      if(destroyed)return;
      if(!room){system("無法建立隊伍，請打開組隊視窗查看原因。");return;}
      if(room.phase!=="lobby"||room.members.length>=(room.mode==="pvp"?pvpRoomLimit(room):PARTY_LIMIT)){system("隊伍已滿或已出發，無法邀請。");return;}
      if(!network.peer(peerId)){system(failures.missing);return;}
      const data={type:"invite",inviteId:crypto.randomUUID(),code:room.code,expiresAt:Date.now()+TOWN_INVITE_LIFETIME};
      outgoing.set(data.inviteId,{...data,id:peerId,name:peer.name});cooldowns.set(peerId,now);
      if(cooldowns.size>500)cooldowns.delete(cooldowns.keys().next().value);
      const result=await network.sendParty(peerId,data);
      if(destroyed)return;
      if(!result.ok){outgoing.delete(data.inviteId);system(failures[result.reason]??"邀請傳送失敗，請改用分享連結。");}
      else if(outgoing.has(data.inviteId))system(`已邀請 ${peer.name}，等待接受（60 秒內有效）。`);
    }catch{if(!destroyed)system("邀請傳送失敗，請改用分享連結。");}
    finally{sending=false;}
  }
  // Quick party: no panel, no chat line; the room service still enforces the limit.
  async function inviteQuick(peerId,key,room){
    const network=getNetwork(),peer=network?.peer(peerId);
    if(destroyed||!network?.online||!peer?.partyInvites||!room||room.phase!=="lobby"||room.members.length>=(room.mode==="pvp"?pvpRoomLimit(room):PARTY_LIMIT))return false;
    const data={type:"invite",inviteId:crypto.randomUUID(),code:room.code,expiresAt:Date.now()+TOWN_INVITE_LIFETIME,quick:key};
    outgoing.set(data.inviteId,{...data,id:peerId,name:peer.name,quiet:true});
    try{
      const result=await network.sendParty(peerId,data);
      if(!result.ok)outgoing.delete(data.inviteId);
      return result.ok===true;
    }catch{outgoing.delete(data.inviteId);return false;}
  }
  function receive(message){
    if(destroyed)return;
    const data=validTownPartyMessage(message.data);if(!data)return;
    if(data.type==="reply"){
      const entry=outgoing.get(data.inviteId);if(!entry||entry.id!==message.id)return;
      outgoing.delete(data.inviteId);
      if(entry.quiet){if(data.status==="accepted")system(`${message.name} 透過快速組隊加入隊伍。`);return;}
      const status={accepted:"已接受邀請並加入隊伍",declined:"已拒絕邀請",busy:"目前正在組隊或操作其他視窗",expired:"的邀請已失效",unavailable:"未能加入，隊伍可能已滿或已出發"}[data.status];
      system(`${message.name} ${status}。`);return;
    }
    if(seen.has(data.inviteId))return;
    seen.add(data.inviteId);if(seen.size>500)seen.delete(seen.values().next().value);
    const invitation={...message,data},party=getParty();
    if(data.expiresAt<=Date.now()||data.expiresAt>Date.now()+TOWN_INVITE_LIFETIME+5000){void reply(invitation,"expired");return;}
    const quick=getQuick();
    if(data.quick&&quick){
      if(!quick.wants(data.quick,invitation)){void reply(invitation,"busy");return;}
      void quick.accept(data.code,invitation).then(joined=>reply(invitation,joined?"accepted":"unavailable"),()=>reply(invitation,"unavailable"));
      return;
    }
    if(!party||(party.busy&&!(friends?.open&&party.canReceiveInvite))||party.room||incoming||accepting){void reply(invitation,"busy");return;}
    if(Date.now()-(receivedAt.get(message.id)??0)<10000){void reply(invitation,"busy");return;}
    receivedAt.set(message.id,Date.now());if(receivedAt.size>500)receivedAt.delete(receivedAt.keys().next().value);
    incoming=invitation;panel.hidden=false;
    if(friends?.open){
      friends.querySelector(".ro-body").prepend(panel);
      friends.addEventListener("close",restorePanel,{once:true});
      panel.scrollIntoView({block:"nearest"});
    }
    text.textContent=`${message.name} 邀請你加入隊伍。`;
    note.textContent="邀請 60 秒內有效。接受後將使用目前的角色入隊。";
    system(`${message.name} 傳來組隊邀請，請在邀請視窗接受或拒絕。`);
  }
  function openMenu(value){
    lobby.closeMenu();
    const peer=getNetwork()?.peer(value.id);if(!peer)return;
    lobby.keys.clear();lobby.movePath=null;
    const menu=document.createElement("div");menu.className="player-menu town-player-menu";menu.id="player-menu";
    const name=document.createElement("b");name.textContent=peer.name;menu.append(name);
    function button(label,action,run,reason){
      const node=document.createElement("button");
      node.type="button";node.className="ro-btn small";node.textContent=label;node.dataset.townParty=action;
      node.disabled=!run||!!reason;
      if(reason)node.title=reason;
      if(run)node.onclick=()=>{lobby.closeMenu();run();};
      return node;
    }
    menu.append(button("加入好友","friend"),button("邀請組隊","invite",()=>void invite(peer.id)));
    const challenge=getChallenge();
    if(challenge){
      if(DUEL_UI_ENABLED)menu.append(button("邀請 1v1 決鬥","pvp-duel",()=>void challenge.request(peer.id,1,"duel"),challenge.eligibility(peer.id,1,"duel")));
      const battle=button("邀請對戰","pvp",()=>getParty().chooseChallenge(peer,challenge));
      battle.setAttribute("aria-haspopup","dialog");
      menu.append(battle);
    }
    const lastInvite=menu.lastElementChild;
    const tag=document.createElement("small");
    const canRecruit=()=>peer.guildInvites&&peer.friendContact&&guildService?.canInvite();
    const recruit=button("邀請入會","guild",()=>{
      if(canRecruit())guildService.invitePlayer(peer.name,{peer:peer.id,contact:peer.friendContact});
    });
    function updateGuild(){
      if(peer.guild){
        tag.replaceChildren();
        appendGuildLabel(tag,peer.guild);
        name.after(tag);
      }
      else tag.remove();
      if(canRecruit())lastInvite.after(recruit);
      else recruit.remove();
    }
    updateGuild();
    if(inspect)menu.append(button("查看裝備","inspect",()=>void inspect(peer.id)));
    menu.append(button("密語","whisper",()=>whisperTo(peer.id,peer.name)),button("關閉","close",()=>{}));
    menu.onkeydown=event=>{event.stopPropagation();if(event.key==="Escape"){event.preventDefault();event.stopPropagation();lobby.closeMenu();document.querySelector(`.town-player-name[data-peer-id="${peer.id}"]`)?.focus();}};
    document.getElementById("lobby-ui").append(menu);lobby.menu={id:peer.id,el:menu,follow:true,updateGuild};
    townFriends?.updateMenu(peer.id);
    menu.querySelector("button:not(:disabled)")?.focus({preventScroll:true});
  }
  const timer=setInterval(expire,1000);
  return {receive,openMenu,invite,inviteQuick,destroy(){destroyed=true;if(placeAbove)lobby.placeAbove=placeAbove;lobby.closeMenu?.();clearInterval(timer);panel.remove();outgoing.clear();seen.clear();cooldowns.clear();receivedAt.clear();}};
}
