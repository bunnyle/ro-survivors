import {PVP_ATTRIBUTES} from "./standalone-pvp-builds.js";
const escape=value=>String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

export function openPvpBuildEditor({builds,character,onApply,onClose,notice="",applyLabel="套用配置",target="next"}) {
  const adapter=builds.adapter,job=adapter.job(character),previousFocus=document.activeElement;
  const mobile=matchMedia("(max-width: 720px)");
  let draft=builds.current(job),tab="stats",treeJob=job,branch=0,selected=null,disposed=false,manualOpen=!mobile.matches;
  const root=document.createElement("div");root.id="pvp-build-editor";root.className="overlay";
  root.innerHTML=`<section class="ro-window pvp-build-window" role="dialog" aria-modal="true" aria-labelledby="pvp-build-title"><div class="ro-title" id="pvp-build-title">PVP 配點 · ${escape(adapter.jobName(job))}</div><div class="pvp-build-intro">統一使用 Lv 99 的 ${adapter.statBudget} 點屬性與職業滿額技能點。裝備、卡片、精煉、寵物與原角色配點不帶入。</div><div class="pvp-build-body"><aside class="pvp-build-memory" aria-label="配置記憶"></aside><main class="pvp-build-main"><div class="pvp-build-tabs" role="tablist" aria-label="配點類型"><button type="button" class="ro-btn" role="tab" data-tab="stats">屬性配點</button><button type="button" class="ro-btn" role="tab" data-tab="skills">技能配點</button></div><div class="pvp-build-pane"></div></main></div><p class="pvp-build-message" role="status"></p><div class="pvp-build-footer"><button type="button" class="ro-btn" data-close>取消</button><button type="button" class="ro-btn primary" data-apply>套用配置</button></div></section>`;
  document.body.append(root);
  const pane=root.querySelector(".pvp-build-pane"),message=root.querySelector(".pvp-build-message"),memory=root.querySelector("aside"),apply=root.querySelector("[data-apply]");
  apply.textContent=applyLabel??"套用配置";
  const tell=(text,error=false)=>{message.textContent=text;message.classList.toggle("error",error);};
  const attempt=run=>{try{run();}catch(error){tell(error.message,true);}};
  function summary(entry){return entry?`<small>${PVP_ATTRIBUTES.map(k=>`${k.toUpperCase()} ${entry.build.stats[k]}`).join(" · ")}<br>技能已配 ${Object.values(entry.build.talents).reduce((sum,n)=>sum+n,0)} 點</small>`:"<small>尚未儲存</small>";}
  function renderMemory(){
    const saved=builds.memory(job);
    memory.innerHTML=`<p>配置記憶</p><div class="pvp-build-slot"><b>上次對戰配置</b>${summary(saved.last)}<button type="button" class="ro-btn small" data-load="last"${saved.last?"":" disabled"}>載入上次對戰</button></div><details class="pvp-build-manual"${manualOpen?" open":""}><summary>手動配置（3 格）</summary><div>${saved.slots.map((entry,i)=>`<div class="pvp-build-slot"><b>配置 ${i+1}</b>${summary(entry)}<div><button type="button" class="ro-btn small" data-load="${i}"${entry?"":" disabled"}>載入</button><button type="button" class="ro-btn small" data-save="${i}">儲存</button></div></div>`).join("")}</div></details><small>依職業儲存於這個瀏覽器。上次對戰格只在比賽正式開始時更新。</small>`;
    const manual=memory.querySelector("details");manual.ontoggle=()=>{if(manual.isConnected)manualOpen=manual.open;};
    memory.querySelectorAll("[data-load]").forEach(button=>button.onclick=()=>{
      const value=button.dataset.load==="last"?saved.last:saved.slots[Number(button.dataset.load)];
      if(value){draft=structuredClone(value.build);selected=null;render();tell(`已載入配置；按「${apply.textContent}」後用於${target==="current"?"本場":"下一場"} PVP。`);}
    });
    memory.querySelectorAll("[data-save]").forEach(button=>button.onclick=()=>attempt(()=>{builds.save(Number(button.dataset.save),draft);renderMemory();tell(`已儲存配置 ${Number(button.dataset.save)+1}。`);}));
    if(saved.readError)tell("無法讀取先前配置，請檢查瀏覽器的儲存權限。",true);
  }
  function render(){
    const valid=builds.normalize(draft);apply.disabled=!valid;
    memory.querySelectorAll("[data-save]").forEach(button=>button.disabled=!valid);
    root.querySelectorAll("[data-tab]").forEach(button=>{button.classList.toggle("primary",button.dataset.tab===tab);button.setAttribute("aria-selected",String(button.dataset.tab===tab));});
    if(tab==="stats"){
      const left=adapter.statLeft(draft.stats);
      pane.innerHTML=`<h3>屬性剩餘 <span data-stat-left>${left}</span> / ${adapter.statBudget} 點</h3><p>各項上限 99；提升屬性沿用遊戲的累進點數成本。</p><div class="pvp-build-stats">${PVP_ATTRIBUTES.map(key=>`<div><label for="pvp-stat-${key}">${key.toUpperCase()}</label><button type="button" class="ro-btn small" data-stat="${key}" data-delta="-1" aria-label="減少 ${key.toUpperCase()}"${draft.stats[key]<=1?" disabled":""}>−</button><input class="ro-input" id="pvp-stat-${key}" type="number" min="1" max="99" value="${draft.stats[key]}"><button type="button" class="ro-btn small" data-stat="${key}" data-delta="1" aria-label="增加 ${key.toUpperCase()}"${draft.stats[key]>=99||left<adapter.statCost(draft.stats[key])?" disabled":""}>+</button></div>`).join("")}</div><button type="button" class="ro-btn small" data-reset-stats>重設屬性</button>`;
      pane.querySelectorAll("[data-stat]").forEach(button=>button.onclick=()=>{draft.stats[button.dataset.stat]+=Number(button.dataset.delta);render();});
      for(const key of PVP_ATTRIBUTES)pane.querySelector(`#pvp-stat-${key}`).onchange=event=>{const number=Number(event.target.value);draft.stats[key]=Number.isFinite(number)?Math.max(1,Math.min(99,Math.floor(number))):1;render();if(adapter.statLeft(draft.stats)<0)tell("屬性點數不足，請降低部分屬性。",true);else tell("");};
      pane.querySelector("[data-reset-stats]").onclick=()=>{draft.stats=builds.blank(job).stats;render();tell("已重設草稿屬性，儲存格不受影響。");};
    }else renderSkills();
  }
  function renderSkills(){
    const preview=builds.character(character,{...draft,stats:builds.normalize(draft)?draft.stats:builds.blank(job).stats});
    const weapons=adapter.weapons(job),weapon=weapons.find(w=>w.id===draft.weapon),jobs=adapter.lineage(job),points=adapter.skillLeft(draft,treeJob);
    pane.innerHTML=`<div class="pvp-build-weapon"><label>標準武器類型 <select class="ro-input" data-weapon>${weapons.map(w=>`<option value="${w.id}"${w.id===draft.weapon?" selected":""}>${escape(w.name)}</option>`).join("")}</select></label><label><input type="checkbox" data-shield${draft.shield?" checked":""}${weapon.twoHanded?" disabled":""}>標準盾牌</label><small>只決定普攻與技能的武器條件，不提供裝備能力值。</small></div><div class="pvp-build-job-tabs">${jobs.map(j=>`<button type="button" class="ro-btn small${j===treeJob?" primary":""}" data-job="${j}">${escape(adapter.jobName(j))} · 剩餘 ${adapter.skillLeft(draft,j)}/${adapter.skillBudget(job,j)}</button>`).join("")}</div><div class="pvp-build-skill-layout"><div class="pvp-build-tree">${adapter.tree(preview,branch,treeJob)}</div><section class="pvp-build-detail" aria-label="技能說明">${selected?adapter.description(preview,selected):"<p>點選技能查看說明，再用加減按鈕分配點數。</p>"}${selected?`<div class="pvp-build-skill-actions"><button type="button" class="ro-btn" data-talent-delta="-1"${adapter.canRemove(selected,draft)?"":" disabled"}>減少</button><strong>${draft.talents[selected]??0} / ${adapter.talentMax(selected)}</strong><button type="button" class="ro-btn primary" data-talent-delta="1"${adapter.canAdd(selected,draft)?"":" disabled"}>增加</button></div>`:""}</section></div><p>目前職業剩餘 ${points} 點。保留技能前置、互斥路線及專精分支限制。</p><button type="button" class="ro-btn small" data-reset-skills>重設目前職業技能</button>`;
    pane.querySelector("[data-weapon]").onchange=event=>{draft.weapon=Number(event.target.value);if(weapons.find(w=>w.id===draft.weapon).twoHanded)draft.shield=false;render();};
    pane.querySelector("[data-shield]").onchange=event=>{draft.shield=event.target.checked;render();};
    pane.querySelectorAll("[data-job]").forEach(button=>button.onclick=()=>{treeJob=button.dataset.job;branch=0;selected=null;render();});
    pane.querySelectorAll(".tree-tab").forEach(button=>button.onclick=()=>{branch=Number(button.dataset.b);selected=null;render();});
    pane.querySelectorAll("[data-spec]").forEach(button=>button.onclick=()=>{draft.spec=Number(button.dataset.spec);render();tell("已選擇專精；PVP 可免費重設。");});
    pane.querySelectorAll(".talent").forEach(node=>{
      node.setAttribute("role","button");node.tabIndex=0;node.setAttribute("aria-label",adapter.talentName(node.dataset.t));
      node.onclick=()=>{selected=node.dataset.t;render();};node.onkeydown=event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();selected=node.dataset.t;render();}};
    });
    pane.querySelectorAll("[data-talent-delta]").forEach(button=>button.onclick=()=>{const value=(draft.talents[selected]??0)+Number(button.dataset.talentDelta);if(value>0)draft.talents[selected]=value;else delete draft.talents[selected];render();});
    pane.querySelector("[data-reset-skills]").onclick=()=>{draft.talents=adapter.resetTalents(draft,treeJob);if(treeJob===job)draft.spec=null;selected=null;render();tell("已重設目前職業的草稿技能。");};
  }
  function close(){if(disposed)return;disposed=true;mobile.removeEventListener("change",viewport);document.removeEventListener("keydown",keyboard,true);root.remove();previousFocus?.isConnected&&previousFocus.focus();onClose();}
  function keyboard(event){
    if(event.key==="Escape"){event.stopImmediatePropagation();event.preventDefault();close();}
    if(event.key==="Tab"){
      const items=[...root.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(node=>node.getClientRects().length),first=items[0],last=items.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    }
  }
  const viewport=()=>{manualOpen=!mobile.matches;memory.querySelector("details").open=manualOpen;};
  mobile.addEventListener("change",viewport);
  root.querySelector("[data-close]").onclick=close;
  apply.onclick=()=>attempt(()=>{const valid=builds.apply(draft);onApply(valid);close();});
  root.querySelectorAll("[data-tab]").forEach(button=>button.onclick=()=>{tab=button.dataset.tab;render();});
  document.addEventListener("keydown",keyboard,true);renderMemory();render();if(notice)tell(notice);root.querySelector('[data-tab="stats"]').focus();
  return {close};
}
