import {emblem} from "./standalone-guild-war-emblem.js";

const dateFormat=new Intl.DateTimeFormat("zh-TW",{
  timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",
});
const timeFormat=new Intl.DateTimeFormat("zh-TW",{
  timeZone:"Asia/Taipei",hour:"2-digit",minute:"2-digit",hourCycle:"h23",
});
const span=round=>timeFormat.format(round.start)+" – "+timeFormat.format(round.end);
const make=(tag,cls,text)=>{
  const element=document.createElement(tag);
  if(cls)element.className=cls;
  if(text!=null)element.textContent=text;
  return element;
};
function action(label,run,cls) {
  const button=make("button",cls,label);
  button.type="button";
  button.onclick=run;
  return button;
}
function guild(g) {
  const node=make("span","gh-guild");
  if(g)node.append(emblem(g.emblem),make("b","",g.name));
  else node.textContent="無城主";
  return node;
}
function pager(page,limit,load) {
  const nav=make("div","gh-pager");
  const prev=action("上一頁",()=>load(Math.max(0,page.offset-limit)));
  const next=action("下一頁",()=>load(page.offset+limit));
  prev.disabled=page.offset===0;
  next.disabled=page.offset+limit>=page.total;
  nav.append(prev,make("span","",Math.floor(page.offset/limit)+1+" / "+Math.ceil(page.total/limit)),next);
  return nav;
}

export function mountWarHistory(root,endpoint) {
  const listLimit=8, detailLimit=20;
  root.classList.add("gh-records");
  const bar=make("div","gh-tools"),list=make("div","gh-list"),detail=make("div","gh-detail");
  detail.setAttribute("aria-live","polite");
  const grid=make("div","gh-grid"),count=make("span"),refresh=action("重新整理",()=>loadList(0,selected));
  const back=action("‹ 場次列表",()=>{
    root.classList.remove("gh-expanded");
    list.querySelector('[aria-pressed="true"]')?.focus();
  },"gh-back");
  bar.append(back,count,refresh);
  grid.append(list,detail);
  root.replaceChildren(bar,grid);
  let selected,controller;
  const choices=new Map();

  async function read(panel,path,limit,offset,retry){
    controller?.abort();
    const request=controller=new AbortController();
    const timeout=setTimeout(()=>request.abort(),8000);
    panel.replaceChildren(make("p","gh-message","讀取戰績中…"));
    try{
      const url=new URL(endpoint+path);
      url.searchParams.set("offset",offset);
      url.searchParams.set("limit",limit);
      const response=await fetch(url,{signal:request.signal,cache:"no-store",credentials:"omit"});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(controller!==request)return;
      if(!Array.isArray(path ? data.rows : data.rounds))throw Error();
      return data;
    }catch{
      if(controller===request){
        const error=make("div","gh-message","暫時無法讀取戰績。");
        error.append(action("重試",retry));
        panel.replaceChildren(error);
      }
    }finally{clearTimeout(timeout);}
  }

  async function loadList(offset,prefer) {
    selected=prefer;
    root.classList.remove("gh-expanded");
    count.textContent="台灣時間";
    choices.clear();
    detail.replaceChildren();
    const page=await read(list,"",listLimit,offset,()=>loadList(offset,prefer));
    if(!page)return;
    count.textContent="共 "+page.total+" 場　·　台灣時間";
    list.replaceChildren();
    grid.classList.toggle("gh-empty",!page.rounds.length);
    if(!page.rounds.length) {
      list.append(make("p","gh-message","尚無已結束的公會戰。"));
      return;
    }
    for(const round of page.rounds){
      const item=action(null,()=>loadDetail(round.start,0,true),"gh-choice");
      const when=make("span","gh-when");
      when.append(make("time","",dateFormat.format(round.start)),make("b","",span(round)));
      const result=make("span","gh-outcome");
      result.append(guild(round.winner),make("small","",round.guilds+" 公會"));
      item.append(when,result);
      choices.set(round.start,item);
      list.append(item);
    }
    if(page.total>listLimit)list.append(pager(page,listLimit,loadList));
    await loadDetail(choices.has(prefer)?prefer:page.rounds[0].start,0,false);
  }

  async function loadDetail(start,offset,expand) {
    selected=start;
    for(const [key,item] of choices)item.setAttribute("aria-pressed",String(key===start));
    if(expand){
      root.classList.add("gh-expanded");
      if(back.getClientRects().length){
        root.scrollIntoView({block:"nearest"});
        back.focus({preventScroll:true});
      }
    }
    const round=await read(detail,"/"+start,detailLimit,offset,()=>loadDetail(start,offset,expand));
    if(!round)return;
    const title=make("div","gh-winner");
    title.append(make("time","",dateFormat.format(start)+"　"+span(round)));
    const victor=make("div","gh-victor");
    victor.append(make("span","","最終城主"),guild(round.winner));
    title.append(victor);
    detail.replaceChildren(title);
    if(!round.guilds){
      detail.append(make("p","gh-message","本場沒有公會紀錄。"));
      return;
    }
    const table=make("table","gh-table");
    const header=table.createTHead().insertRow();
    const scored=round.rows.some(row=>row.holdBonus!=null);
    const labels=["名次","公會","攻佔次數","擊殺數"];
    if(scored)labels.push("結算分數");
    for(const label of labels){
      const th=make("th","",label);
      th.scope="col";
      header.append(th);
    }
    const body=table.createTBody();
    for(const row of round.rows){
      const tr=body.insertRow();
      if(row.winner)tr.className="gh-first";
      tr.insertCell().textContent=row.place;
      const cell=tr.insertCell();
      cell.append(guild(row));
      if(row.openingOwner)cell.append(make("small","gh-original","原城主"));
      tr.insertCell().textContent=row.captures;
      tr.insertCell().textContent=row.kills;
      if(scored){
        const points=tr.insertCell();
        points.textContent=row.score;
        if(row.holdBonus)points.append(make("small","gh-hold","守城 +"+row.holdBonus));
      }
    }
    detail.append(table);
    if(round.guilds>detailLimit)detail.append(pager({offset:round.offset,total:round.guilds},detailLimit,n=>loadDetail(start,n,true)));
    detail.append(make("p","gh-note","原城主的攻佔次數已包含開場 1 次。城主與排名依當場結算紀錄顯示。"));
    detail.scrollTop=0;
  }

  void loadList(0);
  return {destroy(){
    const pending=controller;
    controller=null;
    pending?.abort();
    root.replaceChildren();
  }};
}

const publicRoot=globalThis.document?.getElementById("guild-war-records");
if(publicRoot)mountWarHistory(publicRoot,new URL("history",location.href).href);
