import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { glastAdvancement, hasGlastAdvancement } from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim-story.js";

import { GEFFEN_DUNGEON_STAGE } from "../ro-survivors-frontend-2026-12-02/standalone-geffen-dungeon.js";
import { jobLevelCap } from "../ro-survivors-frontend-2026-12-02/standalone-awakening.js";

const build = new URL("../ro-survivors-frontend-2026-12-02/build/", import.meta.url);
const main = readFileSync(new URL("main-B5fPZH1M.js", build), "utf8");
const soul = readFileSync(new URL("soul_linker-JI7_ZzFw.js", build), "utf8");

const jobMaxByRank = Function(`return ${soul.match(/,XK=(\{1:50,2:50,3:100\}),/)[1]}`)();
const jobRankOffset = Function("Oa", `${main.match(/function jobRankOffset\(a\)\{[^}]*\}/)[0]};return jobRankOffset`)(jobMaxByRank);
const jobRank = job => ({ rank: ["swordsman","mage","archer","acolyte","thief","merchant"].includes(job) ? 1 : 2 });
const capFor = Function("_e", "hasGlastAdvancement", "Oa", "awakenJobCap$",
  main.slice(main.indexOf("function Wi("), main.indexOf("function jobRankOffset(")) + ";return Wi",
)(jobRank, hasGlastAdvancement, jobMaxByRank, jobLevelCap);

test("every advanced second job can reach Job Lv 100", () => {
  for (const job of ["knight","crusader","wizard","sage","hunter","bard","priest","monk",
    "assassin","rogue","blacksmith","alchemist"]) {
    for (const gender of ["m","f"]) {
      const character = { job, look: { gender } };
      assert.equal(capFor(character), 50);
      assert.equal(capFor({ ...character, advancedJob: glastAdvancement(character).id }), 100);
      assert.equal(capFor({ ...character, advancedJob: "invalid" }), 50);
    }
  }
  assert.equal(capFor("knight"), 50);
  assert.equal(capFor("swordsman"), 50);
});

const stages = [...main.matchAll(/\{id:"([a-z_]+)",name:"[^"]*",[^{}]{0,300}?tier:(\d)/g)]
  .map(([, id, tier]) => ({ id, tier: Number(tier) }));
const jobCap = id => id === "geffen_dungeon" ? GEFFEN_DUNGEON_STAGE.jobCap : Number(soul.match(new RegExp(`[,{]${id}:\\{map:"[^"]*",(?:[^{}]|\\{[^{}]*\\})*?jobCap:(\\d+)`))[1]);
const stageRank = id => stages.find(stage => stage.id === id).tier >= 3 ? 2 : 1;

// Mirrors the patched Iw: the stage cap and the character's level are compared on the cumulative job ladder.
function jobMultiplier(stageId, charRank, jobLevel) {
  const cap = jobCap(stageId) + jobRankOffset(stageRank(stageId)) - jobRankOffset(charRank);
  const over = jobLevel - cap;
  const decay = stageRank(stageId) < charRank ? 0.1 : 0.5;
  return over < 0 ? 1 : decay ** (over + 1);
}

test("the run's job EXP cap is compared on the cumulative first + second job ladder", () => {
  assert.match(main, /this\.jobCap=\(t\.jobCap\?\?1\/0\)\+jobRankOffset\(t\.jobRank\?\?1\)-jobRankOffset\(e\.job\?_e\(e\.job\)\.rank\?\?1:1\),/);
  assert.match(main, /const n=this\.jobLevel-this\.jobCap,o=s\*NL\*this\.jobMult\*\(n<0\?1:this\.jobDecay\*\*\(n\+1\)\)/);
  // An awakened Ninja or Gunslinger counts as a second job here (tests/standalone-awakening.test.mjs).
  assert.match(main, /this\.jobDecay=\(t\.jobRank\?\?1\)<awakenRank\$\(e\.job\?_e\(e\.job\)\.rank:1,\{awakened:awakened\$\(e\)\}\)\?tR:jobHalving\}/);
  assert.match(main, /const tR=\.1,jobHalving=\.5;/);
  assert.match(main, /W\.charExp=new Iw\(a,\{jobCap:m\.jobCap,jobRank:stageJobRank\(s\),/);
  assert.equal(jobRankOffset(1), 0);
  assert.equal(jobRankOffset(2), 50);
});

test("second jobs get no job EXP from first-job stages and full job EXP on the Geffen arc", () => {
  for (const { id, tier } of stages.filter(stage => stage.tier < 3 && stage.id !== "prt_castle")) {
    assert.ok(jobMultiplier(id, 2, 1) < 0.0011, `${id} (tier ${tier}) still pays a fresh second job`);
  }
  assert.equal(jobMultiplier("payon_cave", 1, 45), 1);
  assert.equal(jobMultiplier("geffen", 2, 1), 1);
  assert.equal(jobMultiplier("orc_village", 2, 39), 1);
  assert.equal(jobMultiplier("orc_village", 1, 49), 1);
});

test("past the cap, job EXP halves per level on stages of the character's own job rank", () => {
  // A Job Lv 42-43 Crusader in Orc Village (cap 42) used to get 10% and then 1%.
  assert.equal(jobMultiplier("orc_village", 2, 42), 0.5);
  assert.equal(jobMultiplier("orc_village", 2, 43), 0.25);
  assert.equal(jobMultiplier("pyramid", 2, 42), 0.5 ** 5);
  assert.equal(jobMultiplier("payon_cave", 1, 50), 0.5 ** 2);
  // A second job on a first-job stage keeps the tenfold drop per level.
  assert.ok(jobMultiplier("payon_cave", 2, 1) < 0.0011);
});

test("second-job caps rise along the tier 3 stage order with Orc Village at Job Lv 42, Labyrinth Forest at 46 and Glast Heim at 50", () => {
  const caps = stages.filter(stage => stage.tier === 3).map(stage => [stage.id, jobCap(stage.id)]);
  assert.deepEqual(caps.map(([id]) => id), ["geffen", "goblin_camp", "goblin_throne", "pyramid", "orc_village", "labyrinth", "glast_heim"]);
  for (let i = 1; i < caps.length; i++) assert.ok(caps[i][1] > caps[i - 1][1], `${caps[i][0]} cap must exceed ${caps[i - 1][0]}`);
  assert.equal(jobCap("orc_village"), 42);
  assert.equal(jobCap("labyrinth"), 46);
  assert.equal(jobCap("glast_heim"), 50);
  assert.match(main, /stageJobRank\(t\.id\)>=2\?S\("2ª clase ","2nd job ","二轉 ","2ª classe ","二次職 "\):""/);
});

test("the first T4 expedition gives advanced jobs full experience up to Job Lv 100", () => {
  assert.equal(stages.find(s=>s.id === "geffen_dungeon").tier,4);
  assert.equal(jobCap("geffen_dungeon"),100);
  assert.equal(jobMultiplier("geffen_dungeon",2,99),1);
});
