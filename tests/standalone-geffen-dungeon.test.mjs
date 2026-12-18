import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  GEFFEN_DUNGEON_MONSTERS as monsters, GEFFEN_DUNGEON_STAGE as stage, updateBossMelee,
} from "../ro-survivors-frontend-2026-12-02/standalone-geffen-dungeon.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const folder = "maps/gef_dun01/";
const read = path => readFileSync(new URL(path, assets));
const json = path => JSON.parse(read(path));
const manifest = json("manifest.json");
const map = json(folder + "map.json");
const provenance = json(folder + "import-provenance.json");

test("Geffen uses the cropped 2F terrain and music, with native directional sprites from 3F", () => {
  assert.equal(stage.map, "gef_dun01");
  assert.equal(manifest.maps[stage.map], folder + "map.json");
  assert.equal(map.source, "gef_dun01");
  assert.equal(provenance.bgm.track, "21.mp3");
  assert.equal(manifest.bgm[stage.bgm], "bgm/geffen_dungeon.mp3");
  assert.deepEqual(provenance.map.sourceBoundsGAT, [120,150,264,294]);
  assert.deepEqual([map.width, map.height], [72,72]);
  assert.equal(read(folder + map.cells).length, 72*72*8*4);
  assert.equal(read(folder + map.heights).length, 72*72*4*4);
  assert.equal(read(folder + map.altitude.file).length, 144*144*4*4);
  const models = json(folder + map.models);
  assert.equal(models.instances.length, 122);
  for (const {pos:[x,,z]} of models.instances) {
    assert.ok(Math.abs(x) <= map.width*map.zoom/2 && Math.abs(z) <= map.height*map.zoom/2);
  }
  for (const file of [...provenance.outputs, ...provenance.sharedOutputs]) {
    assert.equal(createHash("sha256").update(read(file.file)).digest("hex"), file.sha256, file.file);
  }
  for (const {id, sprite = id} of monsters) {
    const data = json(manifest.sprites[sprite]);
    for (const action of ["idle","walk","attack","hurt","die"]) {
      assert.equal(data.actions[action].dirs.length, 8, id + " " + action);
    }
  }
});

test("all walkable cells are inside the southeast walls, connected to both spawns", () => {
  const mask = read(folder + map.collision.file);
  const { w, h } = map.collision;
  assert.deepEqual([w,h], [144,144]);
  assert.equal(mask.length, w*h);
  assert.deepEqual(map.start, stage.start);
  const cell = ([x,y]) => y*w + x;
  assert.equal(mask[cell(stage.start)], 1);
  const seen = new Set([cell(stage.start)]);
  for (const i of seen) {
    const x = (i % w) + 120, y = Math.floor(i / w) + 150;
    assert.ok(y >= 178 && y < 268 && x >= 150 && x < (y < 214 ? 236 : 220), x + "," + y);
    for (const next of [i-w, i+w, i-1, i+1]) if (mask[next] === 1) seen.add(next);
  }
  assert.equal(seen.size, 4984);
  assert.equal(seen.size, mask.reduce((sum,value)=>sum+value,0));
  assert.ok(seen.has(cell(stage.mvpAt)));
  // Both gates and the two buildings remain impassable.
  for (const point of [[29,94],[100,91],[95,45],[81,80]]) assert.equal(mask[cell(point)], 0);
});

test("only 3F combatants from gef_dun02 appear in the waves and boss schedule", () => {
  const definitions = new Map(monsters.map(def => [def.id,def]));
  const spriteOf = id => definitions.get(id).sprite ?? id;
  const regulars = new Set(stage.waves.flatMap(wave => wave.pool.map(spriteOf)));
  assert.deepEqual([...regulars].sort(), ["deviruchi","ghoul","hunter_fly","marionette","nightmare","whisper"]);
  assert.deepEqual(stage.bosses.map(({t,id}) => [t,spriteOf(id),definitions.get(id).boss]), [
    [180,"nightmare","mini"], [360,"deviruchi","mini"], [540,"doppelganger","mvp"],
  ]);
  assert.equal(stage.bosses.at(-1).t + stage.mvpTime, stage.runLength);
  assert.equal(stage.waves.at(-1).to, stage.runLength);
});

test("Geffen T4 covers levels 56 to 60 with each scheduled boss one level higher", () => {
  const byId = new Map(monsters.map(enemy => [enemy.id,enemy]));
  const levels = [...new Set(stage.waves.flatMap(wave => wave.pool.map(id => byId.get(id).level)))];
  assert.deepEqual(levels.sort((a,b)=>a-b), [56,57,58,59,60]);
  assert.deepEqual(stage.bosses.map(({id})=>byId.get(id).level), [58,59,60]);
  assert.equal(stage.jobCap, 100);
});

test("only Doppelganger swings in melee, and a wall or a cast cancels contact", () => {
  assert.deepEqual(monsters.filter(m=>m.bossMelee).map(m=>m.id), ["doppelganger"]);
  const player={x:0,y:0}, hits=[], sounds=[];
  const world={time:30, player, walk:{lineClear:()=>true}, hurtPlayer:damage=>hits.push(damage)};
  const unit={def:monsters.find(m=>m.id==="doppelganger"), x:70,y:0,damage:134,
    stopped:()=>false,face(){},setState(s){this.state=s},attackDuration:450,
    sprite:{sheet:{action:()=>({sounds:{3:"sword"}})}}};
  const step=()=>updateBossMelee(world,unit,player,{play:id=>sounds.push(id)});
  function reset() {
    Object.assign(unit,{state:"move",attackCd:0,busyUntil:0,blindUntil:0,hiddenUntil:0});
    world.walk.lineClear=()=>true;
  }
  for (const cancel of [
    ()=>{world.walk.lineClear=()=>false}, ()=>{unit.busyUntil=world.time+1},
    ()=>{unit.blindUntil=world.time+1}, ()=>{unit.hiddenUntil=world.time+1}
  ]) {
    reset();
    step();
    assert.ok(unit.basicStrike);
    cancel();
    world.time+=.15;
    step();
    assert.ok(!unit.basicStrike);
    assert.equal(hits.length,0);
  }
  reset();
  world.walk.lineClear=()=>false;
  step();
  assert.equal(unit.attackCd,0);
  world.walk.lineClear=()=>true;
  step();
  assert.equal(unit.attackCd,1.4);
  world.time+=.13;
  step();
  assert.equal(hits.length,0);
  world.time+=.01;
  step();
  step();
  assert.deepEqual(hits,[134*.30]);
  assert.equal(sounds.at(-1),"sword");
});
