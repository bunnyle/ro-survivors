import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  CLOCK_TOWER_STAGE as stage, CLOCK_TOWER_NAME, CLOCK_TOWER_MONSTERS as monsters,
  CLOCK_TOWER_GEAR as gear, CLOCK_TOWER_TRAITS as traits, clockTowerText,
} from "../ro-survivors-frontend-2026-12-02/standalone-clock-tower.js";
import {
  TIME_STOP, startTimeStop, updateClockCast, releaseTimeStop, captureTimeStop, restoreTimeStop,
} from "../ro-survivors-frontend-2026-12-02/standalone-time-stop.js";
import { bossAttackRate } from "../ro-survivors-frontend-2026-12-02/standalone-boss-fury.js";
import { scoreStatChanges } from "../ro-survivors-frontend-2026-12-02/standalone-gear-score.js";
import {
  triggerPunk, clockGuardDamage, clockCardDamage, triggerTimeholder,
  captureClockCardTimers, restoreClockCardTimers,
} from "../ro-survivors-frontend-2026-12-02/standalone-clock-tower-cards.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const read = path => readFileSync(new URL(path, assets));
const json = path => JSON.parse(read(path));
const sha = file => createHash("sha256").update(read(file)).digest("hex");
const folder = "maps/c_tower2/";
const manifest = json("manifest.json");
const map = json(folder + "map.json");
const provenance = json(folder + "import-provenance.json");

test("Clock Tower card GS uses combat weights, limited targets and maximum uptime",()=>{
  const weights={damageMult:250,bossEliteMult:70,speedMult:120,stunChance:120,maxHpPct:180,
    damageReduction:250,expMult:60,endureReflect:40,lifesteal:300,dotDmg:80};
  const value=ext=>scoreStatChanges({ext:{}},{ext},weights,{},true);
  assert.equal(value({punkSpeed:.2}),8);
  assert.equal(value({alarmHp:.05}),9);
  assert.equal(value({clockGuard:.4}),25);
  assert.equal(value({magicBossDamage:.15}),10.5);
  assert.equal(value({physicalMobDamage:.15}),9.375);
  assert.equal(value({timeholderMatk:.15}),46.5);
});

test("Clock guard checks damage after shields and respects the remaining reduction cap", () => {
  const game={time:0,stats:{maxHp:1000,ext:{clockGuard:.4}}};
  assert.equal(clockGuardDamage(game,199,0,.75),199);
  assert.equal(clockGuardDamage(game,300,.75,.75),300);
  assert.equal(game.clockReadyAt,undefined);
  assert.equal(clockGuardDamage(game,300,.7,.75),250);
  assert.equal(game.clockReadyAt,8);
  game.time=7.99;
  assert.equal(clockGuardDamage(game,300,0,.75),300);
  game.time=8;
  assert.equal(clockGuardDamage(game,300,0,.75),180);
});

test("Punk does not refresh on repeated dodges and cooldowns survive pause and resume", () => {
  const game={time:100,stats:{ext:{punkSpeed:.2}}};
  assert.ok(triggerPunk(game));
  game.time=101;
  assert.equal(triggerPunk(game),false);
  const snapshot=captureClockCardTimers(game);
  assert.deepEqual(snapshot,{clockCardTimers:{punkUntil:1,punkReadyAt:5}});
  const resumed={time:225,stats:game.stats};
  restoreClockCardTimers(resumed,{...snapshot.clockCardTimers,clockReadyAt:Infinity,timeholderReadyAt:99});
  assert.equal(resumed.punkUntil,226);
  assert.equal(resumed.clockReadyAt,undefined);
  assert.equal(resumed.timeholderReadyAt,235);
  resumed.time=230;
  assert.ok(triggerPunk(resumed));
});

test("Elder and Angry Clock have mutually exclusive damage targets",()=>{
  const ext={magicBossDamage:.15,physicalMobDamage:.15};
  for (const def of monsters) {
    assert.equal(clockCardDamage(ext,{def},["physical"]),def.boss?1:1.15);
    assert.equal(clockCardDamage(ext,{def},["magic"]),def.boss?1.15:1);
    assert.equal(clockCardDamage(ext,{def},undefined),1);
  }
});

test("only a direct magic hit with living nearby mobs spends the Timeholder cooldown",()=>{
  const unit=(x,def={})=>({x,y:100,hp:100,view:{},def});
  const boss=unit(0,{boss:"mvp"}), elite={...unit(160),elite:true}, outside=unit(161);
  const game={time:11,stats:{ext:{timeholderMatk:.15}},player:{},enemies:[boss,unit(5,{boss:"mini"}),outside,{...unit(42),hp:0}]};
  const cast=(hit={},tags=["magic"])=>triggerTimeholder(game,boss,hit,tags);
  assert.equal(cast(),false);
  game.enemies.push(elite);
  for (const hit of [{dot:true},{reflect:true},{reflected:true}]) assert.equal(cast(hit),false);
  assert.equal(cast({},["physical"]),false);
  assert.equal(cast({},["magic","ground","persistent"]),false);
  assert.equal(game.timeholderReadyAt,undefined);
  assert.ok(cast());
  assert.equal(elite.clockStopUntil,12.5);
  assert.equal(game.timeholderReadyAt,21);
  assert.equal(game.enemies.filter(m=>m.view.timeStopped).length,1);
  outside.x=1;
  game.time=20.99;
  assert.equal(cast(),false);
  game.time=21;
  assert.ok(cast());
  assert.equal(outside.clockStopUntil,22.5);
});

function castFixture(fury=false) {
  const boss = { def:{id:"timeholder"}, tierFury:fury, x:0,y:0,castLockUntil:0,face(){},setState(){} };
  const player = {x:120,y:80,sprite:{},moving:true};
  const game = {
    time:550, player, bosses:[boss], weapons:[], buffValue:()=>0,
    bossBrains:new Map([[boss,{skills:[TIME_STOP],ready:[8]}]]),
    zoneDecal(kind) {
      assert.equal(kind,"clock");
      return {dispose(){this.disposed=true}};
    },
  };
  startTimeStop(game,boss,{aim:()=>player},bossAttackRate(boss));
  return game;
}

test("Time Stop cancels before impact on Fury or boss death and respects immunity", () => {
  for (const cancel of [
    g=>g.bosses[0].tierFury=true, g=>g.bosses[0].dead=true, g=>g.player.dead=true,
    g=>g.pickShieldUntil=554, g=>g.buffValue=key=>Number(key==="immune"),
    g=>g.player.x+=TIME_STOP.radius+1,
  ]) {
    const g=castFixture(), {dial,until}=g.clockCast;
    cancel(g);
    g.time=until;
    updateClockCast(g,()=>assert.fail("Unexpected stone curse"));
    assert.ok(dial.disposed && !g.clockCast && !g.player.sprite.timeStopped);
  }
});

test("the dial resumes on its original spot and only interrupts the player for three seconds", () => {
  for (const fury of [false,true]) {
    const g=castFixture(fury), duration=fury?1.2:2.4;
    g.time+=duration/2;
    g.player.x+=60;
    const save=JSON.parse(JSON.stringify(captureTimeStop(g)));
    g.clockCast=null;
    const brain=g.bossBrains.get(g.bosses[0]);
    brain.ready[0]=0;
    restoreTimeStop(g,save.timeStop,bossAttackRate);
    assert.equal(g.clockCast.dial.x,120);
    assert.equal(brain.ready[0],8);
    assert.ok(Math.abs(g.clockCast.dial.progress-.5)<1e-8);
    let cancelled=0, hits=0;
    g.weapons=["sword","bash"].map(id=>({id,casting:true,echo:{},endCast(game,completed){
      assert.equal(completed,false);
      cancelled++;
    }}));
    g.time+=duration/2;
    updateClockCast(g,()=>hits++);
    assert.equal(hits,1);
    assert.equal(cancelled,2);
    assert.ok(g.weapons.every(w=>!w.echo));
    assert.equal(g.bosses[0].castLockUntil,0);
    const active=captureTimeStop(g).timeStop;
    assert.equal(active.left,3);
    assert.ok(!Object.hasOwn(active,"lock"));
    // Older saves included a separate boss lock for the stop and a 0.5 s grace period.
    const resumed=castFixture(fury);
    resumed.clockCast=null;
    restoreTimeStop(resumed,{...active,lock:3.5},bossAttackRate);
    assert.ok(resumed.player.sprite.timeStopped);
    assert.equal(resumed.bosses[0].castLockUntil,0);
    g.time+=2.999;
    assert.equal(releaseTimeStop(g),false);
    g.time+=.001;
    assert.equal(releaseTimeStop(g),true);
    assert.equal(g.player.sprite.timeStopped,false);
  }
});

test("Clock Tower uses the supplied minimap unchanged and the c_tower2 track", () => {
  assert.equal(stage.map, "c_tower2");
  assert.equal(map.source, stage.map);
  assert.equal(manifest.maps[stage.map], folder + "map.json");
  assert.equal(sha(folder + map.minimap), "5444d8efe12a369ea4076cb3b3fd2789f8bef56b690d138b84078b0e44708b2a");
  assert.equal(provenance.bgm.track, "60.mp3");
  assert.equal(sha(manifest.bgm[stage.bgm]), "f49b72aebfd5a12a3da926d0662ed5b25003efb744142508f0cc4941a476985f");
  for (const {file,sha256} of [...provenance.outputs,...provenance.sharedOutputs]) {
    assert.equal(sha(file), sha256, file);
  }
  assert.equal(json(folder + map.models).instances.length, 29);
  assert.equal(read(folder + map.cells).length, map.width * map.height * 8 * 4);
  assert.equal(read(folder + map.altitude.file).length, map.collision.w * map.collision.h * 4 * 4);
});

test("only connected cells in the pictured hall are playable, including both spawns", () => {
  const {w,h,file} = map.collision;
  const mask = read(folder + file);
  const [left,top] = provenance.map.sourceBoundsGAT;
  const {x0,y0,x1,y1} = map.minimapBounds;
  assert.deepEqual([x0+left,y0+top,x1+left,y1+top], [99,99,204,200]);
  assert.equal(mask.length,w*h);
  const cell = ([x,y]) => y*w+x;
  const source = (x,y) => cell([x-left,y-top]);
  assert.deepEqual(map.start,stage.start);
  assert.equal(cell(stage.start),source(185,146));
  const seen = new Set([cell(stage.start)]);
  for (const i of seen) {
    const x=i%w, y=Math.floor(i/w);
    assert.ok(x>=x0 && y>=y0 && x<x1 && y<y1);
    assert.equal(mask[i],1);
    for (const next of [i-w,i+w,i-1,i+1]) if (mask[next]) seen.add(next);
  }
  assert.equal(seen.size,7608);
  assert.equal(seen.size,mask.reduce((sum,value)=>sum+value,0));
  assert.ok(seen.has(cell(stage.mvpAt)));
  for (const point of [[150,112],[124,150],[150,183]]) assert.ok(seen.has(source(...point)));
  // Central shaft, four pillars, isolated northeast platform and exits.
  for (const point of [[150,150],[135,125],[164,125],[135,174],[164,174],[183,104],[150,98],[204,146],[150,200]]) {
    assert.equal(mask[source(...point)],0,point.join(","));
  }
});

test("Clock Tower has continuous waves, registered monsters, gear and eight-direction actions", () => {
  const ids = new Set([...stage.waves.flatMap(w=>w.pool), ...stage.bosses.map(b=>b.id)]);
  assert.deepEqual(ids, new Set(monsters.map(m=>m.id)));
  assert.equal(clockTowerText("zh-TW",CLOCK_TOWER_NAME),"艾爾帕蘭鐘塔");
  for (const {id,name,sprite=id} of monsters) {
    assert.ok(clockTowerText("zh-TW",name));
    assert.equal(traits[id].length,3);
    assert.ok(gear[id].length && gear[id].every(drop=>manifest.items[drop.id] && drop.rate>0));
    const {actions} = json(manifest.sprites[sprite]);
    for (const action of ["idle","walk","attack","hurt","die"]) {
      assert.equal(actions[action].dirs.length,8);
      for (const sound of Object.values(actions[action].sounds)) assert.ok(manifest.sounds[sound]);
    }
  }
  let elapsed=0;
  for (const wave of stage.waves) {
    assert.equal(wave.from,elapsed);
    assert.ok(wave.to>wave.from && wave.pool.length>0);
    elapsed=wave.to;
  }
  assert.equal(elapsed,stage.runLength);
  assert.equal(stage.bosses.at(-1).t+stage.mvpTime,stage.runLength);
});
