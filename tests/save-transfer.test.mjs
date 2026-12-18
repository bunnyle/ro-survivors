import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync, gunzipSync } from "node:zlib";
import { compressSave, decodeSaveCode, encodeSaveCodes, maxFileBytes } from "../ro-survivors-frontend-2026-12-02/save-code.js";
import { prependSnapshot } from "../ro-survivors-frontend-2026-12-02/save-history.js";

test("history rotates only distinct saves, most recent first", () => {
  let history = [];
  for (const content of ["A", "B", "C", "D", "C"]) {
    history = prependSnapshot(history, {content, reason: "manual"});
  }
  assert.deepEqual(history.map(row => row.content), ["C", "D", "B"]);
  const [first, second] = prependSnapshot(history, {content:"C", reason:"restore"});
  assert.equal(first.reason, "restore");
  assert.equal(second.content, "D");
});

test("one-piece codes are interoperable with ROS1 and ROS1Z, including padding", async () => {
  for (let i = 0; i < 24; i++) {
    const text = JSON.stringify({name:"文字🍀", id:"abcdefghijklmnopqrstuvwxyz".slice(0, i)});
    const bytes = await compressSave(text);
    const [plain] = encodeSaveCodes(bytes);
    assert.equal(gunzipSync(Buffer.from(plain.slice(5), "base64url")).toString(), text);
    const bitString = Array.from(bytes, b => b.toString(2).padStart(8,"0")).join("");
    const dense = "ROS1Z-" + String.fromCharCode(0x4e00, 0x4e00 + bytes.length)
      + bitString.match(/.{1,14}/g).map(bits => String.fromCharCode(0x4e00 + parseInt(bits.padEnd(14, "0"), 2))).join("");
    assert.deepEqual(encodeSaveCodes(bytes, true), [dense]);
    assert.equal(await decodeSaveCode(plain), text);
    assert.equal(await decodeSaveCode(dense), text);
  }
});

test("segmented codes fit the advertised limit and support reordered and legacy sets", async () => {
  const text = JSON.stringify(Array.from({length:4000}, (_, i) => ({id:i, name:Math.imul(i, 93794685)})));
  const bytes = await compressSave(text);
  for (const dense of [true, false]) {
    for (const limit of [2000,4500,10000]) {
      const parts = encodeSaveCodes(bytes, dense, limit);
      assert.ok(parts.length > 1 && parts.every(code => code.length <= limit));
      assert.equal(await decodeSaveCode(parts.toReversed().join("\n\n")), text);
      assert.equal(await decodeSaveCode(parts.map(part => part.replace(/@[a-f0-9]{8}-/, "-")).join("\n")), text);
      await assert.rejects(decodeSaveCode(parts.slice(1).join(" ")), error => error.missing[0] === 1);
      await assert.rejects(decodeSaveCode([...parts, parts[0]].join(" ")));
      await assert.rejects(decodeSaveCode(parts.join(" ").replace(/@(.)/, (_,c) => c === "1" ? "@2" : "@1")));
    }
  }
});

test("reject malformed headers, mixed save codes, extra data and invalid gzip", async () => {
  const bytes = await compressSave("hello");
  const [dense] = encodeSaveCodes(bytes,true);
  const [plain] = encodeSaveCodes(bytes);
  for (const bad of ["", "ROS1~1/9999999-a", "ROS1~0/1-A", "ROS1~4/3-A", "ROS1~1/12001-a",
    plain + "\n" + plain, plain + "\n" + dense, plain + "!", dense + "字", dense.slice(0,-1), "ROS1-bm9wZQ"]) {
    await assert.rejects(decodeSaveCode(bad));
  }
});

test("the decompressed byte limit applies before JSON parsing", async () => {
  const big = Buffer.alloc(maxFileBytes + 1, 32);
  await assert.rejects(decodeSaveCode("ROS1-" + gzipSync(big).toString("base64url")));
  await assert.rejects(compressSave(big));
});
