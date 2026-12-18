import {createPvpTimedChests} from "./standalone-pvp-chests.js";
import {pvpBattleScript,pvpNaturalGrowth,pvpSpeedGrowth,pvpGemGrowth,pvpGemReward} from "./standalone-pvp-balance.js";
import {PVP_SECONDS,pvpMonster,applyPvpMonster,PVP_STATS,pvpRoomLimit,pvpFormat,pvpTeamSize,pvpRulesName,pvpCharacterBattle,PVP_FAIR_UI_ENABLED,PVP_MAP_NAME,PVP_TIMED_CHEST_VALUE} from "./standalone-pvp-protocol.js";

export function mountPvpBattle({game,coop,client,room,jobName,onFinish,onAbort,onStarted=()=>{},onConfigure=()=>{},openingCurve}) {
  const originalScript=game.script;
  const team=room.members.find(m=>m.mid===client.me).team;
  const roster=room.members;
  let snapshot=null,receivedAt=performance.now(),finished=false,destroyed=false,lastState=0,lastKills=0;
  const outbox=new Map(),applied=new Set(),pending=new Map(),receivedSpawns=new Map();
  const panel=document.createElement("section");panel.id="pvp-scoreboard";panel.className="ro-window";panel.setAttribute("aria-label","PVP 比賽狀態");
  const heading=document.createElement("b"),score=document.createElement("p"),enemies=document.createElement("div"),status=document.createElement("p");
  heading.textContent=`${pvpFormat(room)} ${pvpRulesName(room)} · ${PVP_MAP_NAME} · 等待 ${pvpRoomLimit(room)} 人載入`;score.textContent="10:00 · 比生還人數，再比擊殺";
  status.className="pvp-status";status.setAttribute("role","status");
  const configure=document.createElement("button");configure.type="button";configure.className="ro-btn small";configure.dataset.pvpConfigure="";configure.textContent=pvpCharacterBattle(room)?"查看出戰配置":"PVP 開場配置";configure.onclick=()=>{game.releaseKeys();onConfigure();};
  configure.hidden=!PVP_FAIR_UI_ENABLED&&!pvpCharacterBattle(room);
  panel.append(heading,score,enemies,status,configure);document.getElementById("hud").append(panel);
  const rows=roster.filter(m=>m.team!==team).map(m=>{
    const row=document.createElement("div"),name=document.createElement("span"),health=document.createElement("meter"),value=document.createElement("small");
    row.className="pvp-opponent";name.textContent=`${m.name} · ${jobName(m.look)}`;health.min=0;health.max=1;health.value=1;health.setAttribute("aria-label",`${m.name} 血量`);
    row.append(name,health,value);enemies.append(row);return {mid:m.mid,health,value};
  });
  game.pvp={team,remaining:()=>PVP_SECONDS-elapsed(),destroy};
  // Remove expedition endings and bosses; the match clock is the only ending.
  game.script=pvpBattleScript(game.script,openingCurve);game.mvpUntil=-1;
  const originalDifficulty=game.difficulty;
  game.difficulty={...originalDifficulty};
  const takeHost=game.takeHost.bind(game);
  game.takeHost=()=>{takeHost();game.bossArena=false;};
  game.nextBoss=0;game.rareId=null;game.rareAsk=null;game.nextHordeAt=1e9;
  game.stats.revives=0;game.revivesUsed=Number.MAX_SAFE_INTEGER;
  game.revivePlayer=()=>{};
  // Skill chests are part of the current battle's build, not persistent loot.
  const dropPickup=game.dropPickup.bind(game),equipmentDrops=new Set(["loot","card","egg","drop","mystery"]);
  game.dropPickup=(kind,...args)=>{if(!equipmentDrops.has(kind))return dropPickup(kind,...args);};
  const spawnEnemy=game.spawnEnemy.bind(game),spawn=game.spawn.bind(game),killEnemy=game.killEnemy.bind(game);
  const onGameOver=game.events.onGameOver;
  coop.end=(_,message)=>{if(message&&!finished){finished=true;game.state="over";onAbort(message);}};
  game.events.onGameOver=()=>{if(!finished)game.state="playing";};
  const elapsed=()=>snapshot?.startAt===null||!snapshot?0:Math.max(0,Math.min(PVP_SECONDS,(snapshot.serverNow+performance.now()-receivedAt-snapshot.startAt)/1000));
  function gemReward(enemy){
    const seconds=elapsed(),index=originalScript.waves.findIndex(w=>seconds>=w.from&&seconds<w.to);
    const reference=game.waveRef?.[index<0?game.waveRef.length-1:index];
    const ratio=game.mixPool&&enemy.def.exp>0&&reference?reference.exp/enemy.def.exp:1;
    return pvpGemReward(originalScript,seconds,!!enemy.pvpExtra,ratio);
  }
  let injecting=false;
  game.spawnEnemy=(...args)=>{
    const enemy=spawnEnemy(...args);
    if(enemy){
      enemy.gemMult*=pvpGemGrowth(originalScript,elapsed())*(injecting?.5:1);
      if(!injecting){
        const stats=pvpMonster(enemy),growth=pvpNaturalGrowth(elapsed());
        stats.hp*=growth.hp;stats.damage*=growth.damage;
        applyPvpMonster(enemy,stats);
      }
    }
    return enemy;
  };
  game.spawn=dt=>{
    // The ordinary population budget counts ordinary monsters only.
    const extras=game.enemies.filter(e=>e.pvpExtra),ordinary=game.enemies.filter(e=>!e.pvpExtra);
    game.enemies=ordinary;
    try{return spawn(dt);}finally{game.enemies.push(...extras);}
  };
  game.killEnemy=(enemy,...args)=>{
    const count=coop.isHost&&!enemy.killed&&!enemy.trap&&!finished&&elapsed()<PVP_SECONDS;
    const monster=count?pvpMonster(enemy):null;
    if(count&&!enemy.nid)enemy.nid=coop.nextNid++;
    if(!enemy.killed&&!enemy.trap)enemy.gemMult=gemReward(enemy);
    const result=killEnemy(enemy,...args);
    if(count&&enemy.killed)outbox.set(enemy.nid,{nid:enemy.nid,monster});
    return result;
  };
  // Carry complete combat strength and delivery receipts into the team's replica.
  // This preserves fractional current strength and delivery receipts after captain handoff.
  const link=coop.link;let mobsPublished=false,openingTimedChest=null;
  const timedChests=createPvpTimedChests({game,coop,client,publish:()=>{mobsPublished=false;coop.sendMobs();return mobsPublished;}});
  const tryOpenChest=game.tryOpenChest.bind(game);
  game.tryOpenChest=(pickup,...args)=>{const previous=openingTimedChest;openingTimedChest=pickup.kind==="chest"&&pickup.value===PVP_TIMED_CHEST_VALUE?pickup.nid:null;try{return tryOpenChest(pickup,...args);}finally{openingTimedChest=previous;}};
  coop.link={get online(){return link.online;},say:link.say,close:link.close,shareLoot:link.shareLoot,send(data){
    if(data.k==="chest"&&openingTimedChest){timedChests.consume(openingTimedChest);data={...data,pct:openingTimedChest};}
    if(data.k==="mobs"){
      const byId=new Map(game.enemies.map(e=>[e.nid,e]));
      data={...data,ps:data.n.map(row=>{const e=byId.get(row[0]);const s=pvpMonster(e);return [row[0],s.damage,s.speed,s.def,s.mdef,e.pvpExtra?1:0,e.pvpWave??0,e.pvpWaveIndex??0,e.maxHp];}),pb:[...byId.values()].filter(e=>e.pvpBase).map(e=>[e.nid,...PVP_STATS.map(key=>e.pvpBase[key])]),pv:[...applied].slice(-1024),ptc:timedChests.receipts(),poc:timedChests.opened(),pnx:coop.nextNid,pk:[...outbox.values()].slice(0,256)};
    }
    const sent=link.send(data);if(data.k==="mobs")mobsPublished=sent;return sent;
  }};
  const applyMobs=coop.applyMobs.bind(coop);
  coop.applyMobs=data=>{
    timedChests.restoreOpened(data.poc);
    // A former host has dead local copies after dropHostedWorld. Sweep those
    // before netPickup's ID check so the new host can restore unopened boxes.
    if(data.pn?.length){game.sweepPickups();data={...data,pn:data.pn.filter(row=>timedChests.permitsPickup(row[0]))};}
    applyMobs(data);
    if(data.pnx)coop.nextNid=Math.max(coop.nextNid,data.pnx);
    const byId=new Map(game.enemies.map(e=>[e.nid,e]));
    for(const [nid,damage,speed,def,mdef,extra,wave,index,maxHp] of data.ps??[]){const e=byId.get(nid);if(e){const hp=e.hp;applyPvpMonster(e,{hp:maxHp??e.maxHp,damage,speed,def,mdef});e.hp=Math.min(hp,e.maxHp);e.pvpExtra=extra===1;e.pvpWave=wave;e.pvpWaveIndex=index;if(e.pvpWave){if(!receivedSpawns.has(e.pvpWave))receivedSpawns.set(e.pvpWave,new Set());receivedSpawns.get(e.pvpWave).add(e.pvpWaveIndex);}}}
    for(const [nid,...values]of data.pb??[]){const enemy=byId.get(nid);if(enemy)enemy.pvpBase=Object.fromEntries(PVP_STATS.map((key,index)=>[key,values[index]]));}
    for(const id of data.pv??[])applied.add(id);
    timedChests.restore(data.ptc);
    for(const kill of data.pk??[])outbox.set(kill.nid,kill);
  };
  // PVP deaths are permanent. Nearby co-op revival and early all-down endings do not apply.
  const updateRow=coop.updateRow.bind(coop),onData=coop.onData.bind(coop);
  coop.updateRow=(mate,...args)=>{updateRow(mate,...args);if(mate.down)mate.row.querySelector(".bar > span").textContent="已陣亡";};
  coop.onData=(from,data)=>{
    if(data?.k==="chest"&&from===coop.host&&data.pct)timedChests.consume(data.pct);
    const mate=coop.mates.get(from),onLoot=game.events.onLoot;
    if(data?.k==="me"&&data.down&&mate&&!mate.down)game.events.onLoot=()=>onLoot(`${mate.avatar.name} 已陣亡，無法復活。`);
    try{return onData(from,data);}finally{game.events.onLoot=onLoot;}
  };
  coop.updateDown=()=>{coop.revive=0;if(game.player.dead)status.textContent=pvpTeamSize(room)===1?"你已陣亡，等待比賽結束。":"你已陣亡；可觀戰隊友，等待比賽結束。";};
  coop.holdStart=()=>{
    if(snapshot?.startAt!==null&&snapshot&&snapshot.serverNow+performance.now()-receivedAt>=snapshot.startAt){const started=coop.started;coop.begin();if(!started)onStarted();}
    else{game.state="partywait";coop.waitEl.classList.remove("hidden");coop.waitEl.classList.add("big");coop.waitEl.textContent=snapshot?.preparing?.length?"玩家正在載入／配置，完成後重新倒數…":"等待雙方載入與比賽倒數…";}
  };
  function render(){
    if(!snapshot)return;
    configure.textContent=pvpCharacterBattle(room)?"查看出戰配置":coop.started?"設定下場 PVP":"PVP 開場配置";
    const left=Math.ceil(PVP_SECONDS-elapsed());
    heading.textContent=`${pvpFormat(room)} ${pvpRulesName(room)} · ${PVP_MAP_NAME} · ${Math.floor(left/60)}:${String(left%60).padStart(2,"0")}`;
    const mine=snapshot.teams[team],other=snapshot.teams[1-team];
    score.textContent=`我方 ${mine.survivors} 人 / ${mine.kills} 殺 · 對手 ${other.survivors} 人 / ${other.kills} 殺`;
    for(const row of rows){const p=other.players.find(p=>p.mid===row.mid);row.health.max=p.mhp;row.health.value=p.hp;row.value.textContent=!p.online?"連線中斷":p.down?"已陣亡":`${Math.ceil(p.hp)} / ${Math.ceil(p.mhp)}`;}
    if(!game.player.dead){const count=mine.waves.reduce((sum,w)=>sum+w.count,0);status.textContent=count?`對手送來 ${count} 隻強化怪 · 三秒後抵達`:"送怪血量 +10%、攻擊 +5%，每次疊加；每10秒每隊1寶箱";}
  }
  function receive(message){
    if(destroyed)return;
    if(message.t==="pvp"){
      snapshot=message.d;receivedAt=performance.now();render();
      if(snapshot.teams[team].players.find(p=>p.mid===client.me)?.down&&!game.player.dead){game.hp=0;game.player.die();}
      coop.nextNid=Math.max(coop.nextNid,snapshot.teams[team].lastNid+1);
      if(snapshot.cancelled&&!finished){finished=true;coop.over=true;game.state="over";onAbort(snapshot.cancelled);}
      if(snapshot.result&&!finished){
        finished=true;coop.over=true;game.state="over";game.releaseKeys();coop.waitEl.classList.add("hidden");
        game.pvp.result=snapshot.result;onFinish(snapshot.result,team);
      }
    }else if(message.t==="pvpChest")timedChests.receive(message.d?.id);
    else if(message.t==="pvpKillsAck")for(const id of message.ids)outbox.delete(id);
    else if(message.t==="pvpWave"&&!applied.has(message.d.id)&&!pending.has(message.d.id))pending.set(message.d.id,{monsters:message.d.monsters,index:0,spawned:[]});
    else if(message.t==="pvpWave"&&applied.has(message.d.id)&&coop.isHost)client.sendPvp({t:"pvpAck",id:message.d.id});
  }
  const unsubscribe=client.onPvp(receive);
  const update=coop.update.bind(coop);
  coop.update=dt=>{
    if(finished||destroyed)return;
    game.difficulty.speed=originalDifficulty.speed*pvpSpeedGrowth(elapsed());
    update(dt);
    if(finished||destroyed)return;
    game.closeAt=game.lootUntil=-1;
    render();
    // Native population selection uses the shared match age even while choosing cards.
    game.waveStart=game.time-elapsed()-game.hostLag;
    if(!coop.isHost||!coop.started)return;
    if(elapsed()<PVP_SECONDS)timedChests.update();
    const time=performance.now();
    if(time-lastState>=200){
      lastState=time;
      const previous=snapshot?.teams[team].players??[];
      const players=roster.filter(m=>m.team===team).map(m=>{
        const mate=coop.mates.get(m.mid),old=previous.find(p=>p.mid===m.mid);
        return m.mid===client.me?{mid:m.mid,hp:Math.max(0,game.hp),mhp:game.stats.maxHp,down:game.player.dead}:
          {mid:m.mid,hp:mate?.hp??old?.hp??0,mhp:mate?.mhp??old?.mhp??1,down:mate?.down??old?.down??false};
      });
      client.sendPvp({t:"pvpState",players});
    }
    if(outbox.size&&time-lastKills>=100){lastKills=time;client.sendPvp({t:"pvpKills",kills:[...outbox.values()].slice(0,256)});}
    for(const [id,wave] of pending){
      injecting=true;
      try{
        // Retry blocked spawn points without dropping or truncating the wave.
        for(let budget=0;wave.index<wave.monsters.length&&budget<32;budget++){
          if(receivedSpawns.get(id)?.has(wave.index)){wave.index++;continue;}
          const value=wave.monsters[wave.index],enemy=game.spawnEnemy(value.id,1,false);
          if(!enemy)break;
          applyPvpMonster(enemy,value);enemy.pvpExtra=true;enemy.pvpWave=id;enemy.pvpWaveIndex=wave.index;enemy.nid=coop.nextNid++;
          wave.spawned.push(enemy);wave.index++;
        }
      }finally{injecting=false;}
      if(wave.index===wave.monsters.length){
        coop.sendMobs();
        // Only acknowledge once every spawn has been placed on the team transport.
        if(wave.spawned.every(e=>e.dead||coop.known.has(e.nid))){applied.add(id);coop.sendMobs();client.sendPvp({t:"pvpAck",id});pending.delete(id);}
      }
    }
  };
  function destroy(){destroyed=true;unsubscribe?.();panel.remove();game.events.onGameOver=onGameOver;game.difficulty=originalDifficulty;}
  return game.pvp;
}
