import { warRanking } from "./standalone-guild-war-ranking.js";
import {warProgress} from "./standalone-guild-war-progress.js";
import {CENTER,HALL,CELL,RESPAWN,targetNid,warXpNext,MAX_PERSONAL_LEVELS} from "./standalone-guild-war-rules.js";

// The castle renderer owns the model, its depth testing and its disposal.
function emperium(game,assets){
  const model=game.world3d.addSceneryModels(assets,[0],CENTER.x,CENTER.y);
  model.name="guild-war-emperium";
  model.scale.setScalar(2); // Visual only. The attack target keeps its original radius.
  const ground=model.position.y;
  const light=model.children[0].material.uniforms.ambient.value;
  let lastHit=-Infinity;
  return {
    hit(){lastHit=game.time;},
    hide(){model.visible=false;},
    update(){
      model.rotation.y=game.time*.65;
      model.position.y=ground+7+Math.sin(game.time*2)*5;
      light.setScalar(.55+Math.max(0,.45-(game.time-lastHit)*2.5));
    },
  };
}

export function metalWaitText(seconds,defense){
  return seconds+" 秒後"+(defense?"敵方":"")+"可攻擊華麗金屬";
}

function makeHud(game,session,emblem,quit){
  const hud=document.getElementById("hud");
  const group=document.createElement("div");
  group.id="guild-war-hud";
  group.innerHTML='<button type="button" class="ro-btn small war-focus">鎖定金屬</button>'+
    '<button type="button" class="ro-btn small war-ranks" aria-expanded="false">戰況</button>'+
    '<button type="button" class="ro-btn small war-leave">離場</button>'+
    '<div class="war-progress"></div><div class="war-metal-wait" role="timer" hidden><span></span></div>'+
    '<div class="war-list ro-window" hidden></div>';
  const protection=group.querySelector(".war-metal-wait"),waitLabel=protection.firstElementChild;
  const progress=group.querySelector(".war-progress"),cost=document.getElementById("chest-cost");
  const list=group.querySelector(".war-list"),button=group.querySelector(".war-ranks");
  const details=document.createElement("div");
  details.className="war-progress-details";
  const focus=group.querySelector(".war-focus");
  group.querySelector(".war-leave").onclick=quit;
  button.onclick=()=>{list.hidden=!list.hidden;button.setAttribute("aria-expanded",String(!list.hidden));};
  const countdown=document.createElement("div");
  countdown.id="guild-war-respawn";
  countdown.hidden=true;
  countdown.setAttribute("role","status");
  countdown.innerHTML='<span>已陣亡</span><strong>復活倒數 <b></b> 秒</strong><i aria-hidden="true"></i>';
  const seconds=countdown.querySelector("b");
  hud.append(group,countdown);
  const objective={def:{boss:"mvp",name:"華麗金屬",id:"emperium"},maxHp:session.maxMetal,hp:session.metal};
  const bar=document.getElementById("boss-bar");
  let rows=session.rows;
  const name=id=>rows.find(r=>r.id===id)?.name??"無";
  function rank(next){
    rows=next;
    list.replaceChildren(details,warRanking(rows,emblem));
    if(session.holdPoints){
      const note=document.createElement("small");
      note.textContent="整點時的守方另得 "+session.holdPoints+" 分，尚未計入。";
      list.append(note);
    }
  }
  rank(rows);
  return {focus,rank,name,
    growth({base,bonus,limit,floor,personalXP}){
      const used=game.chestsOpened,free=Math.max(0,floor-used);
      const message="戰場 Lv."+base+"　個人 +"+bonus+"　寶箱 "+used+"/"+limit;
      const price=free?"保底 "+free+" 箱":used>=limit?"寶箱已滿":"寶箱 "+game.chestCost()+" z";
      if(progress.textContent!==message)progress.textContent=message;
      if(!list.hidden){
        const personal=bonus===MAX_PERSONAL_LEVELS?"已達上限":Math.floor(personalXP)+" / "+warXpNext(game.level);
        const info="全場經驗 "+game.exp+" / "+game.expNext+"　個人經驗 "+personal+
          "\n保底 "+floor+" 箱　已開 "+used+" / "+limit+" 箱";
        if(details.textContent!==info)details.textContent=info;
      }
      if(cost.textContent!==price)cost.textContent=price;
    },
    status(packet,defense,locked,respawnMs,metalWait){
      objective.hp=packet.hp;
      game.events.onBosses([objective]);
      const title=bar.querySelector(".boss-name span:last-child");
      const hp=Math.ceil(packet.hp)+" / "+objective.maxHp;
      if(title)title.textContent="華麗金屬　"+hp;
      group.dataset.hp=Math.ceil(packet.hp);
      button.textContent=(title?"戰況":"金屬 "+Math.ceil(packet.hp))+" · "+name(packet.holder);
      button.title="華麗金屬 "+hp+"　防守 "+name(packet.holder);
      countdown.hidden=respawnMs<=0;
      if(respawnMs>0){
        const left=String(Math.ceil(respawnMs/1000));
        if(seconds.textContent!==left)seconds.textContent=left;
        countdown.style.setProperty("--remaining",Math.min(1,respawnMs/RESPAWN));
      }
      focus.disabled=defense||respawnMs>0||metalWait>0;
      protection.hidden=!metalWait;
      const message=metalWait?metalWaitText(metalWait,defense):"";
      if(waitLabel.textContent!==message)waitLabel.textContent=message;
      focus.textContent=metalWait>0?"金屬無敵":defense?"防守金屬":locked?"解除鎖定":"鎖定金屬";
      focus.title=metalWait>0?"華麗金屬無敵中，剩餘 "+metalWait+" 秒":defense?"守方不能攻擊華麗金屬":"";
    },
    destroy(){game.events.onBosses([]);group.remove();countdown.remove();},
  };
}

export function mountNativeWar({game:g,session,build,native,emblem,send,quit}){
  const me=session.me, people=new Map(),targets=new Map(),byNid=new Map(),hits=new Map(),attacks=new Map();
  const metal=emperium(g,native.emperium);
  const hud=makeHud(g,session,emblem,quit);
  let epoch=session.epoch,life=session.spawn[6],host=false,active=true,loaded=false;
  let world,nextRoster,received=performance.now(),lastSend=-Infinity,seq=0,healing=0,selected=null,casts=[],receipts=[];
  let myGuild,oldHp=session.metal,support=[],pendingLabel;
  const mates=new Map();
  const notify=copy=>g.events.onAnnounce(copy);
  const t=()=>world?world.at+performance.now()-received:session.now;
  const remaining=()=>Math.max(0,(session.end-t())/1000);
  const moveTo=g.moveTo.bind(g);
  const resetPos=row=>{
    g.player.x=row[1];g.player.y=row[2];g.movePath=null;
    g.releaseKeys();g.walk.updateFlow(row[1],row[2]);g.updateCamera();
  };
  resetPos(session.spawn);
  // Keep the server's issued HP as the unit for the entire seat. Levels and
  // chest items change effective HP only in this scene. All incoming health
  // and outgoing receipts/heals cross the same conversion boundary.
  const baseHp=g.stats.maxHp,issuedHp=build.mhp;
  const hpScale=()=>g.stats.maxHp/issuedHp;
  const recompute=g.recomputeStats.bind(g);
  g.recomputeStats=()=>{
    const ratio=g.hp/g.stats.maxHp;
    recompute();
    g.stats.maxHp=Math.max(1,Math.round(issuedHp*g.stats.maxHp/baseHp));
    g.hp=ratio*g.stats.maxHp;
  };
  g.stats.maxHp=issuedHp;
  g.hp=session.spawn[3];
  Object.assign(g,{bounds:{...HALL},openingDue:false,closeAt:-1,lootUntil:-1,mvpUntil:-1,
    autoPick:false,autoDeity:false,autoChest:false});
  // The server spawns monsters. Only pickups owned by this run are allowed.
  g.spawn=()=>{};
  const drop=g.dropPickup.bind(g);
  // The shared ledger rolls the chest drop; the native engine rolls the rest.
  const allowed=new Set(["gem_blue","gem_yellow","gem_red","zeny","magnet","meat"]);
  const growth=warProgress(g,session,native,send);
  g.dropPickup=(kind,...args)=>{if(allowed.has(kind))drop(kind,...args);};
  g.perksMax=g.perksLeft={revive:0,banish:0,banish_up:0,reroll:0,reroll_card:0,focus:0};
  g.revivesUsed=Number.MAX_SAFE_INTEGER;
  const nativeDeath=g.killEnemy.bind(g);
  g.killEnemy=(enemy,...args)=>{
    if(enemy.warId===undefined)return nativeDeath(enemy,...args);
    // The ledger retires the shared instance. An individual player's overkill
    // must not hide it on this client or create loot before the next frame.
    if(enemy.hp<=0)enemy.hp=1;
  };
  const nearest=g.nearestEnemies.bind(g);
  g.nearestEnemies=(limit,range)=>{
    const result=nearest(limit,range),target=targets.get(selected);
    if(!target||target.dead||!limit||Math.hypot(target.x-g.player.x,target.y-g.player.y)>=range)return result;
    return [target,...result.filter(e=>e!==target)].slice(0,limit);
  };
  const origin=g.chaseTarget.bind(g);
  g.chaseTarget=enemy=>{
    let best=origin(enemy),distance=best.dead?Infinity:Math.hypot(enemy.x-best.x,enemy.y-best.y);
    for(const other of people.values()){
      if(!other.online||!other.hp||!other.avatar.player)continue;
      const d=Math.hypot(other.avatar.x-enemy.x,other.avatar.y-enemy.y);
      if(d<distance){best=other.avatar.player;distance=d;}
    }
    return best;
  };
  function focus(id){
    selected=selected===id?null:id;
    if(selected!==0)return;
    const x=CENTER.x,y=CENTER.y+52;
    moveTo(x,y);
    // The shortest path from the wings hugs the walls. The native guide
    // route leaves space for turns between server movement samples.
    if(g.movePath?.length>1){
      const legs=g.walk.route(g.player.x,g.player.y,x,y);
      if(legs?.length===1&&legs[0].every(p=>g.walk.walkable(p.x,p.y)))g.movePath=legs[0];
    }
  }
  hud.focus.onclick=()=>focus(0);
  g.moveTo=(x,y)=>{
    if(g.player.dead)return;
    const target=[...targets.values()].find(e=>Math.hypot(e.x-x,e.y-y)<(e.warId===0?62:24));
    if(target)selected=target.warId;
    moveTo(x,y);
  };
  const onCast=g.onSkillCast.bind(g);
  g.onSkillCast=weapon=>{
    onCast(weapon);
    if(active&&!g.player.dead&&casts.length<8)casts.push(native.cast(g,weapon));
  };
  for(const method of ["healPlayer","trickleHeal"]){
    const run=g[method].bind(g);
    g[method]=(...args)=>{
      const before=g.hp;
      run(...args);
      if(g.hp>before){healing+=(g.hp-before)/hpScale();g.hp=before;}
    };
  }
  g.shareParty=effect=>{if(!g.player.dead&&support.length<8)support.push(effect);};
  const number=g.addNumber.bind(g);
  g.addNumber=(amount,x,y,...rest)=>{
    // Suppress the preliminary full hit on a player. The server delivers the
    // credited damage after the opponent has applied native defenses.
    const hide=pendingLabel && pendingLabel.x===x && pendingLabel.y===y;
    pendingLabel=null;
    if(!hide)return number(amount,x,y,...rest);
  };
  // Trigger the same evasion, incoming-hit, guard, healing and card code as
  // expeditions. Only the server can actually remove HP and award a kill.
  function incoming(hit){
    if(hit.life!==life||g.player.dead)return;
    const before=g.hp;
    g.hurtPlayer(hit.amount,targets.get(hit.from));
    const loss=Math.max(0,before-g.hp)/hpScale();
    g.hp=before;
    receipts.push([hit.id,loss]);
  }
  function remove(id){
    const target=targets.get(id);
    if(!target)return;
    targets.delete(id);byNid.delete(target.nid);hits.delete(id);
    if(selected===id)selected=null;
    if(id<0)g.replicaDeath(target);
    else{target.removed=true;target.killed=true;target.setState("dead");target.view.visible=false;}
  }
  function ensure(id,kind,x,y,hp,mhp,elite=false){
    let target=targets.get(id);
    if(!target){
      const nid=targetNid(id);
      if(id<0){
        g.netSpawn(nid,kind,elite,mhp,x,y,hp);
        target=g.enemies.find(e=>e.nid===nid);
      }else{
        target=g.spawnEnemy("orc_warrior",1,false,{x,y});
        target.nid=nid;
        target.def={...target.def,id:id===0?"emperium":"pvp_player",name:id===0?"華麗金屬":people.get(id).name,
          speed:0,damage:0,exp:0,hp:mhp,radius:id===0?34:17};
        target.damage=0;target.maxHp=mhp;target.view.visible=false;
      }
      if(!target)return;
      target.warId=id;
      targets.set(id,target);byNid.set(nid,target);
    }
    target.hp=hp;
    return target;
  }
  function roster(packet,events){
    hud.rank(packet.rows);
    const present=new Set();
    for(const row of packet.entities){
      present.add(row.id);
      if(row.id===me){myGuild=row.guild;continue;}
      const current=people.get(row.id);
      if(current){
        // A short leave keeps the same seat, even after a wardrobe change.
        if(current.avatar && JSON.stringify(current.look)!==JSON.stringify(row.look)){
          current.look=row.look;
          current.avatar.setLook(row.look);
        }
        continue;
      }
      const other={...row};
      if(row.id>0){
        const label=document.createElement("div");
        label.className="run-mate war-name";
        const title=document.createElement("b"),bar=document.createElement("i");
        title.textContent=hud.name(row.guild)+" · "+row.name;
        bar.append(document.createElement("span"));label.append(title,bar);
        document.getElementById("run-labels").append(label);
        other.avatar=native.avatar(g,row,label);
      }
      people.set(row.id,other);
    }
    // Each roster precedes its matching frame. Credit a disappearing monster
    // once, before its native instance (including position and elite flag) goes.
    for(const event of events){
      if(event.kind!=="slain"||event.by!==me||!(event.id<0)||present.has(event.id))continue;
      const enemy=targets.get(event.id);
      if(!enemy||enemy.netPaid)continue;
      enemy.netPaid=true;
      g.kills++;
      g.killsBy.set(enemy.def.id,(g.killsBy.get(enemy.def.id)??0)+1);
      growth.reward(enemy,event);
    }
    for(const [id,record] of people)if(!present.has(id)){
      remove(id);record.avatar?.destroy();people.delete(id);mates.delete(id);
    }
  }
  function receive(packet){
    if(growth.receive(packet))return;
    if(packet.t==="roster"){nextRoster=packet;return;}
    if(packet.t!=="frame"||packet.start!==session.start)return;
    world=packet;received=performance.now();
    if(!loaded)return;
    const own=packet.entities.find(row=>row[0]===me);
    if(!own)return;
    if(nextRoster){roster(nextRoster,packet.events);nextRoster=null;}
    const picking=g.state==="levelup";
    // Rejoining after a death can already have the new life number. The
    // authoritative HP still needs to restore the local character in that case.
    if(life!==own[6] || (own[3]>0 && g.player.dead)){
      life=own[6];hits.clear();receipts=[];healing=0;
      if(own[3]>0 && g.player.dead)g.perkRevive();
      resetPos(own);
    }
    if(!own[3]&&!g.player.dead){
      // Resolve any movement still in flight before displaying the countdown.
      resetPos(own);
      g.player.die();
      casts=[];support=[];hits.clear();healing=0;selected=null;
    }
    if(Math.hypot(g.player.x-own[1],g.player.y-own[2])>170)resetPos(own);
    g.hp=own[3]/issuedHp*g.stats.maxHp;
    host=packet.host===me;
    const defense=packet.holder===myGuild;
    if(epoch!==packet.epoch){epoch=packet.epoch;remove(0);native.capture(g,CENTER);}
    // Keep the scenery visible without exposing an auto-attack or AoE target.
    const metalWait=Math.max(0,Math.ceil(((packet.metalProtectedUntil??0)-packet.at)/1000));
    if(defense||metalWait)remove(0);
    else ensure(0,null,CENTER.x,CENTER.y,packet.hp,session.maxMetal);
    for(const [id,x,y,hp,face,,spawn,attack,ready] of packet.entities){
      if(id===me)continue;
      const other=people.get(id);if(!other)continue;
      other.hp=hp;
      if(id<0){
        const monster=ensure(id,other.kind,x,y,hp,other.mhp,other.elite);
        if(monster&&!host)g.netUpdate(monster,x,y,hp,attack>packet.at-300?1:0,0,false);
      }else{
        other.online=!!ready;other.life=spawn;
        if(ready&&other.guild===myGuild)mates.set(id,other);
        else mates.delete(id);
        const peer=other.avatar,alive=ready&&hp>0;
        if(!other.positioned){peer.x=x;peer.y=y;peer.samples.length=0;other.positioned=true;}
        peer.push(x,y,face);
        peer.label.hidden=!alive;
        peer.label.classList.toggle("war-rival",other.guild!==myGuild);
        peer.label.querySelector("i span").style.width=100*hp/other.mhp+"%";
        if(peer.player){
          peer.player.view.visible=!!ready;
          if(!hp&&!peer.player.dead)peer.player.die();
          if(alive&&peer.player.dead)peer.player.revive();
        }
        if(!alive||other.guild===myGuild)remove(id);
        else ensure(id,null,x,y,hp,other.mhp);
      }
    }
    for(const event of packet.events){
      if(event.kind==="hurt"&&event.to===me)incoming(event);
      if(event.kind==="support"&&event.from!==me&&myGuild===event.guild)
        g.receiveParty(event.effect,event.x,event.y);
      if(event.kind==="impact"&&event.from===me&&event.amount>0){
        const target=people.get(event.to)?.avatar;
        if(target)number(Math.round(event.amount),target.x,target.y,82,0xffda76,1.65);
      }
      if(event.kind==="control"&&event.to<0&&host){
        const e=targets.get(event.to);
        if(e){e.stunUntil=Math.max(e.stunUntil,g.time+event.stun);e.slowUntil=Math.max(e.slowUntil,g.time+event.slow);}
      }
      if(event.kind==="control"&&event.to===me){
        if(event.slow)g.addBuff("slow",.5,event.slow);
        if(event.stun)g.addBuff("silence",1,event.stun);
      }
      if(event.kind==="cast"&&event.from!==me){
        const other=people.get(event.from);
        if(other?.avatar?.player){
          other.avatar.player.attack();
          other.avatar.cast(event.cast,byNid,me);
        }
      }
      if(event.kind==="capture")notify(event.guild+" 攻佔華麗金屬"+(event.captures ? " · 累計 "+event.captures+" 次" : "")+" · "+event.by);
      if(event.kind==="kill")g.events.onLoot(event.by+" 擊倒 "+event.victim);
      if(event.kind==="revive"&&event.to===me)native.capture(g,g.player);
    }
    if(packet.hp<oldHp)metal.hit();
    oldHp=packet.hp;
    hud.status(packet,defense,selected===0,Math.max(0,own[5]-packet.at),metalWait);
    g.guildWar.waiting=packet.paused;
    g.state=picking?"levelup":packet.paused?"partywait":"playing";
    growth.sync(packet);
  }
  function update(dt){
    if(!active||!loaded||g.guildWar.captured)return;
    metal.update();
    growth.update();
    hud.growth(growth);
    for(const [id,other] of people){
      if(!other.avatar||!other.positioned)continue;
      const a=other.avatar;
      a.update(dt);
      if(a.player)a.player.warPeer=id;
      native.place(g,a);
      const target=targets.get(id);
      if(target){target.x=a.x;target.y=a.y;}
    }
    if(performance.now()-lastSend<85)return;
    lastSend=performance.now();
    const mobs=[];
    if(host)for(const [id,e] of targets)if(id<0)mobs.push([id,Math.round(e.x),Math.round(e.y),e.sprite.dir??0,attacks.get(id)??0]);
    send({t:"native",seq:++seq,life,x:g.player.x,y:g.player.y,face:native.face(g.player),
      hits:[...hits.values()].slice(0,64),casts,receipts,heal:healing,mobs,support});
    support=[];pendingLabel=null;
    casts=[];receipts=[];healing=0;hits.clear();attacks.clear();
  }
  function strike(enemy,amount){
    if(!active||!loaded||g.player.dead||!(amount>0)||!Number.isFinite(amount))return;
    const id=enemy.warId;
    if(targets.get(id)!==enemy)return;
    if(id>0)pendingLabel=enemy;
    const hit=hits.get(id)??[id,0,id===0?epoch:people.get(id)?.life??0,0,0];
    hit[1]+=amount;
    hit[3]=Math.max(hit[3],enemy.stunUntil-g.time,enemy.freezeUntil-g.time);
    hit[4]=Math.max(hit[4],enemy.slowUntil-g.time);
    hits.set(id,hit);
  }
  function destroy(){
    if(!active)return;
    active=false;
    for(const p of people.values())p.avatar?.destroy();
    people.clear();targets.clear();hud.destroy();
  }
  g.state="partywait";
  g.pvp={remaining,destroy};
  g.guildWar={strike,quit,update,me,mates,growth,
    drawMinimap(ctx,project,scale,size){
      // The castle minimap image only covers the story's outdoor section.
      // Fill the palace using the native walk mask and native zoom projection.
      ctx.save();
      ctx.fillStyle="#253044";ctx.fillRect(0,0,size,size);
      const [x0,y0]=project(0,0),cell=project(CELL,0)[0]-x0;
      ctx.fillStyle="#c1b097";
      for(let y=15;y<100;y++)for(let x=50;x<90;x++){
        if(g.walk.mask[y*g.walk.w+x])ctx.fillRect(x0+x*cell,y0+y*cell,cell+.5,cell+.5);
      }
      for(const p of people.values())if(p?.avatar&&p.online&&p.hp){
        const [x,y]=project(p.avatar.x,p.avatar.y);
        ctx.fillStyle=p.guild===myGuild?"#2d71db":"#ba152c";ctx.beginPath();ctx.arc(x,y,3*scale,0,Math.PI*2);ctx.fill();
      }
      const [x,y]=project(CENTER.x,CENTER.y);
      ctx.translate(x,y);ctx.rotate(Math.PI/4);ctx.fillStyle="#ffdd62";ctx.strokeStyle="#865216";
      ctx.fillRect(-3*scale,-3*scale,6*scale,6*scale);ctx.strokeRect(-3*scale,-3*scale,6*scale,6*scale);
      ctx.restore();
    },
    follow(enemy,dt,ms){
      if(enemy.warId===undefined)return false;
      if(enemy.warId<0){
        if(host)return false;
        g.followHost(enemy,dt);enemy.updateView(ms,g.time);
      }else{enemy.view.visible=false;enemy.kx=enemy.ky=0;}
      return true;
    },
    melee(enemy,player){attacks.set(enemy.warId,player.warPeer??me);},
  };
  return {receive,notify,destroy,
    start(){loaded=true;update(0);},
    reconnect(next){
      growth.reconnect(next);
      seq=0;life=next.spawn[6];hits.clear();casts=[];receipts=[];attacks.clear();support=[];healing=0;
      resetPos(next.spawn);update(0);
    },
    captured(){
      g.guildWar.captured=g.guildWar.waiting=true;
      g.releaseKeys();g.movePath=null;
      remove(0);metal.hide();
      g.events.onBosses([]);
    },
    suspend(){
      g.releaseKeys();g.movePath=null;g.guildWar.waiting=true;
      if(g.state!=="levelup")g.state="partywait";
    },
  };
}
