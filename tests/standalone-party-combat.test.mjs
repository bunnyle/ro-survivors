import test from "node:test";
import assert from "node:assert/strict";
import {mayaReplicaHp,capturePendingPartyDamage,takePendingPartyDamage,createSharedPartyLoot,partyExtraGemChance,partySpawnExtras,partyBossTimers} from "../ro-survivors-frontend-2026-12-02/standalone-party-combat.js";
import {restoreBossFury,bossAttackRate} from "../ro-survivors-frontend-2026-12-02/standalone-boss-fury.js";
import {validateBattleData} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

test("a reconnect preserves Geffen boss HP, phase and remaining timers on the local clock",()=>{
  const host={time:600},guest={time:2,script:{},itemTier:()=>4};
  const def={id:"doppelganger",boss:"mvp",bossMelee:{interval:1.4}};
  for(const [hp,burst,rate] of [[700,null,2],[500,.25,4],[300,0,4]]){
    const source={def,tierFury:burst!==null,furyUntil:600+burst,frenzyUntil:603,frenzyReadyAt:608,attackCd:.75};
    const row=[1,def.id,0,1000,10,20,hp,...partySpawnExtras(host,source)];
    assert.ok(validateBattleData({k:"mobs",n:[row],u:[],d:[],g:[]}));
    const copy={def,hp,maxHp:1000,damage:70,speedMult:1};
    assert.equal(restoreBossFury(guest,copy,partyBossTimers(row)),burst??0);
    assert.deepEqual([copy.hp,bossAttackRate(copy),copy.damage],[hp,rate,burst===null?70:140]);
    assert.deepEqual([copy.frenzyUntil,copy.frenzyReadyAt,copy.attackCd],[5,10,.75]);
  }
  assert.deepEqual(partySpawnExtras(host,{def:{id:"baphomet_jr"},summonPower:3}),[3]);
  assert.deepEqual(partySpawnExtras(host,{def:{id:"dark_lord",boss:"mvp"}}),[]);
});

test("each participant receives one full copy and reconnect receipts cannot duplicate it",()=>{
  const players=Array.from({length:3},()=>{
    const awards=[],game={netGot:(...args)=>awards.push(args)};
    return {awards,loot:createSharedPartyLoot(game)};
  });
  for(const kind of ["loot","card","egg","meat"]){
    const receipt={id:'shared-'+kind,kind,ref:1101,quality:2,value:10,src:'poring'};
    for(const player of players){
      assert.equal(player.loot.receive(receipt),true);
      assert.equal(player.loot.receive({...receipt}),false);
      assert.deepEqual(player.awards.at(-1).slice(0,4),[kind,10,1101,2]);
      assert.deepEqual(player.awards.at(-1)[4],{sharedPartyLoot:true},"shared drops use the non-blocking corner feed");
    }
  }
  assert.deepEqual(players.map(player=>player.awards.length),[4,4,4]);
});

test("settlement waits for every pending reward, even with reordered and replayed receipts",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const inventory=[],writes=[];
  const loot=createSharedPartyLoot({netGot:(_kind,_value,ref)=>inventory.push(ref)});
  const link={shareLoot:()=>true};
  const card={id:"first",kind:"card",ref:4204};
  const second={...card,id:"second"};
  const gear={id:"gear",kind:"loot",ref:1101};
  const egg={id:"egg",kind:"egg",ref:9148};
  for(const drop of [card,second,gear,egg])assert.ok(loot.send(link,drop));
  loot.receive(gear);
  const save=()=>writes.push([...inventory]);
  assert.equal(loot.deferSettlement(save),true);
  assert.equal(loot.deferSettlement(()=>assert.fail("second settlement")),true);
  loot.receive(second);
  loot.receive({...second});
  loot.receive(egg);
  t.mock.timers.tick(1000);
  assert.deepEqual(writes,[]);
  loot.receive(card);
  loot.receive({...card});
  t.mock.timers.tick(60000);
  assert.deepEqual(writes,[[1101,4204,9148,4204]]);
  assert.equal(loot.deferSettlement(save),false);
});

test("failed sends, healing and synchronous receipts never delay the results",()=>{
  const awards=[],loot=createSharedPartyLoot({netGot:(_kind,_value,ref)=>awards.push(ref)});
  const card={id:"local",kind:"card",ref:4204};
  assert.equal(loot.send({shareLoot:()=>false},{...card,id:"offline"}),false);
  loot.send({shareLoot:()=>true},{id:"heal",kind:"meat",value:20});
  loot.send({shareLoot:d=>loot.receive(d)},card);
  assert.equal(loot.deferSettlement(()=>assert.fail()),false);
  assert.deepEqual(awards,[4204]);
});

test("a missing receipt cannot stall settlement forever or award an unconfirmed card",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const loot=createSharedPartyLoot({netGot:()=>assert.fail("unconfirmed reward")});
  let writes=0;
  loot.send({shareLoot:()=>true},{id:"lost",kind:"card",ref:4204});
  assert.equal(loot.deferSettlement(()=>writes++),true);
  t.mock.timers.tick(60000);
  assert.equal(writes,1);
  assert.equal(loot.deferSettlement(()=>assert.fail()),false);
});

test("a reconnect keeps the save pending until replay or a terminal disconnect",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  for(const replay of [true,false]){
    const cards=[],writes=[];
    const loot=createSharedPartyLoot({netGot:(_kind,_value,ref)=>cards.push(ref)});
    const card={id:"last",kind:"card",ref:4204};
    loot.send({shareLoot:()=>true},card);
    loot.deferSettlement(()=>writes.push([...cards]));
    loot.connection("offline");
    t.mock.timers.tick(60000);
    assert.deepEqual(writes,[]);
    if(replay){
      loot.connection("online");
      loot.receive(card);
    }else loot.connection("fatal");
    t.mock.timers.tick(60000);
    assert.deepEqual(writes,replay?[[4204]]:[[]]);
  }
});

test("tearing down a battle cancels its pending save",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const loot=createSharedPartyLoot({netGot(){}});
  loot.send({shareLoot:()=>true},{id:"old",kind:"card",ref:4204});
  assert.equal(loot.deferSettlement(()=>assert.fail("stale settlement")),true);
  loot.close();
  t.mock.timers.tick(60000);
});

test("host echoes cannot erase local damage before the next outgoing hit report",()=>{
  const enemy={hp:90,netHp:100,dead:false};
  capturePendingPartyDamage(enemy);
  enemy.hp=Math.min(enemy.hp,100);enemy.netHp=enemy.hp;
  capturePendingPartyDamage(enemy);
  enemy.hp=Math.min(enemy.hp,100);enemy.netHp=enemy.hp;
  assert.equal(takePendingPartyDamage(enemy),10);
  assert.equal(takePendingPartyDamage(enemy),0,"the preserved hit is reported once");
});

test("multiple local hits survive intervening host damage and a local kill",()=>{
  const enemy={hp:90,netHp:100,dead:false};
  capturePendingPartyDamage(enemy);enemy.hp=80;enemy.netHp=80;
  enemy.hp-=5;
  assert.equal(takePendingPartyDamage(enemy),15);
  enemy.hp=0;enemy.dead=true;
  capturePendingPartyDamage(enemy);
  assert.equal(takePendingPartyDamage(enemy),75);
  assert.equal(takePendingPartyDamage(enemy),0);
});

test("a delayed Maya snapshot at double speed cannot imitate a burrow after a large local hit",()=>{
  const enemy={maxHp:1000,hp:700,netHp:700};
  enemy.hp-=200;
  capturePendingPartyDamage(enemy);
  enemy.hp=mayaReplicaHp(enemy,700,false);
  assert.equal(enemy.hp,500);
  assert.equal(takePendingPartyDamage(enemy),200);
  assert.equal(mayaReplicaHp(enemy,500,false),500);
  assert.equal(mayaReplicaHp(enemy,1000,true),1000);
  assert.equal(mayaReplicaHp({hp:100,maxHp:1000,wbHostHp:200},1000,false),1000);
});

test("each player's Stem Worm cards count once regardless of battle host",()=>{
  for(const [cards,expected] of [
    [[0,0],0], [[4,0],.2], [[4,4],.4], [[1,2,4],7/30], [[4,4,4],.4],
  ]){
    for(const [host,count] of cards.entries()){
      const mates=new Map();
      for(const [id,n] of cards.entries())if(id!==host)mates.set(id,{avatar:{player:{}},stemWormPct:n*10});
      const own=count*.1;
      assert.equal(partyExtraGemChance({extraGemChance:own,ext:{stemWormChance:own}},mates),expected);
    }
  }
});

test("Stem Worm follows the shared EXP roster without averaging Steal",()=>{
  const stats={extraGemChance:.4+.06,ext:{stemWormChance:.4}};
  const mates=new Map([[1,{avatar:{player:{}},stemWormPct:20}],[2,{avatar:{player:null},stemWormPct:40}]]);
  const check=bonus=>assert.ok(Math.abs(partyExtraGemChance(stats,mates)-(.06+bonus))<1e-12);
  check(.3);
  mates.delete(1);
  check(.4);
  mates.set(1,{avatar:{player:{}}}); // A client without the optional card field.
  check(.2);
  mates.get(1).stemWormPct=40;
  check(.4);
});
