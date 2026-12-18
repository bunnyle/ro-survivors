import assert from "node:assert/strict";
import {WAR_CARDS, SLOTS, PVP_RATIO, METAL_HP, CENTER, CELL, freshBuild} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
const save=page=>page.evaluate(()=>[localStorage.getItem("ro-survivors.characters.v1"),localStorage.getItem("ro-survivors.account.v1")]);
// Deliberately interleave the equipment types. Both weapon cards come last.
const fullSet=[4004,4021,4123,4006,4002,4075,4010,4625,4291];

async function checkSockets(dialog,ids,capacity=9){
  const rows=await dialog.locator(".war-rack [data-equipment]").evaluateAll(nodes=>nodes.map(node=>({
    key:node.dataset.equipment,
    name:node.querySelector(".war-socket-gear b").textContent,
    cards:[...node.querySelectorAll("[data-equipped-card]")].map(c=>Number(c.dataset.equippedCard)),
    empty:node.querySelectorAll(".war-socket-empty").length,
  })));
  assert.equal(rows.reduce((total,row)=>total+row.cards.length+row.empty,0),capacity);
  assert.equal(rows.some(row=>row.key==="shield"),capacity===9);
  assert.deepEqual(rows.flatMap(row=>row.cards).sort(),[...ids].sort());
  for(const row of rows){
    assert.ok(row.name);
    assert.equal(row.cards.length+row.empty,SLOTS[row.key][1]);
    for(const id of row.cards)assert.equal(WAR_CARDS[id].slot,row.key);
  }
}

async function checkRanking(table, rows) {
  await table.waitFor();
  const rendered=await table.evaluate(node=>({
    columns:[...node.querySelectorAll("th")].map(cell=>cell.textContent),
    rows:[...node.tBodies[0].rows].map(tr=>[
      tr.cells[0].textContent.replace("👑","").trim(),
      !!tr.querySelector('.war-crown[aria-label="原城主"]'),
      tr.cells[1].textContent,tr.cells[2].textContent,
      tr.cells[3]?.firstChild.textContent??null,tr.querySelector(".war-points small")?.textContent??null,
    ]),
  }));
  const settled=rows.some(r=>r.holdBonus!=null);
  assert.deepEqual(rendered.columns,["公會","攻佔次數","擊殺",...settled?["結算分數"]:[]]);
  assert.deepEqual(rendered.rows,rows.map(r=>[r.name,r.openingOwner,String(r.captures),String(r.kills),
    settled?String(r.score):null,r.holdBonus?"守城 +5":null]));
}

// Drive the real damage ledger through the same native input as a third player.
// Advance only the disposable arena clock between hits, never the browser's.
function attack(war, target, epoch, hits, guild="other") {
  const {id} = war.arena.join(
    {seat:"attacker", guild, name:guild==="other"?"遠征騎士團":"攻城旅團", emblem:5},
    {name:"騎士", look:{job:"swordsman", gender:"m"}},
    {...freshBuild("swordsman"), skills:["magnum","sword_dance","shield_bash","endure"]},
    war.arena.start);
  assert.ok(id);
  for (let seq=1; seq<=hits; seq++) {
    war.advance(2000);
    war.arena.control(id, {t:"native", seq, life:1, hits:[[target,3000,epoch]]});
  }
  war.arena.leave(id);
}

// Speed up a third player's farming on the isolated test server. Every XP
// credit still requires a real kill and an accepted pickup ID.
function farmTo(war,target){
  const arena=war.arena;
  const player=arena.join({seat:"farmer",guild:"other",name:"遠征騎士團",emblem:5},
    {name:"農夫",look:{job:"swordsman",gender:"m"}},
    {...freshBuild("swordsman"),skills:["magnum","sword_dance","shield_bash","endure"]},arena.start);
  assert.ok(player.id);
  // Walk the fixture player out of its random corner into range of all gates.
  const [,x,y]=player.spawn,dy=y<CENTER.y?5*CELL:-5*CELL;
  for(let seq=1;seq<=2;seq++){
    war.advance(500);
    arena.control(player.id,{t:"native",seq,life:player.spawn[6],x,y:y+seq*dy});
  }
  for(let seq=3;arena.status().level<target;seq++){
    assert.ok(seq<500,"expected shared XP from the fixture's monster kills");
    war.advance(2000);
    const hits=arena.roster().filter(r=>r.id<0).map(r=>[r.id,3000,0]);
    arena.control(player.id,{t:"native",seq,life:player.spawn[6],hits});
    const credits=arena.tick().events.filter(e=>e.kind==="slain"&&e.by===player.id).map(e=>e.id);
    if(credits.length)assert.ok(arena.collect(player.id,credits));
  }
  arena.leave(player.id);
  war.advance(5100);
  arena.tick();
}

async function verifyProgression(a,b,war){
  // Keep the shared room live. Isolate a single player's kills from incidental
  // attacks, and collect their drops only once the first elite has died.
  await Promise.all([a,b].map(page=>page.evaluate(()=>{
    const g=window.__warGame();
    g.god=true;
    g.updateRunWeapons=()=>{};
    g.updatePickups=()=>{};
  })));
  // Stopping the weapon loop leaves existing projectiles in flight. Suppress
  // their monster hits and drain already submitted frames before measuring.
  const stoppedAt=await a.evaluate(()=>{
    const g=window.__warGame(), strike=g.guildWar.strike;
    g.guildWar.strike=(target,amount)=>{if(target.warId>0)strike(target,amount);};
    return g.time;
  });
  await a.waitForFunction(t=>window.__warGame().time>t+.5,stoppedAt);
  const baseline=await a.evaluate(()=>window.__warGame().kills);
  await a.evaluate(()=>{
    const g=window.__warGame();
    g.autoPick=g.autoDeity=g.autoChest=true;
  });
  await b.evaluate(()=>{
    const g=window.__warGame();
    window.__warHits=setInterval(()=>{
      for(const e of g.enemies)if(e.warId<0&&!e.dead)g.guildWar.strike(e,3000);
    },180);
  });
  await b.waitForFunction(()=>{
    const drops=window.__warGame().pickups;
    return drops.some(p=>p.kind==="chest")&&drops.some(p=>p.kind==="meat")&&drops.some(p=>p.kind==="zeny"&&p.value>=30);
  },null,{timeout:30000});
  const drops=await b.evaluate(()=>{
    clearInterval(window.__warHits);
    const g=window.__warGame();
    return {kinds:g.pickups.map(p=>p.kind),kills:g.kills,hp:g.stats.maxHp,level:g.level};
  });
  assert.ok(drops.kills>0&&drops.kinds.some(k=>k.startsWith("gem_"))&&drops.kinds.includes("zeny"));
  assert.ok(drops.kinds.every(k=>/^(gem_(red|blue|yellow)|zeny|meat|magnet|chest)$/.test(k)));
  assert.equal(await a.evaluate(()=>window.__warGame().kills),baseline);
  console.log("Private, server-confirmed monster drops",drops.kills,[...new Set(drops.kinds)]);
  await b.evaluate(()=>{
    const g=window.__warGame();
    g.autoPick=false;
    // Make the first picker deterministic regardless of the drop locations.
    window.__tryChest=g.tryOpenChest;
    g.tryOpenChest=()=>{};
    delete g.updatePickups;
    g.vacuum(true);
  });
  const offer=async kind=>{
    await b.waitForFunction(k=>{
      const g=window.__warGame();
      return g.state==="levelup"&&!!g.hand?.[k]&&!document.querySelector("#picker").classList.contains("hidden");
    },kind,{timeout:20000});
    await b.waitForTimeout(1300);
    if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-"+kind+".png"});
  };
  await offer("level");
  const picked=await b.evaluate(()=>{
    const g=window.__warGame(),id=g.hand.level[0].id;
    return {id,rank:g.skillLevel(id),level:g.level,hp:g.stats.maxHp,time:g.time};
  });
  assert.ok(picked.level>drops.level&&picked.hp>drops.hp);
  await b.keyboard.press("1");
  await b.waitForFunction(({id,rank,time})=>{
    const g=window.__warGame();
    return g.skillLevel(id)===rank+1&&g.time>time;
  },picked);
  await b.evaluate(()=>{
    const g=window.__warGame();
    if(g.hand?.level)document.querySelector("#pk-bar .pk-act").click();
    else g.autoPick=true;
  });
  await offer("chest");
  const base=war.arena.status().level;
  assert.ok(base>=5);
  await a.waitForFunction(level=>{
    const g=window.__warGame();
    return g.level===level&&g.chestsOpened===Math.floor(level/5)&&g.zeny===0;
  },base);
  assert.ok(await b.evaluate(level=>{
    const g=window.__warGame();
    return g.level===level+5&&g.openingCost===0&&g.openingChest.guaranteed;
  },base));
  // Accept all free draws, then collect a real personal chest with Zeny.
  const coins=await b.evaluate(()=>window.__warGame().zeny);
  for(let i=1;i<=Math.floor(base/5);i++){
    await b.waitForFunction(n=>window.__warGame().chestsOpened===n&&window.__warGame().hand?.chest,i);
    await b.waitForTimeout(950);
    await b.keyboard.press("1");
    await b.waitForFunction(n=>[...window.__warGame().runItems.slots.values()].reduce((s,r)=>s+r.vals.length,0)>=n,i);
  }
  assert.equal(await b.evaluate(()=>window.__warGame().zeny),coins);
  await b.evaluate(()=>{window.__warGame().tryOpenChest=window.__tryChest;});
  await offer("chest");
  const paid=await b.evaluate(()=>{
    const g=window.__warGame();
    // A second randomly dropped chest must not open before the pending
    // level and deity choices from this controlled pickup are tested.
    g.updatePickups=()=>{};
    window.__originalWarHand=g.hand;
    window.__warConnection.close();
    return [g.zeny,g.chestsOpened];
  });
  await b.waitForFunction(()=>window.__warGame()?.guildWar.waiting);
  await b.waitForFunction(()=>window.__warGame()?.guildWar.waiting===false,null,{timeout:15000});
  assert.ok(await b.evaluate(()=>window.__warGame().hand===window.__originalWarHand));
  assert.deepEqual(await b.evaluate(()=>[window.__warGame().zeny,window.__warGame().chestsOpened]),paid);
  console.log("Reconnect preserved the open, paid chest.");
  const item=await b.evaluate(()=>{
    const g=window.__warGame(),choice=g.hand.chest[0];
    if(!g.chestsOpened||!(g.openingCost>0))throw Error("Expected a paid chest");
    return {slot:choice.slot,item:choice.item};
  });
  farmTo(war,20);
  await b.waitForFunction(()=>window.__warGame().level===25);
  assert.ok(await b.evaluate(()=>window.__warGame().hand===window.__originalWarHand));
  await b.evaluate(()=>{window.__warGame().autoChest=true;});
  await b.keyboard.press("1");
  await b.waitForFunction(({slot,item})=>{
    const g=window.__warGame();
    return g.runItems.slots.get(slot)?.item===item&&g.skillDeityPending&&!g.hand&&g.state==="levelup";
  },item);
  await b.waitForTimeout(1400);
  if(process.env.GUILD_SCREENSHOTS){
    await b.locator("#announce.show").waitFor({state:"hidden"});
    await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-deity.png",animations:"disabled"});
  }
  await b.keyboard.press("1");
  await b.waitForFunction(()=>!!window.__warGame().runItems.skillDeity());
  assert.ok(await b.evaluate(()=>{
    const g=window.__warGame();
    return g.level>=20&&g.runItems.skillDeity().vals.length>0&&!g.pendingLevelUps;
  }));
  farmTo(war,30);
  await b.waitForFunction(()=>{
    const g=window.__warGame();
    return g.level===35&&g.chestsOpened===6&&g.state==="playing"&&
      g.runItems.skillDeity()?.vals.length===2&&!g.pendingLevelUps;
  });
  await a.waitForFunction(()=>window.__warGame().level===30&&window.__warGame().chestsOpened===6);
  for(const [page,bonus,label] of [[a,0,"desktop"],[b,5,"mobile"]]){
    await page.locator(".war-progress").filter({hasText:"戰場 Lv.30　個人 +"+bonus+"　寶箱 6/8"}).waitFor();
    assert.ok(await page.evaluate(()=>{
      const rect=id=>document.getElementById(id).getBoundingClientRect();
      const war=rect("guild-war-hud"),timer=rect("timer-box");
      return war.bottom<innerHeight&&war.right<=innerWidth&&
        (war.top>=timer.bottom||war.right<=timer.left||war.left>=timer.right);
    }),"battle progress does not cover time or Zeny");
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/balance-"+label+".png"});
  }
  console.log("Expedition upgrade, paid treasure, simultaneous XP and skill deity passed.");

  const progress=()=>b.evaluate(()=>{
    const g=window.__warGame();
    return [g.level,g.exp,g.zeny,g.stats.maxHp,g.slots.map(id=>g.skillLevel(id)),[...g.runItems.slots]];
  });
  await b.evaluate(()=>{
    const g=window.__warGame();
    g.god=false;
  });
  const beforeDeath=await progress();
  await a.evaluate(()=>{
    const g=window.__warGame();
    window.__warDuel=setInterval(()=>{
      const rival=g.enemies.find(e=>e.warId>0&&!e.dead);
      if(rival)g.guildWar.strike(rival,3000);
    },180);
  });
  // The guild war PvP multiplier, evasion and random chest defenses can extend a duel.
  await b.waitForFunction(()=>window.__warGame().player.dead,null,{timeout:60000});
  await a.evaluate(()=>clearInterval(window.__warDuel));
  await b.waitForFunction(()=>!window.__warGame().player.dead,null,{timeout:15000});
  assert.deepEqual(await progress(),beforeDeath);
  console.log("Respawn preserved skill ranks, deity, treasure and unspent currency.");
  return b.evaluate(()=>[...window.__warGame().runItems.slots].filter(([slot])=>slot!=="skill"));
}

async function verifyHunter(page,screen){
  const current={id:"test-hunter",equipped:{},inventory:[],name:"獵鷹",job:"archer",promotion:"hunter",look:{gender:"m",hair:1,hairColor:0,cloth:0},spec:0,
    talents:{"archer.0.owls_eye":5,"archer.0.ds_dmg":5,"hunter.0.blitz":1,"hunter.0.hawk_eye":5,
      "hunter.0.blitz_cd":3,"hunter.0.plumage":5,"hunter.0.keen_eye":5,"hunter.0.blitz_count":2}};
  await page.evaluate(hero=>{window.__warFixture=hero;},current);
  await page.locator("#guild-war-open").click();
  const dialog=page.locator("#guild-war");
  const load=dialog.locator("[data-war-import]");
  const rank=id=>dialog.locator('[data-t="'+id+'"] .rank').textContent();
  const reset=dialog.locator("[data-war-reset]");
  await reset.waitFor();
  assert.ok(await load.isHidden(),"the character tree needs no manual import");
  await dialog.getByText(/已套用角色天賦/).waitFor();
  assert.equal(await dialog.locator(".talent-trees .tree-col:visible").count(),3);
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3","open with the current specialization already applied");
  assert.equal(await dialog.locator("[data-spec]").count(),0);
  await screen(page,"hunter-initial");
  await reset.click();
  await dialog.getByText(/角色本身的配點不會改變/).waitFor();
  await screen(page,"hunter-reset-confirm");
  await dialog.locator(".npc-window").getByRole("button",{name:"取消"}).click();
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3");
  await reset.click();
  await dialog.locator(".npc-window button.primary").click();
  assert.equal(await rank("hunter.0.blitz_cd"),"0/3");
  assert.ok(await load.isVisible());
  await screen(page,"hunter-reset");
  await dialog.locator('[data-war-tab="skills"]').click();
  await dialog.locator('[data-war-tab="talents"]').click();
  assert.equal(await rank("hunter.0.blitz"),"0/1","tab changes must not undo a war reset");
  await dialog.locator('[data-job="archer"]').click();
  assert.equal(await rank("archer.0.owls_eye"),"5/5","reset only affects the active job");
  await dialog.locator('[data-job="hunter"]').click();
  assert.deepEqual(await page.evaluate(()=>window.__warFixture),current);
  await dialog.locator("[data-war-spec-reset]").click();
  await dialog.locator(".npc-window button.primary").click();
  await dialog.locator(".tree-col [data-spec='1']").click();
  await dialog.locator(".npc-window button.primary").click();
  await dialog.locator('[data-t="hunter.1.claymore"]').click();
  assert.equal(await dialog.locator('[data-t="hunter.1.claymore"] .rank').textContent(),"1/1");
  await load.click();
  await dialog.getByText(/已套用角色天賦/).waitFor();
  assert.equal(await rank("hunter.0.blitz"),"1/1");
  assert.equal(await rank("hunter.1.claymore"),"0/1");
  await dialog.locator("[data-war-spec-reset]").click();
  await dialog.locator(".npc-window button.primary").click();
  assert.equal(await rank("hunter.0.blitz"),"0/1");
  assert.equal(await dialog.locator("[data-spec]").count(),3);
  await load.click();
  await dialog.locator('[data-job="archer"]').click();
  assert.equal(await rank("archer.0.owls_eye"),"5/5");
  await dialog.locator('[data-job="hunter"]').click();
  await dialog.locator('[data-t="hunter.0.blitz_cd"]').click({button:"right"});
  assert.equal(await rank("hunter.0.blitz_cd"),"2/3");
  assert.deepEqual(await page.evaluate(()=>window.__warFixture),current);
  await load.click();
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3");
  await page.mouse.move(10,10);
  await screen(page,"hunter-talents");
  await dialog.locator('[data-job="archer"]').click();
  await screen(page,"archer-talents");
  await dialog.locator('[data-job="hunter"]').click();
  await page.setViewportSize({width:390,height:740});
  await screen(page,"hunter-mobile");
  await dialog.locator('[data-war-tab="skills"]').click();
  assert.equal(await dialog.locator('[data-skill="detecting"],[data-skill="claymore_trap"],[data-skill^="advanced_"]').count(),0);
  for(const id of ["double_strafe","arrow_shower","arrow_rain","fire_arrow","blitz_beat"])await dialog.locator('[data-skill="'+id+'"]').click();
  await dialog.getByRole("button",{name:"選擇裝備",exact:true}).click();
  assert.deepEqual(await dialog.locator('[data-slot="weapon"] b').allTextContents(),["制式弩弓"]);
  assert.equal(await dialog.locator('[data-slot="shield"]').count(),0);
  await page.setViewportSize({width:1280,height:900});
  await screen(page,"hunter-gear");
  await dialog.getByRole("button",{name:"選擇卡片",exact:true}).click();
  assert.equal(await dialog.locator('[data-card="4146"]').count(),0);
  await checkSockets(dialog,[],8);
  assert.match(await dialog.locator('[data-equipment="weapon"]').innerText(),/制式弩弓/);
  const bowCards=fullSet.filter(id=>WAR_CARDS[id].slot!=="shield");
  for(const id of bowCards)await dialog.locator('[data-card="'+id+'"]').click();
  await checkSockets(dialog,bowCards,8);
  await dialog.locator('[data-equipment="weapon"] .war-socket-gear').click();
  await dialog.getByRole("button",{name:"只看王卡"}).click();
  await screen(page,"hunter-cards");
  await page.setViewportSize({width:390,height:740});
  await dialog.locator(".war-back-to-gear").click();
  await screen(page,"hunter-cards-mobile");
  await dialog.locator('[data-equipped-card="4123"] .war-eject').click();
  await dialog.locator('[data-equipment="shoes"] .war-socket-empty').click();
  await dialog.getByRole("searchbox").fill("虎王");
  assert.equal(await dialog.locator("[data-card]:visible").count(),1);
  await dialog.locator('[data-card="4123"]').click();
  await dialog.locator('[data-equipment="shoes"] [data-equipped-card="4123"]').waitFor();
  const openRecords=()=>dialog.locator('[data-war-tab="records"]').click();
  const record=n=>dialog.locator('[data-war-record="'+n+'"]');
  const action=(n,name)=>record(n).getByRole("button",{name,exact:true}).click();
  const saveKit=async(n,name)=>{
    await action(n,"儲存目前配置");
    await record(n).getByLabel("配置名稱").fill(name);
    await action(n,"確認儲存");
  };
  await openRecords();
  assert.equal(await dialog.locator("[data-war-record]").count(),5);
  await saveKit(1,"鷹擊守城");
  await dialog.locator('[data-war-tab="gear"]').click();
  await dialog.locator('[data-slot="headgear"][data-variant="2"]').click();
  await dialog.locator('[data-war-tab="cards"]').click();
  await dialog.locator('[data-equipped-card="4123"] .war-eject').click();
  await openRecords();
  await saveKit(5,"攻城備用");
  await action(1,"覆寫");
  await action(1,"取消");
  assert.match(await record(1).innerText(),/鷹擊守城/);
  await screen(page,"war-records-mobile");
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await screen(page,"war-records-desktop");
  await action(5,"覆寫");
  await record(5).getByLabel("配置名稱").fill("替換配置");
  await action(5,"確認覆寫");
  assert.match(await record(5).innerText(),/替換配置/);
  await action(5,"刪除");
  await action(5,"確認刪除");
  assert.match(await record(5).innerText(),/尚未儲存/);
  await dialog.locator('[data-war-tab="skills"]').click();
  await dialog.locator('.tk-tile[data-skill="arrow_rain"]').click();
  await dialog.locator('[data-war-tab="talents"]').click();
  await dialog.locator('[data-t="hunter.0.blitz_cd"]').click({button:"right"});
  assert.equal(await rank("hunter.0.blitz_cd"),"2/3");
  await dialog.locator(".ro-title button").click();
  await dialog.waitFor({state:"detached"});
  await page.locator("#guild-war-open").click();
  await dialog.locator('[data-war-tab="talents"]').click();
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3","fresh visits start with character talents instead of an old draft");
  await reset.click();
  await dialog.locator(".npc-window button.primary").click();
  await openRecords();
  await action(1,"載入");
  await action(1,"確認載入");
  await dialog.locator(".war-summary").waitFor();
  assert.match(await dialog.locator(".war-summary").innerText(),/獵人 21 點/);
  assert.match(await dialog.locator('[data-equipment="headgear"]').innerText(),/戰術頭巾/);
  await checkSockets(dialog,bowCards,8);
  await dialog.locator('[data-war-tab="cards"]').click();
  for(const id of bowCards)await dialog.locator('[data-equipped-card="'+id+'"] .war-eject').click();
  await checkSockets(dialog,[],8);
  await dialog.locator("#war-enter").click();
  await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  assert.deepEqual(await page.evaluate(()=>{
    const hero=window.__warHero(),game=window.__warGame();
    return [hero.job,hero.spec,hero.talents,game.weaponBasic,game.look.equip];
  }),["hunter",0,current.talents,"atk_bow",{weapon:1701}]);
  assert.ok(await page.evaluate(()=>{
    const {mods}=window.__warGame().loadout;
    return mods.double_strafe.dmg>=.30&&mods.blitz_beat.cd>=.18;
  }),"Both trees modify the actual combat skills");
  await page.locator(".war-leave").click();
  await page.evaluate(()=>{window.__warFixture.talents={};delete window.__warFixture.spec;});
  await page.locator("#guild-war-open").click({timeout:50000});
  await dialog.locator("#war-enter").waitFor();
  assert.match(await dialog.locator(".war-summary").innerText(),/卡片\s+0 \/ 8/);
  assert.match(await dialog.locator(".war-summary").innerText(),/獵人 21 點/);
  await openRecords();
  assert.ok(await record(1).getByRole("button",{name:"載入",exact:true}).isDisabled());
  assert.match(await record(1).innerText(),/卡片 8\/8/);
  console.log("Five manual kits, overwrite, deletion, full hunter restore and hourly lock passed.");
  await dialog.locator('[data-war-tab="talents"]').click();
  assert.ok(await load.isDisabled());
  assert.ok(await dialog.locator("[data-war-reset]").isDisabled());
  await dialog.locator('[data-t="hunter.0.blitz_cd"]').click({button:"right"});
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3");
  await dialog.locator(".ro-title button").click();
  await page.evaluate(()=>{delete window.__warFixture;});
  console.log("Hunter imported both job trees, kept the bow and no shield, and restored the locked build.");
}

// The healing fixture places both clients in one corner as guildmates.
async function verifyGuildPotion(a,b,war,screen){
  war.potionFixture=true;
  war.nextHour();
  const enter=async(page,job,skills)=>{
    const character={id:"fixture-"+job,equipped:{},inventory:[],name:"公會測試",job,look:{gender:"f",hair:1,hairColor:0,cloth:0},
      talents:job==="alchemist"?{"advanced_slim_pitcher.mastery":1,"alchemist.2.s1":1}:{},spec:job==="alchemist"?2:null};
    await page.evaluate(hero=>{window.__warFixture=hero;},character);
    await page.locator("#guild-war-open").click();
    const dialog=page.locator("#guild-war");
    const tab=key=>dialog.locator('[data-war-tab="'+key+'"]').click();
    const potion=dialog.locator('.tk-tile[data-skill="advanced_slim_pitcher"]');
    await tab("skills");
    assert.equal(await potion.count(),job==="alchemist"?1:0);
    if(job==="alchemist"){
      assert.equal(await dialog.locator('[data-skill="potion_pitcher"]').count(),1);
      await tab("talents");
      const node=dialog.locator('[data-t="advanced_slim_pitcher.mastery"]');
      assert.equal(await node.locator(".rank").textContent(),"1/5");
      await page.mouse.move(10,10);
      await screen(page,"creator-talents");
      await tab("skills");
      assert.equal(await dialog.locator('[data-skill="potion_pitcher"]').count(),1);
      assert.equal(await dialog.locator('[data-skill^="advanced_"]').count(),1);
      await potion.click();
      await tab("talents");
      await node.click({button:"right"});
      await tab("skills");
      assert.equal(await potion.count(),0);
      assert.equal(await dialog.locator('[data-skill][aria-pressed=true]').count(),0);
      await tab("talents");
      await node.click();
      await tab("skills");
      await potion.click();
    }
    for(const id of skills)await dialog.locator('[data-skill="'+id+'"]').click();
    if(job==="alchemist"){
      await potion.locator("img").evaluate(img=>img.decode());
      await screen(page,"creator-skills");
      await tab("gear");
      await dialog.locator('[data-slot="accessory"][data-variant="1"]').click();
    }
    await tab("cards");
    await dialog.locator("#war-enter").click();
    if(job==="archer"){
      await dialog.locator(".npc-window").getByText(/已選 3 \/ 4/).waitFor();
      await dialog.locator(".npc-window").getByRole("button",{name:"直接進場"}).click();
    }
    await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
    if(job==="archer"){
      assert.deepEqual(await page.evaluate(()=>window.__warGame().slots),skills);
      assert.deepEqual(await page.evaluate(()=>window.__warGame().freshChoices()),[]);
    }
    return page.evaluate(()=>{
      const g=window.__warGame();
      g.god=true;
      g.updateRunWeapons=()=>{};
      g.updatePickups=()=>{};
      // Isolate direct potion healing from the normal VIT regeneration ticks.
      g.trickleHeal=()=>{};
      const receive=g.receiveParty.bind(g),heal=g.healPlayer.bind(g);
      window.__warPots=[];
      window.__warHeals=[];
      g.healPlayer=amount=>{window.__warHeals.push(amount);heal(amount);};
      g.receiveParty=(effect,...rest)=>{
        if(effect.src==="advanced_slim_pitcher")window.__warPots.push(effect);
        return receive(effect,...rest);
      };
      return g.guildWar.me;
    });
  };
  // Cart Rush can move the caster 280 units before the first HUD frame.
  await enter(a,"alchemist",["mammonite","cart_revolution","zeny_rain","crazy_uproar"]);
  const target=await enter(b,"archer",["arrow_shower","arrow_rain","fire_arrow"]);
  await a.waitForFunction(()=>[...window.__warGame().guildWar.mates.values()].some(m=>m.avatar?.player));
  war.advance(3000);
  attack(war,target,1,Math.ceil(300/(3000*PVP_RATIO)));
  war.advance(1000);
  await b.waitForFunction(()=>window.__warGame().hp<window.__warGame().stats.maxHp-150);
  // Feed one in-range enemy cast and one distant friendly cast through the
  // same service. Only the latter should reach receiveParty, and neither heals.
  const src="advanced_slim_pitcher";
  const patient=await b.evaluate(()=>[window.__warGame().player.x,window.__warGame().player.y,window.__warGame().hp,window.__warGame().time]);
  for(const [guild,radius] of [["other",520],["potion-fixture",20]]){
    const {id,spawn}=war.arena.join({seat:"test-"+guild,guild,name:"範圍測試",emblem:1},
      {name:"藥師",look:{job:"alchemist",gender:"f"}},
      {...freshBuild("alchemist"),spec:2,talents:{[src+".mastery"]:1},
        skills:["mammonite","cart_revolution","zeny_rain","cart_rush",src]},war.arena.start);
    // Move the friendly caster one cell before casting its 20-unit ring.
    const x=spawn[1]+(guild==="other"?0:CELL),y=spawn[2];
    const area=[x,y,radius];
    assert.equal(Math.hypot(patient[0]-area[0],patient[1]-area[1])<=radius,guild==="other");
    war.arena.control(id,{t:"native",seq:1,life:1,x,y,support:[{src,heal:120,area}]});
    war.arena.leave(id);
  }
  await b.waitForFunction(()=>window.__warPots.some(p=>p.area[2]===20));
  await b.waitForFunction(t=>window.__warGame().time>t+.5,patient[3]);
  assert.deepEqual(await b.evaluate(()=>window.__warPots.splice(0).map(p=>p.area[2])),[20]);
  const before=await b.evaluate(()=>window.__warGame().hp);
  assert.deepEqual(await b.evaluate(()=>window.__warHeals),[]);
  assert.equal(before,patient[2]);
  await a.waitForFunction(id=>{
    const g=window.__warGame(),mate=g.guildWar.mates.get(id);
    return mate?.hp<mate?.mhp&&Math.hypot(g.player.x-mate.avatar.x,g.player.y-mate.avatar.y)<245;
  },target);
  const cast=await a.evaluate(()=>{
    const g=window.__warGame(),w=g.weapons.find(w=>w.id==="advanced_slim_pitcher");
    const mates=[...g.guildWar.mates].map(([id,m])=>[id,m.hp,m.mhp,!!m.avatar.player,m.avatar.x,m.avatar.y,Math.hypot(g.player.x-m.avatar.x,g.player.y-m.avatar.y)]);
    return {mates,position:[g.player.x,g.player.y],area:g.stats.areaMult*(1+w.mod(g).area)*220,selected:g.slots.includes(w.id),fired:w.fire(g),max:g.stats.maxHp,mod:w.mod(g).dmg};
  });
  assert.ok(cast.selected&&cast.fired&&cast.mod>=.08,JSON.stringify(cast));
  await b.waitForFunction(hp=>window.__warPots.length>0&&window.__warGame().hp>hp+70,before);
  const {pots,after}=await b.evaluate(()=>({pots:window.__warPots,after:window.__warGame().hp}));
  assert.equal(pots.length,1);
  assert.equal(pots[0].heal,cast.max*.12*Math.min(2,1+cast.mod));
  assert.deepEqual(await b.evaluate(()=>window.__warHeals),[pots[0].heal]);
  assert.equal(after,Math.min(await b.evaluate(()=>window.__warGame().stats.maxHp),Math.ceil(before+pots[0].heal)));
  console.log("Guild Slim Pitcher healed a nearby member",before,"->",after,"with",pots[0].heal,
    "and rejected an enemy cast and a distant friendly cast.");
  await Promise.all([a,b].map(async page=>{
    await page.locator(".war-leave").click();
    await page.locator("#guild-war-open").waitFor({timeout:50000});
    await page.evaluate(()=>{delete window.__warFixture;});
  }));
  war.potionFixture=false;
}

async function verifyWarParty({a,b,alice,bob,guildDB,war,click,guild,screen}){
  war.nextHour();
  war.arena.status();
  for(const p of [a,b])await click(p,"關閉");
  await a.locator("#town-party").click();
  await a.locator('[data-party-action="create"]').click();
  const code=await a.locator("#party-current-code").inputValue();
  await a.locator('[data-party-action="close"]').click();
  await b.locator("#town-party").click();
  await b.locator(".party-more summary").click();
  await b.locator("#party-room-code").fill(code);
  await b.locator('[data-party-action="join"]').click();
  await b.locator("#party-current-code").waitFor({state:"attached"});
  await b.locator('[data-party-action="close"]').click();
  for(const p of [a,b]){
    await p.locator("#town-party-window .pw-member:not(.offline)").nth(1).waitFor({state:"attached"});
    await p.locator("#town-guild").click();
    await p.locator("#guild-war-open").click();
    await p.locator("#war-enter").filter({hasText:"組隊進場"}).waitFor();
  }
  await b.locator("#war-enter").click();
  await b.locator("#guild-war").getByText(/已準備 1\/2/).waitFor();
  assert.equal(war.arena.roster().length,0);
  await screen(b,"party-wait");
  await a.locator("#war-enter").click();
  for(const p of [a,b])await p.locator("#guild-war").getByText(/全員加入同一個公會/).waitFor();
  assert.equal(war.arena.roster().length,0);
  await screen(a,"party-denied");
  // Change the second player's actual membership, without changing the party.
  await b.locator("#guild-war .ro-title button").click();
  const snapshot=who=>guildDB.rpc("ro_guild_snapshot",who);
  function act(who,p_action,p_data){
    assert.equal(guildDB.rpc("ro_guild_action",who,{p_action,p_data}),"ok");
  }
  act(bob,"dissolve",{member_id:snapshot(bob).guild.member_id,value:"新月軍團"});
  act(alice,"invite",{member_id:snapshot(alice).guild.member_id,value:bob.handle});
  act(bob,"accept",{request:snapshot(bob).requests[0].id});
  await guild(b).getByText("星光旅團",{exact:true}).waitFor();
  await b.locator("#guild-war-open").click();
  const dialog=b.locator("#guild-war");
  await dialog.locator('[data-war-tab="skills"]').click();
  for(const id of ["coldbolt","lightning","soul_strike","napalm"])await dialog.locator('.tk-tiles [data-skill="'+id+'"]').click();
  await dialog.getByRole("button",{name:"選擇裝備",exact:true}).click();
  await dialog.getByRole("button",{name:"選擇卡片",exact:true}).click();
  await a.locator("#war-enter").click();
  await a.locator("#guild-war").getByText(/已準備 1\/2/).waitFor();
  await b.locator("#war-enter").click();
  for(const p of [a,b]){
    await p.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
    await p.waitForFunction(()=>window.__warGame().guildWar.mates.size===1);
  }
  const [[x,y],[u,v]]=await Promise.all([a,b].map(p=>p.evaluate(()=>{
    const {player}=window.__warGame();
    return [player.x,player.y];
  })));
  assert.ok((x<56*CELL||x>84*CELL)&&(y<21*CELL||y>75*CELL&&y<77*CELL));
  assert.equal(Math.hypot(x-u,y-v),CELL);
  if(process.env.GUILD_SCREENSHOTS)await a.screenshot({path:process.env.GUILD_SCREENSHOTS+"/party-entered.png"});
  // Break the metal while both players have leveling UI open. The same
  // party must be able to enter the fresh battle without a page reload.
  farmTo(war,5);
  for(const p of [a,b])await p.locator("#picker:not(.hidden)").waitFor();
  const banner="#guild-war-capture[open]";
  const countdownServer="restartAt" in war.arena.status();
  // Earlier v5 servers go straight to restart. Exercise the new countdown on
  // the mobile client with the two wire messages, leaving desktop on that path.
  const replayCapture=seconds=>b.evaluate(seconds=>{
    const data=JSON.stringify({t:"captured",guild:"攻城旅團",emblem:5,seconds});
    window.__warConnection.dispatchEvent(new MessageEvent("message",{data}));
  },seconds);
  if(countdownServer)attack(war,0,0,Math.ceil(METAL_HP/3000),"challenger");
  else await replayCapture(10);
  const spectators=countdownServer?[a,b]:[b];
  for(const p of spectators){
    await p.locator(banner).waitFor();
    assert.match(await p.locator(banner).innerText(),/攻城旅團公會已佔領/);
    assert.match(await p.locator(banner).innerText(),/\d+ 秒後重新開始/);
    assert.ok(await p.locator("#picker").isHidden());
    assert.equal(await p.locator("#guild-war[open]").count(),0);
    if(process.env.GUILD_SCREENSHOTS)
      await p.screenshot({path:process.env.GUILD_SCREENSHOTS+"/capture-countdown-"+(p===a?"desktop":"mobile")+".png"});
  }
  const before=Number(await b.locator(banner+" b").textContent());
  if(countdownServer){
    // Disconnect during the countdown and recover the shared deadline over HTTP.
    await b.evaluate(()=>window.__warConnection.close());
    war.advance(2000);
  }else await replayCapture(8);
  for(const p of spectators)await p.waitForFunction(n=>
    Number(document.querySelector("#guild-war-capture b")?.textContent)<n,before);
  if(countdownServer)war.advance(8000);
  else attack(war,0,0,Math.ceil(METAL_HP/3000),"challenger");
  const restart=war.arena.status();
  assert.equal(restart.epoch,1);
  assert.equal(restart.holder,"challenger");
  assert.equal(restart.level,1);
  assert.equal(restart.metal,142000);
  for(const p of [a,b]){
    await p.locator("#guild-war[open] .war-bottom").getByText(/戰場已重開/).waitFor({timeout:50000});
    assert.equal(await p.locator(banner).count(),0);
    assert.match(await p.locator("#guild-war .war-phase").innerText(),/\d+ 秒後可攻擊華麗金屬/);
    assert.ok(await p.locator("#picker").isHidden());
    await p.locator("#war-enter").filter({hasText:"組隊進場"}).waitFor();
  }
  await screen(a,"metal-restart");
  await a.locator("#war-enter").click();
  await b.locator("#war-enter").click();
  for(const p of [a,b]){
    await p.locator(".war-focus:disabled").filter({hasText:"金屬無敵"}).waitFor({timeout:30000});
    assert.match(await p.locator(".war-metal-wait").innerText(),/\d+ 秒後可攻擊華麗金屬/);
    assert.ok(await p.evaluate(()=>{
      const hint=document.querySelector(".war-metal-wait span").getBoundingClientRect();
      const hp=document.querySelector("#boss-bar .bar")?.getBoundingClientRect();
      return hint.left>=0&&hint.right<=innerWidth&&hint.bottom<=innerHeight&&
        (!hp||hint.right<=hp.left||hint.top>=hp.bottom||hint.bottom<=hp.top);
    }),"the timer must fit on screen without covering the metal health bar");
    assert.deepEqual(await p.evaluate(()=>{
      const g=window.__warGame();
      return [g.level,g.zeny,g.chestsOpened,g.runItems.slots.size,g.enemies.some(e=>e.warId===0&&!e.dead)];
    }),[1,0,0,0,false]);
  }
  if(process.env.GUILD_SCREENSHOTS)for(const p of [a,b]){
    await p.mouse.move(10,10);
    await p.screenshot({path:process.env.GUILD_SCREENSHOTS+"/metal-protected-"+(p===a?"desktop":"mobile")+".png"});
  }
  war.advance(30000);
  for(const p of [a,b]){
    await p.locator(".war-focus:enabled").filter({hasText:"鎖定金屬"}).waitFor();
    assert.ok(await p.locator(".war-metal-wait").isHidden());
  }
  console.log("Capture returned the party to preparation, reset growth and protected the new Emperium.");
  for(const p of [a,b]){
    await p.locator(".war-leave").click();
    await p.locator("#guild-war-open").waitFor({timeout:50000});
    await p.locator("#town-party-window .pw-member:not(.offline)").nth(1).waitFor({state:"attached"});
  }
  console.log("Mixed guilds rejected, same-guild party entered adjacent cells and returned together.",[x,y],[u,v]);
}

export async function verifyWar({a,b,alice,bob,guildDB,war,click,guild,screen}){
  assert.equal(guildDB.rpc("ro_guild_war_pass",bob),null);
  // The same castle crest is visible to a guild leader and a guildless visitor.
  for (const page of [a,b]) {
    await page.locator('#south-gate-town[data-castle-banners="owned"]').waitFor();
    assert.match(await page.locator(".town-minimap").getAttribute("aria-description"), /守城旅團/);
    const state = await page.evaluate(() => {
      const {world3d, player} = window.__warTown();
      const flags = world3d.scene.children.filter(m => m.name === "guild-banner-cloth");
      const textures = flags.map(m => m.material.uniforms.skin.value);
      const [r,g,b] = textures[0].image.getContext("2d").getImageData(57,50,1,1).data;
      window.__flagDisposals = 0;
      textures[0].addEventListener("dispose", () => window.__flagDisposals++);
      return {
        count: flags.length, textures: new Set(textures).size,
        green: g > r && g > b, flanking: flags[0].position.x < player.x && flags[1].position.x > player.x,
      };
    });
    assert.deepEqual(state, {count:2, textures:1, green:true, flanking:true});
  }
  attack(war,0,0,Math.ceil(METAL_HP/3000));
  await b.locator('.town-war-news[data-kind="capture"]').getByText("遠征騎士團 攻佔華麗金屬").waitFor({timeout:10000});
  assert.equal(await b.locator(".town-war-news span").textContent(),"攻佔 1 次 · 擊殺 0 人");
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/capture.png"});
  war.nextHour();
  await b.locator('.town-war-news[data-kind="result"]').getByText("遠征騎士團 佔領普隆德拉").waitFor({timeout:10000});
  assert.equal(await b.locator(".town-war-news strong").textContent(),"遠征騎士團 佔領普隆德拉");
  assert.equal(await b.locator(".town-war-news span").textContent(),"攻佔 1 次 · 擊殺 0 人 · 守城 +5 · 結算 6 分");
  assert.equal(await b.locator("#chat-log").getByText(/遠征騎士團 攻佔華麗金屬/).count(),1);
  assert.equal(await b.locator("#chat-log").getByText(/遠征騎士團 佔領普隆德拉/).count(),1);
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/result.png"});
  console.log("A guildless visitor received the capture and final owner on the public town stream.");
  const pass=guildDB.rpc("ro_guild_war_pass",alice);
  assert.equal(guildDB.redeem(pass).name,"星光旅團");
  assert.equal(guildDB.redeem(pass),null);
  await b.locator("#town-guild").click();
  await click(b,"創會教學");
  await click(b,"完成並領取");
  await guild(b).getByPlaceholder(/公會名稱（/).fill("新月軍團");
  await click(b,"建立公會");
  await click(b,"確認創立");
  await guild(b).getByText("新月軍團",{exact:true}).waitFor();
  assert.equal(await a.evaluate(()=>window.__warDress(5528)),5528);
  assert.equal(await b.evaluate(()=>window.__warDress(2206)),2206);
  const frameErrors=[];
  for(const page of [a,b])page.on("console",msg=>{
    if(msg.text().startsWith("[frame]")||msg.text().includes("[guild war]"))frameErrors.push(msg.text());
  });
  const before=await Promise.all([save(a),save(b)]);
  async function prepare(page,size){
    const dialog=page.locator("#guild-war");
    await page.locator("#guild-war-open").click();
    await dialog.waitFor();
    await dialog.locator('[data-war-tab="score"]').click();
    const tables=dialog.locator(".war-ranking");
    const status=war.arena.status();
    await checkRanking(tables.nth(0),status.rows);
    assert.equal(status.maxMetal,142000);
    assert.ok((await dialog.locator(".war-defense").innerText()).includes("/ "+METAL_HP));
    await checkRanking(tables.nth(1),status.previous.rows);
    assert.match(await dialog.innerText(),/整點時的守方另得 5 分/);
    assert.match(await dialog.innerText(),/來自敵方玩家的傷害降至原本的 10%/);
    assert.equal(await dialog.getByText(/總分|原城主加分/).count(),0);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/standings-"+size+".png"});
    await dialog.getByRole("button",{name:"歷史戰績"}).click();
    await dialog.locator(".gh-choice").first().click();
    await dialog.locator(".gh-victor").getByText("遠征騎士團").waitFor();
    assert.equal(await dialog.locator(".gh-first").count(),1);
    assert.equal(await dialog.locator(".gh-original").count(),1);
    assert.equal(await dialog.locator(".gh-first .gh-hold").textContent(),"守城 +5");
    assert.equal(await dialog.locator(".gh-first td:last-child").evaluate(n=>n.firstChild.textContent),"6");
    assert.match(await dialog.locator(".gh-first").innerText(),/遠征騎士團/);
    assert.equal(await dialog.locator(".gh-table tbody tr").count(),2);
    assert.ok(await dialog.locator(".gh-records").evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/history-"+size+".png"});
    await dialog.getByRole("button",{name:"返回",exact:true}).click();
    await dialog.locator('[data-war-tab="talents"]').click();
    const desktop=size==="desktop";
    const talent=desktop?"swordsman.0.tempered":"mage.0.inner_heat";
    const node=dialog.locator('[data-t="'+talent+'"]');
    const reset=dialog.locator("[data-war-reset]");
    assert.ok(await reset.evaluate(el=>el.getBoundingClientRect().bottom<=el.closest("section").getBoundingClientRect().bottom+1));
    const columns=dialog.locator(".talent-trees .tree-col:visible");
    assert.equal(await columns.count(),desktop?3:1);
    const rank=()=>node.locator(".rank").textContent();
    if(desktop){
      const x=await columns.evaluateAll(cols=>cols.map(col=>col.getBoundingClientRect().x));
      assert.ok(x[0]<x[1]&&x[1]<x[2]);
      await node.hover();
      await dialog.locator(".tooltip:visible").waitFor();
      await node.click();
      assert.equal(await rank(),"1/3");
      await node.click({button:"right"});
      assert.equal(await rank(),"0/3");
      await node.click();
      await page.mouse.move(10,10);
    }else{
      await dialog.locator('.tree-tab[data-b="1"]').tap();
      assert.ok(await dialog.locator(".tree-col.t1").isVisible());
      await dialog.locator('.tree-tab[data-b="0"]').tap();
      await node.tap();
      const pop=dialog.locator(".talent-pop");
      assert.equal(await rank(),"0/5");
      await pop.locator('[data-d="1"]').tap();
      assert.equal(await rank(),"1/5");
      await pop.locator('[data-d="-1"]').tap();
      assert.equal(await rank(),"0/5");
      await pop.locator('[data-d="1"]').tap();
    }
    await screen(page,"war-talents-"+size);
    await dialog.locator("[data-war-reset]").click();
    await dialog.locator(".npc-window button.primary").click();
    assert.equal(await rank(),"0/"+(desktop?3:5));
    await node.click();
    if(!desktop)await dialog.locator('.talent-pop [data-d="1"]').tap();
    await dialog.getByRole("button",{name:"選擇技能",exact:true}).click();
    const tiles=dialog.locator(".tk-tiles"),slots=dialog.locator(".tk-slots");
    const tile=id=>tiles.locator('[data-skill="'+id+'"]');
    const tab=id=>dialog.locator('[data-war-tab="'+id+'"]').click();
    assert.equal(await slots.locator(".on").count(),0);
    assert.equal(await slots.locator(".tk-slot").count(),4);
    const starter=desktop?"bash":"firebolt";
    await tile(starter).click();
    assert.equal(await slots.locator(".on").count(),1);
    await slots.locator('[data-skill="'+starter+'"]').click();
    assert.equal(await slots.locator(".on").count(),0);
    await tab("cards");
    await dialog.locator("#war-enter").click();
    await dialog.locator(".npc-window").getByRole("button",{name:"選擇技能"}).click();
    const skills=desktop?["endure","magnum","sword_dance","shield_bash"]:["coldbolt","lightning","soul_strike","napalm"];
    for(const skill of skills)await tile(skill).click();
    assert.ok(await tile(starter).isDisabled());
    if(desktop){
      await tab("gear");
      await dialog.getByRole("button",{name:/制式雙手劍/}).click();
      await tab("skills");
      assert.equal(await tile("shield_bash").count(),0);
      assert.equal(await slots.locator(".on").count(),3);
      await tab("gear");
      await dialog.getByRole("button",{name:/制式長劍/}).click();
      await tab("skills");
      await tile("shield_bash").click();
      await tab("talents");
      for(const id of ["endure_cd","endure_cd","endure_cd","hard_skin","hard_skin","endure_heal"])
        await dialog.locator('[data-t="swordsman.2.'+id+'"]').click();
      await tab("skills");
      assert.equal(await slots.locator(".fixed[data-fixed=endure]").count(),1);
      assert.equal(await slots.locator(".on").count(),4,"one copy of the fixed skill");
      await tiles.locator(".fixed[data-fixed=endure]").click();
      assert.equal(await slots.locator(".fixed").count(),1);
      await tab("talents");
      await dialog.locator('[data-t="swordsman.2.endure_heal"]').click({button:"right"});
      await tab("skills");
      assert.equal(await slots.locator(".on").count(),3);
      assert.ok(await tile("endure").isEnabled());
      await tab("talents");
      await dialog.locator('[data-t="swordsman.2.endure_heal"]').click();
      await tab("skills");
    }
    await dialog.locator(".tk-grow").evaluate(el=>el.scrollTop=0);
    await screen(page,"war-skills-"+size);
    await dialog.getByRole("button",{name:"選擇裝備",exact:true}).click();
    assert.equal(await dialog.locator('[data-slot="weapon"][data-variant="1"]').count(),0);
    assert.equal(await dialog.locator('[data-slot="weapon"][aria-pressed=true] b').textContent(),desktop?"制式長劍":"制式法杖");
    if(desktop)await dialog.getByRole("button",{name:/制式長槍/}).click();
    await screen(page,"war-gear-"+size);
    await dialog.getByRole("button",{name:"選擇卡片",exact:true}).click();
    assert.equal(await dialog.locator("[data-card]").count(),Object.keys(WAR_CARDS).length);
    await checkSockets(dialog,[]);
    await dialog.locator('[data-equipment="weapon"] .war-socket-empty').first().click();
    const filter=dialog.getByLabel("卡片部位");
    assert.equal(await filter.inputValue(),"weapon");
    assert.equal(await dialog.locator('[data-card="4146"]:visible').count(),0);
    await filter.selectOption("");
    await dialog.getByRole("button",{name:"只看王卡"}).click();
    const maya=dialog.locator('[data-card="4146"]');
    await maya.click();
    assert.equal(await maya.getAttribute("aria-pressed"),"true");
    await dialog.locator('[data-card="4128"]').click();
    await dialog.getByText(/盾牌插槽已滿/).waitFor();
    await dialog.locator('[data-equipment="shield"] [data-equipped-card="4146"] .war-eject').click();
    assert.equal(await maya.getAttribute("aria-pressed"),"false");
    if(!desktop)await dialog.locator(".war-browse-all").click();
    await maya.click();
    await dialog.locator('[data-card="4147"]').click();
    await checkSockets(dialog,[4146,4147]);
    if(!desktop)await dialog.locator(".war-back-to-gear").click();
    await dialog.locator(".war-rack").evaluate(node=>node.scrollTop=0);
    await screen(page,"war-cards-"+size);
    assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.querySelector("section").scrollWidth<=d.querySelector("section").clientWidth+1));
    await dialog.locator("#war-enter").click();
    await page.locator("#hud:not(.hidden) #guild-war-hud[data-hp]").waitFor({timeout:60000});
    assert.ok(await page.locator("#game-guild").isHidden());
    assert.ok(await dialog.isHidden());
    assert.ok(await page.locator("#stage canvas").count()>0);
    await page.locator("#skillbar [data-skill]").first().waitFor();
    const details=await page.evaluate(()=>{
      const g=window.__warGame();
      // Hold normal pickups until the controlled collection below.
      g.updatePickups=()=>{};
      return {map:g.map.name,slots:g.slots,world:!!g.world3d?.scene,weapon:g.weaponBasic,state:g.state};
    });
    assert.equal(details.map,"prt_throne");
    assert.equal(await page.evaluate(()=>window.__flagDisposals),1);
    assert.ok(details.world);
    const metal=await page.evaluate(()=>{
      const g=window.__warGame();
      const model=g.world3d.scene.getObjectByName("guild-war-emperium");
      const mesh=model.children[0];
      // The renderer parks the source image at 1x1 once it is on the GPU.
      const map=mesh.material.uniforms.map.value;
      return {x:model.position.x,z:model.position.z,scale:model.scale.toArray(),vertices:mesh.geometry.attributes.position.count,
        textured:map.userData.ready===true||map.image.width===256};
    });
    assert.deepEqual(metal,{x:CENTER.x,z:CENTER.y,scale:[2,2,2],vertices:414,textured:true});
    // Narrow screens use the status button in place of the boss bar.
    const health=desktop ? await page.locator("#boss-bar").textContent()
      : await page.locator(".war-ranks").getAttribute("title");
    assert.match(health,/華麗金屬.*\/ 142000/);
    assert.deepEqual(details.slots,skills);
    assert.equal(await page.locator("#battle-controls [data-battle-control=speed]:visible").count(),0);
    assert.equal(await page.locator("#battle-controls [data-battle-control]").count(),3);
    assert.ok(await page.evaluate(()=>window.__warGame().stats.ext.mayaCounter>0));
    assert.equal(details.weapon,desktop?"atk_spear":"atk_rod");
    const equip=await page.evaluate(()=>window.__warGame().look.equip);
    assert.equal(equip.headTop,size==="desktop"?5528:2206);
    assert.equal(equip.weapon,desktop?1402:1601,"incompatible bow skin is ignored");
    assert.equal(await page.evaluate(()=>window.__warGame().player.sprite.sheets.headgear.length),1);
    assert.ok(await page.evaluate(()=>window.__warPortraitMatches()));
    assert.equal(await page.locator("#guild-war canvas").count(),0);
    await page.waitForFunction(()=>window.__warGame()?.enemies.some(e=>e.warId<0&&e.sprite)&&
      window.__warGame().weapons.some(w=>w.casts>0),null,{timeout:25000});
    console.log(size,details);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/entered-"+size+".png"});
  }
  await b.evaluate(()=>{
    window.WebSocket=class extends WebSocket{
      constructor(...args){
        super(...args);
        if(this.url.includes("/guild-war/socket"))window.__warConnection=this;
      }
    };
  });
  await prepare(a,"desktop");
  await prepare(b,"mobile");
  for(const [observer,hat] of [[a,2206],[b,5528]]){
    await observer.waitForFunction(expected=>[...window.__warPeers.values()].some(peer=>
      peer.look.equip.headTop===expected && peer.player?.sprite.sheets.headgear.length===1 &&
      peer.player.sprite.sprites.get("hg0")?.visible),hat,{timeout:15000});
  }
  console.log("Both players retained their town headgear in the HUD portrait, local and remote sprites.");
  for(const page of [a,b]){

    await page.locator(".war-ranks").click();
    await page.locator(".war-list").getByText(/新月軍團/).waitFor();
    await page.locator(".war-list").getByText(/星光旅團/).waitFor();
    await checkRanking(page.locator(".war-list .war-ranking"),war.arena.rank());
    assert.match(await page.locator(".war-list").innerText(),/守方另得 5 分，尚未計入/);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/hud-"+(page===a?"desktop":"mobile")+".png"});
    await page.locator(".war-ranks").click();
    await page.locator(".war-focus").click();
  }
  // Do not interrupt the other player's longer walk from a corner with the
  // keyboard movement test as soon as the first player can damage the metal.
  await Promise.all([a,b].map(p=>p.waitForFunction(({x,y})=>{
    const {player}=window.__warGame();
    return Math.hypot(player.x-x,player.y-y)<160;
  },CENTER,{timeout:30000})));
  await Promise.all([a,b].map(p=>p.waitForFunction(max=>Number(document.querySelector("#guild-war-hud")?.dataset.hp)<max,METAL_HP,{timeout:20000})));
  assert.ok(war.arena.status().metal<METAL_HP);
  await a.waitForFunction(max=>Number(document.querySelector("#guild-war-hud")?.dataset.hp)<max-1300,METAL_HP,{timeout:20000});
  for(const [page,label] of [[a,"desktop"],[b,"mobile"]]){
    await page.locator("#run-labels .war-rival").first().waitFor();
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/native-"+label+".png"});
  }
  const me=await a.evaluate(()=>window.__warGame().guildWar.me);
  const maxHp=war.arena.roster().find(p=>p.id===me).mhp;
  attack(war,me,1,Math.ceil(maxHp/(3000*PVP_RATIO)));
  // Settle the final hit like the others so random evasion cannot
  // prevent the test from reaching the real seven-second countdown.
  war.advance(1000);
  const countdown=a.locator("#guild-war-respawn");
  await countdown.waitFor({timeout:5000});
  const peer=await b.evaluate(()=>window.__warGame().guildWar.me);
  const downState=await a.evaluate(id=>{
    const g=window.__warGame(), target=g.enemies.find(e=>e.warId===id);
    return {id,time:g.time,x:target.x,y:target.y,position:[g.player.x,g.player.y]};
  },peer);
  await b.keyboard.down("ArrowLeft");
  try {
    await a.waitForFunction(({id,time,x,y})=>{
      const g=window.__warGame(), target=g.enemies.find(e=>e.warId===id);
      return g.player.dead && g.time>time+.6 && target && Math.hypot(target.x-x,target.y-y)>10;
    },downState,{timeout:4000});
  } finally { await b.keyboard.up("ArrowLeft"); }
  await a.locator("#guild-war-respawn b").filter({hasText:/[1-5]/}).waitFor({timeout:5000});
  if(process.env.GUILD_SCREENSHOTS)await a.screenshot({path:process.env.GUILD_SCREENSHOTS+"/death.png"});
  await countdown.waitFor({state:"hidden",timeout:10000});
  assert.ok(await a.evaluate(()=>!window.__warGame().player.dead && window.__warGame().hp>0));
  const pos=await a.evaluate(()=>[window.__warGame().player.x,window.__warGame().player.y]);
  assert.deepEqual(pos,downState.position,"the player revives where the countdown began");
  await a.keyboard.down("ArrowRight");
  await a.waitForFunction(([x,y])=>Math.hypot(window.__warGame().player.x-x,window.__warGame().player.y-y)>8,pos);
  await a.keyboard.up("ArrowRight");
  const rolls=await verifyProgression(a,b,war);
  await b.keyboard.press("Escape");
  await b.locator("#pause:not(.hidden) #btn-quit").click();
  await b.locator("#guild-war-open").waitFor({timeout:50000});
  // The saved kit and one-click entry must not wait for the status response.
  let release,requests=0;
  const held=new Promise(resolve=>{release=resolve;});
  const slowStatus=async route=>{requests++;await held;await route.continue();};
  await b.route("**/guild-war",slowStatus);
  try{
    await b.locator("#guild-war-open").click();
    await b.locator("#guild-war .war-summary").waitFor();
    assert.equal(await b.locator("#guild-war [data-card]").count(),0);
    assert.match(await b.locator("#guild-war .war-summary").innerText(),/制式法杖/);
    if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-return-mobile.png"});
    await b.locator("#war-enter").click();
  }finally{release();}
  await b.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  await b.unroute("**/guild-war",slowStatus);
  assert.equal(requests,1,"opening and joining share the same pending status lookup");
  assert.equal(war.arena.roster().filter(r=>r.id>0).length,2);
  await b.locator("#picker:not(.hidden)").waitFor();
  assert.deepEqual(await b.evaluate(()=>{
    const g=window.__warGame();
    g.god=true;g.updateRunWeapons=()=>{};g.updatePickups=()=>{};
    return [g.level,g.guildWar.growth.bonus,g.zeny,g.pendingLevelUps];
  }),[30,0,0,29]);
  await b.evaluate(()=>{
    const g=window.__warGame();
    g.autoDeity=true;
    document.querySelector("#pk-bar .pk-act").click();
  });
  await b.waitForFunction(()=>window.__warGame().chestsOpened===6&&window.__warGame().state==="playing");
  assert.deepEqual(await b.evaluate(()=>[...window.__warGame().runItems.slots].filter(([slot])=>slot!=="skill")),rolls);
  await b.locator(".war-ranks").click();
  await b.locator(".war-progress-details").filter({hasText:"保底 6 箱"}).waitFor();
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/catch-up.png"});
  await b.locator(".war-ranks").click();
  console.log("Late player caught up to Lv.30, no bonus or Zeny carried over, six chest results replayed exactly.");
  await b.evaluate(()=>{const g=window.__warGame();g.autoPick=false;g.gainExp(g.expNext);});
  await b.locator("#picker:not(.hidden)").waitFor();
  war.nextHour();
  for(const page of [a,b]){
    await page.locator("#guild-war").getByText(/整點結算/).waitFor({timeout:50000});
    await checkRanking(page.locator("#guild-war .war-ranking"),war.arena.status().previous.rows);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/settled-"+(page===a?"desktop":"mobile")+".png"});
    await page.locator("#guild-war").getByRole("button",{name:"歷史戰績"}).click();
    await page.locator("#guild-war .gh-choice").nth(1).click();
    await page.locator("#guild-war .gh-victor").getByText("遠征騎士團").waitFor();
    await page.locator("#guild-war").getByRole("button",{name:"返回",exact:true}).click();
    await page.locator("#guild-war").getByRole("button",{name:"下一場"}).click();
    if(page===a){
      // This character has no personal talents. Its previous war-only Endure
      // grant must be gone, with the other three manual skills left intact.
      await page.locator('#guild-war [data-war-tab="skills"]').click();
      assert.equal(await page.locator("#guild-war .tk-slot.fixed").count(),0);
      assert.equal(await page.locator("#guild-war .tk-slot.on").count(),3);
      await page.locator('#guild-war .tk-tiles [data-skill="endure"]').click();
      await page.locator('#guild-war [data-war-tab="score"]').click();
      await page.getByRole("button",{name:"返回準備"}).click();
    }
    await page.locator("#guild-war .war-summary").waitFor();
    await checkSockets(page.locator("#guild-war"),[4146,4147]);
    await page.locator('[data-war-tab="skills"]').click();
    const selected=()=>page.locator('#guild-war [data-skill][aria-pressed="true"]');
    assert.equal(await selected().count(),4);
    assert.equal(await page.locator("#guild-war .tk-slot.on").count(),4);
    assert.equal(await page.locator("#guild-war .tk-slot.fixed").count(),0);
    assert.ok(await selected().first().isEnabled());
    await page.locator('[data-war-tab="cards"]').click();
    assert.equal(await page.locator('#guild-war [data-card][aria-pressed="true"]').count(),2);
    if(page===b)await page.locator(".war-browse-all").click();
    await page.locator('#guild-war [data-card="4146"]').click();
    await page.locator('#guild-war [data-card="4147"]').click();
    for(const id of fullSet)await page.locator('[data-card="'+id+'"]').click();
    await checkSockets(page.locator("#guild-war"),fullSet);
    if(page===b)await page.locator(".war-back-to-gear").click();
    await page.locator('[data-equipment="weapon"] .war-socket-gear').click();
    assert.deepEqual(await page.locator('[data-card]:visible').evaluateAll(nodes=>nodes.slice(0,2).map(node=>Number(node.dataset.card))),[4625,4291]);
    if(page===b){
      if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-library-mobile.png"});
      await page.locator(".war-back-to-gear").click();
    }
    await page.locator("#guild-war .war-rack").evaluate(node=>node.scrollTop=0);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-equipped-"+(page===a?"desktop":"mobile")+".png"});
    await page.locator("#guild-war .ro-title button").click();
    await page.locator("#guild-war").waitFor({state:"detached"});
    await page.locator("#guild-war-open").click();
    await page.locator("#guild-war .war-summary").waitFor();
    await checkSockets(page.locator("#guild-war"),fullSet);
    assert.equal(await page.locator("#guild-war [data-card]").count(),0);
    await page.locator("#guild-war .war-round span").filter({hasText:/原城主/}).waitFor();
    assert.ok(await page.locator("#guild-war section").evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-kit-"+(page===a?"desktop":"mobile")+".png"});
    await page.locator("#guild-war .ro-title button").click();
    await page.locator("#guild-war").waitFor({state:"detached"});
    assert.ok(await guild(page).isVisible());
    assert.equal(await page.locator("#guild-war-hud").count(),0);
    assert.ok(await page.locator("#picker").isHidden());
  }
  await verifyHunter(a,screen);
  await verifyGuildPotion(a,b,war,screen);
  await verifyWarParty({a,b,alice,bob,guildDB,war,click,guild,screen});
  assert.deepEqual(await Promise.all([save(a),save(b)]),before);
  assert.deepEqual(frameErrors,[]);
  console.log("Native castle, HUD, shared objective, reentry, hourly settlement and unchanged saves passed.");
}
