import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createCollisionLoader, EnemyCollisions, WasmGrid } from "../ro-survivors-frontend-2026-12-02/standalone-collision.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/build/", import.meta.url);
const bytes = await readFile(new URL("collision.wasm", root));
const module = await WebAssembly.compile(bytes);
const main = await readFile(new URL("main-B5fPZH1M.js", root), "utf8");

// Use the actual archived JS grid as the oracle, including its counting-sort
// traversal order and special treatment of oversized enemies.
function section(start, end) {
  const i = main.indexOf(start), j = main.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return main.slice(i, j);
}
const Reference = new Function(`
  ${section("const cc=10,Dn=64,EA=", "const W8=")}
  return class { ${section("buildSeparation(e=this.enemies){", "updateEnemies(e,t){")} };
`)();
const body = (x, y, radius = 15, boss = false, t3 = false, dead = false) =>
  ({ x, y, def: { radius, boss, t3 }, dead });
const game = enemies => Object.assign(new Reference(), { enemies });

function assertPlain(enemy) {
  for (const key of ["x", "y"]) {
    assert.deepEqual(Object.getOwnPropertyDescriptor(enemy, key), {
      value: enemy[key], writable: true, configurable: true, enumerable: true,
    });
  }
}

function compare(enemies, steps = 1, edit = () => {}) {
  const js = game(structuredClone(enemies));
  const wasm = game(structuredClone(enemies));
  const controller = new EnemyCollisions({ module });
  for (let step = 0; step < steps; step++) {
    js.buildSeparation();
    controller.build(wasm);
    assert.ok(controller.active);
    edit(js.enemies, -1, step);
    edit(wasm.enemies, -1, step);
    for (let i = 0; i < js.enemies.length; i++) {
      edit(js.enemies, i, step);
      edit(wasm.enemies, i, step);
      const a = js.enemies[i], b = wasm.enemies[i];
      if (a.dead || a.skip) continue;
      js.separate(a);
      controller.separate(wasm, i, b);
      assert.equal(b.x, a.x, `step ${step}, enemy ${i}, x`);
      assert.equal(b.y, a.y, `step ${step}, enemy ${i}, y`);
    }
  }
  assert.ok(!controller.failed);
}

test("shipped standalone module is small and has no external imports", () => {
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  assert.ok(bytes.length < 16384);
  const grid = new WasmGrid(module);
  assert.equal(grid.capacity, 4096);
  assert.ok(grid.api.memory.buffer.byteLength <= 1024 * 1024);
});

test("matches JS for empty, dead, coincident, T3, boss, cell-edge and oversize bodies", () => {
  compare([]);
  compare([body(0, 0, 32), body(0, 0, 70), body(60, 1, 31, true), body(11, 2, 38, false, true)], 10);
  compare([body(1, 2, 1, false, false, true)]);
  compare([body(-14, 0, 29), body(-14, 0), body(0, 0, 29.01, true), body(32, 0, 29),
    body(33, -1, 17, false, true), body(33, 48, 28), body(10, 2, 9, false, false, true)], 30);
  compare([body(0, 0), body(40000, 0), body(40001, 0)]);
});

test("preserves live corrections, skipped updates, recycling, death and new summons within a tick", () => {
  compare([body(0, 0), body(1, 0, 42), body(10, 1), body(-8, 0)], 2, (list, i, step) => {
    if (step) return;
    if (i === -1) {
      list.push(body(4, 1), body(8, 3, 55, true));
      list[1].dead = true;
    }
    if (i === 1) list[0].x = -4;
    if (i === 2) Object.assign(list[2], { skip: true, x: 0 });
    if (i === 3) list[3].y = -3;
  });
});

test("a second movement of an earlier body is visible, without changing cell membership", () => {
  const list = [body(0, 0, 14), body(130, 0, 14), body(36, 0, 14)];
  const c = new EnemyCollisions({ module });
  const g = game(list);
  c.build(g);
  c.separate(g, 0, list[0]);
  c.separate(g, 1, list[1]);
  list[0].x = 30;
  c.separate(g, 2, list[2]);
  assert.equal(list[2].x, 40.1);
  assert.ok(c.active);
  compare([body(0, 0), body(0, 100), body(0, 9), body(0, 13)], 2, (enemies, i) => {
    if (i === 0) enemies[3].y = 22; // another body's turn hasn't begun yet
    if (i === 2) enemies[0].y = 5;
    if (i === 3) enemies[0].y = 1;
  });
});

test("shrinking from 3000 to 60 only copies the active prefix and releases removed bodies", () => {
  const grid = new WasmGrid(module);
  const list = Array.from({length:3000}, (_, i) => body(i, i));
  assert.ok(grid.build(list));
  const removed = list.shift();
  list.length = 60;
  grid.values.fill(-123, 60 * 4);
  assert.ok(grid.build(list));
  assert.ok(grid.values.subarray(60 * 4).every(value => value === -123));
  removed.x = -9;
  assert.equal(grid.values[0], 1);
});

test("ready worlds stay on Rust as the population grows and shrinks, even down to zero", () => {
  const c = new EnemyCollisions({ module });
  const g = game([]);
  g.buildSeparation = g.separate = () => assert.fail("unexpected JS fallback");
  for (const count of [0, 1, 2, 10, 59, 60, 61, 300, 59, 1, 0]) {
    while (g.enemies.length < count) g.enemies.push(body(g.enemies.length * 8, 0));
    g.enemies.length = count;
    c.build(g);
    assert.ok(c.active, "expected Rust with " + count + " enemies");
    for (const [i, enemy] of g.enemies.entries()) c.separate(g, i, enemy);
  }
});

test("position bindings stay out of saves and detach when switching back to JS", () => {
  const g = game([body(0, 0), body(8, 0)]);
  const loader = { module };
  const c = new EnemyCollisions(loader);
  c.build(g);
  c.separate(g, 0, g.enemies[0]);
  const first = g.enemies[0];
  assert.deepEqual(JSON.parse(JSON.stringify(first)), body(-4, 0));
  assert.deepEqual(structuredClone(first), body(-4, 0));
  loader.module = null;
  c.build(g);
  assert.equal(c.active, false);
  g.enemies.forEach(assertPlain);
  first.x = 17;
  assert.equal(c.grid.values[0], -4);
  loader.module = module;
  c.build(g);
  assert.ok(c.active);
  assert.equal(c.grid.values[0], 17);
});

test("seeded dense and sparse populations match bit-for-bit over repeated updates", () => {
  let seed = 0xc0111de;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (const size of [1, 40, 100, 300, 500, 1000, 4096]) {
    for (const side of [280, 2900]) {
      const list = Array.from({length: size}, (_, i) =>
        body((random() - .5) * side, (random() - .5) * side, i % 39 ? 6 + random() * 23 : 45,
          i % 71 === 0, i % 103 === 0, i % 19 === 0));
      compare(list, size > 1000 ? 2 : 12, (enemies, i, tick) => {
        if (i < 0) return;
        enemies[i].x += Math.sin(i + tick) * 1.2;
        enemies[i].y -= Math.cos(i - tick) * 4;
      });
    }
  }
});

test("world-local memory, JS capacity fallback and recovery on the next supported tick", () => {
  const one = new EnemyCollisions({ module }), two = new EnemyCollisions({ module });
  const a = game([body(0, 0)]), b = game([body(1, 0), body(2, 0)]);
  one.build(a);
  assert.equal(one.active, true);
  a.enemies.push(body(1e6, 1e6));
  one.build(a);
  assert.equal(one.active, false);
  a.enemies.forEach(assertPlain);
  a.enemies = Array.from({length: 4097}, () => body(0, 0));
  one.build(a);
  assert.equal(one.active, false);
  a.enemies = [body(0, 0), body(8, 0)];
  one.build(a);
  two.build(b);
  assert.ok(one.active && two.active);
  assert.notEqual(one.grid.api.memory, two.grid.api.memory);
  one.separate(a, 0, a.enemies[0]);
  assert.equal(a.enemies[0].x, -4);
});

test("a failed binding releases earlier enemies and preserves a plugin's custom coordinates", () => {
  const c = new EnemyCollisions({ module });
  const first = body(0, 0), custom = body(8, 0);
  c.positionInitializer(first);
  let x = custom.x;
  const get = () => x;
  Object.defineProperty(custom, "x", { get, set(value) { x = value; } });
  const g = game([first, custom]);
  c.build(g);
  assert.ok(c.failed && !c.active);
  assertPlain(first);
  assert.equal(Object.getOwnPropertyDescriptor(custom, "x").get, get);
  c.separate(g, 0, first);
  c.separate(g, 1, custom);
  assert.equal(first.x, -4);
  assert.equal(x, 11);
  assert.equal(c.grid.values[0], 0);
  assert.equal(c.positionInitializer, null);
});

test("oversized populations restore writable coordinates and can resume Rust with one enemy", () => {
  const c = new EnemyCollisions({ module });
  const first = body(0, 0);
  c.positionInitializer(first);
  first.x = 25;
  const g = game([first, ...Array.from({ length: 4096 }, () => body(0, 0))]);
  c.build(g);
  assert.ok(!c.active && !c.failed);
  assertPlain(first);
  assert.equal(c.positionInitializer, null);
  first.x += 3;
  g.enemies.length = 1;
  c.build(g);
  assert.ok(c.active);
  assert.equal(c.grid.values[0], 28);
});

test("failed download, broken bytes, incompatible ABI and a trapped call keep JS combat available", async () => {
  for (const fetcher of [
    () => { throw Error("offline"); },
    () => new Response("", { status: 404 }),
    () => new Response("not wasm"),
    () => new Response(Uint8Array.of(0,97,115,109,1,0,0,0)),
  ]) {
    const loader = createCollisionLoader(fetcher);
    await loader.preload();
    const c = new EnemyCollisions(loader), g = game([body(0, 0), body(8, 0)]);
    c.build(g);
    assert.equal(c.active, false);
    g.enemies.forEach(assertPlain);
    c.separate(g, 0, g.enemies[0]);
    assert.equal(g.enemies[0].x, -4);
  }
  const c = new EnemyCollisions({ module }), g = game([body(0, 0), body(8, 0)]);
  c.build(g);
  c.grid.separate = () => { throw Error("trap"); };
  c.separate(g, 0, g.enemies[0]);
  assert.equal(g.enemies[0].x, -4);
  assert.ok(c.failed && !c.active);
  g.enemies.forEach(assertPlain);
  c.build(g);
  assert.equal(c.active, false);
  assert.equal(c.positionInitializer, null);
});

test("one shared request, no waiting on the network, switching only at a build boundary", async () => {
  let finish;
  const loader = createCollisionLoader(() => new Promise(resolve => { finish = resolve; }));
  const g = game([body(0, 0), body(8, 0)]), c = new EnemyCollisions(loader);
  const ready = loader.preload();
  assert.equal(ready, loader.preload());
  c.build(g);
  assert.equal(c.positionInitializer, null);
  g.enemies.forEach(assertPlain);
  finish(new Response(bytes));
  await ready;
  assert.equal(c.active, false);
  c.separate(g, 0, g.enemies[0]);
  assert.equal(g.enemies[0].x, -4);
  g.enemies.forEach(assertPlain);
  c.build(g);
  assert.equal(c.active, true);
  assert.equal(c.grid.values[0], -4);
});

test("mid-tick trap restores the original cells without rolling back movement or indexing summons", () => {
  const initial = [body(0, 0), body(120, 0), body(121, 0), body(128, 0, 31, true)];
  function run(c) {
    const g = game(structuredClone(initial));
    c.build(g);
    c.separate(g, 0, g.enemies[0]);
    g.enemies[0].x = 118; // crossed three cells during a warp
    g.enemies.push(body(122, 0));
    if (c.active) c.grid.separate = () => { throw Error("trap"); };
    for (let i = 1; i < g.enemies.length; i++) c.separate(g, i, g.enemies[i]);
    return g.enemies;
  }
  const wasm = new EnemyCollisions({ module });
  assert.deepEqual(run(wasm), run(new EnemyCollisions({ module: null })));
  assert.equal(wasm.failed, true);
});
