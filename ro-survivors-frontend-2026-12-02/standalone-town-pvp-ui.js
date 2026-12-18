export function mountTownPvpChallengeView({root,lobby,onAccept,onDecline,onCancel}){
  const panel=document.createElement("aside");panel.id="town-pvp-challenge";panel.className="ro-window";panel.hidden=true;panel.setAttribute("aria-label","PVP 對戰邀請");
  const title=document.createElement("div");title.className="ro-title";
  const body=document.createElement("div");body.className="town-invite-body";
  const message=document.createElement("p");message.setAttribute("role","status");
  const roster=document.createElement("div");roster.className="town-pvp-roster";
  const note=document.createElement("p");note.className="party-note";
  const buttons=document.createElement("div");buttons.className="town-invite-actions";
  body.append(message,roster,note,buttons);panel.append(title,body);root.append(panel);
  panel.onkeydown=event=>event.stopPropagation();
  panel.onpointerdown=event=>{lobby.keys.clear();lobby.movePath=null;event.stopPropagation();};
  function button(label,action,run,primary=false){const node=document.createElement("button");node.type="button";node.className=`ro-btn${primary?" primary":""}`;node.textContent=label;node.dataset.pvpChallenge=action;node.onclick=run;buttons.append(node);}
  return {render(state){
    panel.hidden=!state;if(!state)return;
    const format=state.rules==="duel"?"1v1 決鬥":`${state.size}v${state.size} 送怪戰`;
    title.textContent=`${format} ${state.incoming?"對戰邀請":"指定對戰"}`;
    message.textContent=state.incoming?`${state.teams[0][0]} ${state.size===2?"的隊伍邀請你們":"邀請你"}進行 ${format}。`:state.phase==="waiting"?(state.size===2?"已送出邀戰，等待對方隊長接受…":"已送出邀戰，等待對方接受…"):["launching","starting"].includes(state.phase)?"雙方已確認，正在前往對戰…":"雙方已接受，正在確認所有隊員的連線…";
    roster.replaceChildren();
    for(const [index,team]of state.teams.entries()){
      const line=document.createElement("p"),label=document.createElement("strong");label.textContent=`${index===0?"A":"B"} 隊：`;line.append(label,document.createTextNode(team.join("、")));roster.append(line);
    }
    note.textContent=state.rules==="duel"?"接受後先各選 20 次技能卡與 20 次本場寶箱卡，雙方按準備後才開始直接對打。不刷怪，選卡不寫回存檔。":state.incoming?`接受後${state.size===2?"會讓兩支原隊伍一起進入對戰":"將進入單挑"}，連線準備完成後自動出發。出發前準備失敗，原隊伍仍保留。`:"出發前可取消邀戰。角色、裝備與原有組隊會保留至對戰準備完成。";
    buttons.replaceChildren();
    if(state.incoming){button("接受對戰","accept",onAccept,true);button("拒絕","decline",onDecline);}
    else if(state.canCancel)button("取消邀戰","cancel",onCancel);
  },destroy(){panel.remove();}};
}
