import assert from "node:assert/strict";
import {test} from "node:test";
import {progressDigest, reconcileProgress} from "../ro-survivors-frontend-2026-12-02/cloud-save-sync.js";

test("progress identity ignores JSON object order and keeps array order", async () => {
  const a = {chars: [{id: "one", level: 12}, {id: "two", level: 3}], account: {kafra: 5}};
  const reordered = {account: {kafra: 5}, chars: [{level: 12, id: "one"}, {level: 3, id: "two"}]};
  assert.equal(await progressDigest(a), await progressDigest(reordered));
  assert.notEqual(await progressDigest(a), await progressDigest({...a, chars: [...a.chars].reverse()}));
});

test("only one changed copy can advance automatically", () => {
  const owner = "player";
  const base = {owner, revision: "r1", digest: "saved"};
  const oldCloud = {revision: "r1", digest: "saved"};
  const newCloud = {revision: "r2", digest: "new"};
  const decide = fields => reconcileProgress({owner, base, local: "saved", cloud: oldCloud, hasLocal: true, ...fields});
  assert.equal(decide({}), "adopt");
  assert.equal(decide({local: "local"}), "upload");
  assert.equal(decide({cloud: newCloud}), "restore");
  assert.equal(decide({cloud: newCloud, local: "local"}), "conflict");
  assert.equal(decide({cloud: newCloud, local: "new"}), "adopt");
  assert.equal(decide({base: null, cloud: newCloud, local: "fresh", hasLocal: false}), "restore");
  assert.equal(decide({base: null, cloud: newCloud}), "conflict");
  assert.equal(decide({base: null, cloud: null}), "upload");
  assert.equal(decide({base: null, cloud: null, hasLocal: false}), "idle");
  assert.equal(decide({owner: "different", local: "local"}), "conflict");
  assert.equal(decide({owner: "different", cloud: null}), "conflict");
});
