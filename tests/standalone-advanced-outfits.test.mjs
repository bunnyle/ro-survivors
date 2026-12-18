import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { advancedAppearance, advancedOutfit } from "../ro-survivors-frontend-2026-12-02/standalone-advanced-outfits.js";
import { glastAdvancement } from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim-story.js";
import { validateLook } from "../ro-survivors-frontend-2026-12-02/standalone-town-protocol.js";
import { validatePartyProfile } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const jobs = [
  "knight", "crusader", "wizard", "sage", "hunter", "bard",
  "priest", "monk", "assassin", "rogue", "blacksmith", "alchemist",
];

test("all advancement routes resolve to their own outfit across both bodies and Peco mounts", () => {
  const outfits = new Set();
  for (const job of jobs) {
    for (const gender of ["m", "f"]) {
      const id = glastAdvancement({ job, look: { gender } }).id;
      assert.equal(advancedOutfit(job, gender), id);
      outfits.add(id);
    }
  }
  assert.equal(outfits.size, 13);
  assert.equal(advancedOutfit("knight_peco", "f"), "lord_knight");
  assert.equal(advancedOutfit("crusader_peco", "m"), "paladin");
  assert.equal(advancedOutfit("swordsman", "m"), undefined);
  assert.equal(advancedOutfit("soul_linker", "f"), undefined);
  assert.equal(advancedOutfit("bard", "unknown"), undefined);
});

test("the shipped original body atlases take priority for both character variants", () => {
  const { characters: { bodies } } = JSON.parse(readFileSync(new URL(
    "../ro-survivors-frontend-2026-12-02/assets/manifest.json", import.meta.url,
  )));
  const originalJobs = { crusader: "paladin", sage: "professor", hunter: "sniper", priest: "high_priest" };
  for (const [job, bodyJob] of Object.entries(originalJobs)) {
    for (const gender of ["m", "f"]) {
      assert.deepEqual(advancedAppearance(job, gender, bodies), { bodyJob });
    }
  }
});

test("missing variants resolve without selecting another body or an unmounted sprite", () => {
  const bodies = { paladin: { m: { json: "paladin_m.json" } } };
  assert.deepEqual(advancedAppearance("crusader_peco", "m", bodies), {});
  assert.deepEqual(advancedAppearance("crusader", "f", bodies), {});
  assert.deepEqual(advancedAppearance("bard", "f", { clown: { m: { json: "clown_m.json" } } }), {});
});

test("all original advanced job bodies and both Peco variants are available", () => {
  const { characters: { bodies } } = JSON.parse(readFileSync(new URL(
    "../ro-survivors-frontend-2026-12-02/assets/manifest.json", import.meta.url,
  )));
  for (const job of [...jobs, "knight_peco", "crusader_peco"]) {
    for (const gender of ["m","f"]) {
      const id = advancedOutfit(job,gender) + (job.endsWith("_peco") ? "_peco" : "");
      assert.deepEqual(advancedAppearance(job,gender,bodies), { bodyJob: id });
      const part = JSON.parse(readFileSync(new URL(
        "../ro-survivors-frontend-2026-12-02/assets/" + bodies[id][gender].json, import.meta.url,
      )));
      assert.equal(Object.keys(part.actions).length,13);
      for (const action of Object.values(part.actions)) {
        assert.equal(action.dirs.length,8);
        for (const direction of action.dirs) {
          assert.ok(direction.length > 0);
          for (const [frame,x,y] of direction) {
            assert.ok(part.frames[frame]);
            assert.ok(Number.isFinite(x) && Number.isFinite(y));
          }
        }
      }
    }
  }
});

test("Lord Knight front walk keeps the head attachment aligned across odd and even body frames", () => {
  const parts = new URL("../ro-survivors-frontend-2026-12-02/assets/parts/", import.meta.url);
  // ACT attachment relative to the cropped body's top-left. The silhouette
  // changes width over a stride, but the collar stays at the same height.
  for (const [gender, xs, y] of [
    ["m", [23, 22, 21, 23, 23, 22, 21, 22], 5],
    ["f", [22, 20, 20, 20, 22, 21, 21, 21], 3],
  ]) {
    const body = JSON.parse(readFileSync(new URL(`body_lord_knight_${gender}.json`, parts)));
    const attachments = body.actions.walk.dirs[0].map(([id, ax, ay]) => {
      const [, , , , ox, oy] = body.frames[id];
      return [ox + ax, oy + ay];
    });
    assert.deepEqual(attachments, xs.map(x => [x, y]), gender);
  }
});

test("the twenty imported bodies are covered by source and output checksums", () => {
  const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
  const provenance = JSON.parse(readFileSync(new URL("parts/advanced-jobs-provenance.json", assets)));
  assert.equal(provenance.bodies.length, 20);
  assert.equal(provenance.outputs.length, 60);
  for (const body of provenance.bodies) {
    assert.ok(provenance.sources[body.source + ".spr"]);
    assert.ok(provenance.sources[body.source + ".act"]);
    assert.ok(body.atlasSize.every(dimension => dimension <= 2048));
  }
  for (const { file, sha256 } of provenance.outputs) {
    assert.equal(createHash("sha256").update(readFileSync(new URL(file, assets))).digest("hex"), sha256, file);
  }
});

test("town and party appearance validation preserve only the approved outfit flag format", () => {
  const look = { job: "bard", gender: "f", hair: 1, hairColor: 0, cloth: 2, advancedOutfit: true };
  const allowedJobs = new Set(jobs);
  assert.equal(validateLook(look, allowedJobs).advancedOutfit, true);
  assert.equal(validatePartyProfile({ name: "Luna", look }).look.advancedOutfit, true);
  const invalid = { ...look, advancedOutfit: "gypsy" };
  assert.equal(validateLook(invalid, allowedJobs).advancedOutfit, undefined);
  assert.equal(validatePartyProfile({ name: "Luna", look: invalid }).look.advancedOutfit, undefined);
});
