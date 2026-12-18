import test from "node:test";
import assert from "node:assert/strict";
import { createStandalonePresets, standalonePresetHelp } from "../ro-survivors-frontend-2026-12-02/standalone-presets.js";

const key = "ro-survivors.presets.v1";
const data = { v: 1, j: "swordsman", s: [10, 1, 1, 1, 1, 1], t: {}, e: {}, d: 0, p: "" };

function fixture(raw) {
  const items = new Map(raw === undefined ? [] : [[key, raw]]);
  const storage = {
    getItem: k => items.get(k) ?? null,
    setItem: (k, value) => items.set(k, value),
    removeItem: k => items.delete(k)
  };
  let prefix = "";
  const open = () => createStandalonePresets(storage, name => prefix + name);
  return { items, open, store: open(), setPrefix(value) { prefix = value; } };
}

test("three existing v1 presets survive adding slots four and five, including names and timestamps", () => {
  const old = [0, 1, 2].map(slot => ({ slot, at: 123 + slot, name: "Build " + slot, data }));
  const { store, open } = fixture(JSON.stringify({ alice: old }));
  assert.deepEqual(store.list("alice"), old);
  store.save("alice", 4, { ...data, d: 4 });
  store.save("alice", 3, { ...data, d: 3 });
  const entries = open().list("alice");
  assert.deepEqual(entries.slice(0, 3), old);
  assert.deepEqual(entries.map(entry => entry.slot), [0, 1, 2, 3, 4]);
  assert.deepEqual(entries.slice(3).map(entry => entry.data.d), [3, 4]);
  for (const text of standalonePresetHelp((...translations) => translations)) assert.match(text, /5/);
});

test("renaming, overwriting and clearing the fifth slot preserve the other character and namespace", () => {
  const { store, setPrefix } = fixture();
  store.save("alice", 4, data);
  store.save("bob", 4, data);
  assert.equal(store.rename("alice", 4, "  Boss build  "), "Boss build");
  store.save("alice", 4, { ...data, d: 2 });
  assert.equal(store.list("alice")[0].name, "Boss build");
  assert.equal(store.list("alice")[0].data.d, 2);
  assert.equal(store.rename("alice", 4, " "), null);
  assert.equal(Object.hasOwn(store.list("alice")[0], "name"), false);
  store.save("alice", 4, null);
  assert.deepEqual(store.list("alice"), []);
  setPrefix("other.");
  assert.deepEqual(store.list("bob"), []);
  store.save("bob", 0, data);
  store.reset();
  setPrefix("");
  assert.deepEqual(store.list("bob").map(entry => entry.slot), [4]);
});

test("invalid slots and missing rename targets leave existing presets intact", () => {
  const { store, items } = fixture();
  store.save("hero", 0, data);
  const before = items.get(key);
  for (const slot of [-1, 0.5, 5, "1", null]) {
    assert.throws(() => store.save("hero", slot, data), RangeError);
    assert.throws(() => store.rename("hero", slot, "Name"), RangeError);
  }
  assert.throws(() => store.rename("hero", 4, "Name"), /Missing/);
  assert.equal(items.get(key), before);
});

test("an unreadable store is never overwritten by a save or character deletion", () => {
  for (const raw of ["{broken", "null", "[]", "42"]) {
    const { store, items } = fixture(raw);
    assert.throws(() => store.list("alice"));
    assert.throws(() => store.save("alice", 0, data));
    assert.throws(() => store.forget("bob"));
    assert.equal(items.get(key), raw);
  }
});
