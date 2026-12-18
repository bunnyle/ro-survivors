import assert from "node:assert/strict";
import { test } from "node:test";
import { nextBattleSpeed, resolveBattleAutoChoice, canSimplifyBattleDrop, battleControlKeys, pickSkillDeity, wantsAutoDeity } from "../ro-survivors-frontend-2026-12-02/standalone-battle-controls.js";
import { createBattleEffects } from "../ro-survivors-frontend-2026-12-02/standalone-battle-effects.js";

function battleEffects(options = {}) {
  const settings = { fxQuality:"high", resolution:"high", fpsCap:false, fpsLimit:60, ...options };
  const changes = [];
  const effects = createBattleEffects(settings, () => changes.push(settings.fxQuality));
  function run(ms, frames) {
    for (let i = 0; i < frames; i++) effects.frame(ms);
    return settings.fxQuality;
  }
  function update(patch) {
    Object.assign(settings, patch);
    effects.settingsChanged(patch);
  }
  return { effects, settings, changes, run, update };
}

test("consecutive slow seconds lower effects one level at a time and longer smooth periods restore them", () => {
  const { effects, changes, settings, run } = battleEffects();
  assert.equal(run(25, 119), "high");
  assert.equal(run(25, 1), "mid");
  assert.equal(run(50, 59), "mid");
  assert.equal(run(50, 1), "low");
  assert.equal(effects.preferred, "high");
  assert.equal(run(20, 350), "low", "50 FPS falls between the thresholds");
  assert.equal(run(16, 63 * 5), "low");
  assert.equal(run(16, 63), "mid");
  assert.equal(run(16, 63 * 6), "high");
  assert.deepEqual(changes, ["mid", "low", "mid", "high"]);
  assert.equal(settings.resolution, "high");
});

test("brief stalls, interruptions and changes to the FPS cap break a streak", () => {
  const { effects, run, update, changes } = battleEffects();
  for (const interrupt of [() => run(20, 50), () => effects.frame(3000), effects.suspend]) {
    run(50, 40);
    interrupt();
  }
  run(50, 40);
  update({fpsCap:true, fpsLimit:30});
  assert.equal(run(50, 20), "high");
  assert.equal(run(1000 / 30, 300), "high");
  assert.deepEqual(changes, []);
  assert.equal(run(50, 60), "mid");
  assert.equal(run(1000 / 30, 186), "high");
});

test("temporary effects stay within the latest manual choice and never overwrite resolution", () => {
  const { effects, run, update, settings } = battleEffects({fxQuality:"mid", resolution:"low"});
  assert.equal(run(50, 60), "low");
  update({resolution:"mid"});
  assert.equal(effects.preferred, "mid");
  assert.equal(run(16, 63 * 12), "mid");
  run(50, 60);
  update({fxQuality:"low"});
  assert.equal(run(16, 63 * 12), "low");
  effects.reset();
  assert.equal(settings.fxQuality, "low");
  assert.equal(settings.resolution, "mid");
});

test("party speed and skip controls stay absent before coop initialization while auto choices remain available",()=>{
  assert.deepEqual(battleControlKeys({standaloneParty:{}}),["autoPick","autoChest","autoDeity"]);
  assert.deepEqual(battleControlKeys({}),["speed","compact","autoPick","autoChest","autoDeity"]);
  // A world boss run keeps its fixed speed: no speed button (practice keeps it).
  assert.deepEqual(battleControlKeys({script:{worldRun:true}}),["autoPick","autoChest","autoDeity"]);
  assert.deepEqual(battleControlKeys({script:{guildWar:true}}),["autoPick","autoChest","autoDeity"]);
  assert.deepEqual(battleControlKeys({script:{}}),["speed","compact","autoPick","autoChest","autoDeity"]);
});

test("direct duel drafting cannot bypass its counted choices with expedition auto controls",()=>{
 const game={standaloneParty:{room:{pvpRules:"duel"}},state:"levelup",autoPick:true,pendingLevelUps:1,hand:{level:[{id:"bash"}]}};
 assert.deepEqual(battleControlKeys(game),[]);
 assert.equal(resolveBattleAutoChoice(game,"autoPick",{closePicker:()=>assert.fail("Must retain the counted draft offer")}),false);
});

test("auto chest keeps replacement-only choices manual, even with a deity missing", () => {
  const game = {state:"levelup",autoChest:true,autoDeity:true,runItems:{slots:new Map([["artifact",{item:"old"}]])},
    hand:{chest:[{slot:"artifact",item:"replacement"}]},needsSkillDeity:()=>true,skillDeitySkills:()=>["bash"],
    chooseSkillDeity:()=>assert.fail("Must not settle the deity under an open chest")};
  const unexpected = () => assert.fail("Must not consume the offer");
  assert.equal(resolveBattleAutoChoice(game,"autoChest",{pickChest:unexpected,closePicker:unexpected}),false);
});

const deityGame = extra => {
  const game = {state:"levelup",hand:null,pendingLevelUps:0,focused:new Set(),
    weapons:[{id:"bash",rank:3},{id:"magnum",rank:5},{id:"provoke",rank:5}],
    needsSkillDeity:()=>!game.deity,skillDeitySkills:()=>["bash","magnum","provoke"],
    chooseSkillDeity:id=>{game.deity=id;game.state="playing";},...extra};
  return game;
};

test("auto deity goes to the most-upgraded skill, a marked one first among equals", () => {
  const game = deityGame();
  assert.equal(pickSkillDeity(game,["bash","magnum","provoke"],()=>0),"magnum");
  assert.equal(pickSkillDeity(game,["bash","magnum","provoke"],()=>0.99),"provoke");
  game.focused.add("provoke");
  assert.equal(pickSkillDeity(game,["bash","magnum","provoke"],()=>0),"provoke");
  game.focused=new Set(["bash"]);
  assert.equal(pickSkillDeity(game,["bash","magnum","provoke"],()=>0),"magnum");
  assert.equal(pickSkillDeity(game,[]),null);
});

test("the deity has its own auto switch: it settles the open picker or the pending slot", () => {
  let closed=0;
  const game = deityGame({autoDeity:true,focused:new Set(["magnum"])});
  assert.equal(wantsAutoDeity(game),true);
  assert.equal(resolveBattleAutoChoice(game,"autoDeity",{closePicker:()=>closed++}),true);
  assert.deepEqual([game.deity,game.state,closed],["magnum","playing",1]);
  const later = deityGame({autoDeity:true,state:"playing",focused:new Set(["provoke"])});
  assert.equal(resolveBattleAutoChoice(later,"autoDeity",{closePicker:()=>assert.fail("No picker open")}),true);
  assert.equal(later.deity,"provoke");
  for (const key of ["autoPick","autoChest"]) {
    const other = deityGame({[key]:true});
    assert.equal(wantsAutoDeity(other),false, `${key} must not pick the deity`);
    assert.equal(resolveBattleAutoChoice(other,key,{closePicker:()=>assert.fail()}),false);
    assert.equal(other.deity,undefined);
  }
  const off = deityGame({state:"playing"});
  assert.equal(resolveBattleAutoChoice(off,"autoDeity",{closePicker:()=>assert.fail()}),false);
  assert.equal(off.deity,undefined);
});

test("auto choice uses the latest hand and matching item refinements", () => {
  const choice={slot:"artifact",item:"current",refine:2};let closed=0,picked;
  const game={state:"levelup",autoChest:true,runItems:{slots:new Map([["artifact",{item:"current"}]])},
    hand:{chest:[{slot:"artifact",item:"replacement"},choice]},chooseChest:value=>picked=value};
  assert.equal(resolveBattleAutoChoice(game,"autoChest",{
    pickChest:(_game,choices)=>{assert.deepEqual(choices,[choice]);return choices[0]},closePicker:()=>closed++,
  }),true);
  assert.equal(picked,choice);assert.equal(closed,1);
});

test("drop simplification preserves roll decisions and unlock presentations", () => {
  for(const kind of ["gear","card","egg"]) {
    assert.equal(canSimplifyBattleDrop({kind}),true);
    assert.equal(canSimplifyBattleDrop({kind,roll:{}}),false);
    assert.equal(canSimplifyBattleDrop({kind,result:{}}),false);
  }
  for(const kind of ["dye","cosmetic"])assert.equal(canSimplifyBattleDrop({kind}),false);
  assert.deepEqual([1,2,3].map(nextBattleSpeed),[2,3,1]);
});
