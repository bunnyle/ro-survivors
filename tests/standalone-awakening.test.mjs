import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AWAKENING, AWAKENING_JOBS, isAwakened, jobLevelCap, jobExpLevel, awakenedRank, applyAwakenedBody,
} from "../ro-survivors-frontend-2026-12-02/standalone-awakening.js";

const build = new URL("../ro-survivors-frontend-2026-12-02/build/", import.meta.url);
const main = readFileSync(new URL("main-B5fPZH1M.js", build), "utf8");
const linker = readFileSync(new URL("soul_linker-JI7_ZzFw.js", build), "utf8");

const ninja = (extra = {}) => ({ job: "ninja", stagesCleared: [], ...extra });

test("Ninja and Gunslinger awaken by clearing Prontera Castle; other classes never do", () => {
  assert.deepEqual(AWAKENING_JOBS, ["ninja", "gunslinger"]);
  assert.equal(isAwakened(ninja()), false);
  assert.equal(isAwakened(ninja({ stagesCleared: ["payon_cave"] })), false);
  assert.equal(isAwakened(ninja({ stagesCleared: ["prt_castle"] })), true);
  assert.equal(isAwakened({ job: "gunslinger", stagesCleared: ["prt_castle"] }), true);
  assert.equal(isAwakened({ job: "taekwon", stagesCleared: ["prt_castle"] }), false, "Taekwon is promoted instead");
  assert.equal(isAwakened({ job: "swordsman", stagesCleared: ["prt_castle"] }), false);
  assert.equal(isAwakened({ ...ninja({ stagesCleared: ["prt_castle"] }), promotion: "knight" }), false);
  assert.equal(isAwakened(null), false);
});

test("an awakened character's Job Lv cap is 100, and Job Lv 51-100 cost what 1-50 do", () => {
  const awakened = ninja({ stagesCleared: ["prt_castle"] });
  assert.equal(jobLevelCap(ninja(), 50), 50);
  assert.equal(jobLevelCap(awakened, 50), 100);
  assert.equal(jobLevelCap(undefined, 50), 50);
  for (const level of [1, 25, 50]) assert.equal(jobExpLevel(level, awakened), level);
  assert.equal(jobExpLevel(51, awakened), 1);
  assert.equal(jobExpLevel(99, awakened), 49);
  const paladin = { job: "crusader", advancedJob: "paladin", stagesCleared: ["prt_castle", "glast_heim"] };
  for (let level = 50; level < 100; level++) assert.equal(jobExpLevel(level, paladin), level);
});

test("an awakened body: 2nd-job HP, power growth rank and skill slots", () => {
  assert.equal(awakenedRank(undefined, null), 1);
  assert.equal(awakenedRank(undefined, { awakened: true }), 2);
  assert.equal(awakenedRank(2, { awakened: false }), 2);
  assert.equal(applyAwakenedBody({ maxHp: 90 }, { awakened: true }).maxHp, 90 * AWAKENING.hpMult);
  assert.equal(applyAwakenedBody({ maxHp: 90 }, {}).maxHp, 90);
  assert.ok(90 * AWAKENING.hpMult >= 205 && 95 * AWAKENING.hpMult <= 380, "inside the 2nd-job HP range");
});

test("the game reads the awakening for job caps, stats, skill slots and the castle ending", () => {
  assert.match(main, /return awakenJobCap\$\(character, Oa\[_e\(job\)\.rank \?\? 1\]\)/);
  for (const call of ["Wi(e.job,e)", "Wi(a.job,a))", "Wi(s.job,s)", "t.jobLevel>=Wi(t.job,t)", "t.jobLevel=Wi(t.job,t)"]) assert.ok(main.includes(call), call);
  assert.ok(main.includes("W.look={look:characterSpriteLook(a),equip:Qs(a),promotion:a.promotion,awakened:awakened$(a)}"));
  assert.ok(main.includes("awakenBody$(t,this.look)") && main.includes("awakenBody$(e,this.look)"));
  assert.ok(main.includes("i=awakenRank$(o.rank,this.look)") && main.includes("Nm(e,awakenRank$(s.rank,this.look),s.id)"));
  assert.ok(main.includes("get maxSkills(){return GE(awakenRank$(this.classDef.rank,this.look))}"));
  assert.match(main, /if\(h&&awakeningJob\$\(t\.classDef\.id\)\)\{[^}]*h\.awakened=!0,t\.recomputeStats\(\)/);
  assert.ok(linker.includes("function VQ(t,character){const e=xC*awakenExpLevel$(t,character);"));
  // Back on a first-job stage an awakened character loses Job EXP tenfold per level, as a 2nd job does.
  assert.ok(main.includes("this.jobDecay=(t.jobRank??1)<awakenRank$(e.job?_e(e.job).rank:1,{awakened:awakened$(e)})?tR:jobHalving}"));
  for (const line of ["Aun así, no irás a Geffen tal como estás. Deja que despierte lo que llevas dentro.",
    "Has despertado: más vida y más fuerza, un hueco de habilidad más, y tu Job Lv puede subir hasta 100."]) {
    assert.ok(main.includes(`d("${line}")`), line);
    assert.equal(linker.split(`"${line}":`).length - 1, 4, `translated four times: ${line}`);
  }
});
