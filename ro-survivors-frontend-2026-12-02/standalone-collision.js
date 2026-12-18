import { fetchAsset } from "./standalone-asset-timeout.js";

// The original JS methods on the game are the reference implementation.
// Compilation is shared; each active world gets its own index and body buffer.
const wasmUrl = new URL("./build/collision.wasm", import.meta.url);
const BOSS = 1, T3 = 2, DEAD = 4;
const STRIDE = 4; // x, y, radius, flags (low u32) + padding

export function createCollisionLoader(fetcher = (...args) => fetch(...args)) {
  let compiled = null, pending;
  async function load() {
    if (typeof WebAssembly === "undefined") return null;
    try {
      // May queue behind assets on a cold connection. Combat already runs
      // on JS, so allow the module to arrive during a long first load.
      const response = await fetchAsset(fetcher, wasmUrl, { priority: "high" });
      if (!response.ok) return null;
      // Works on static hosts which serve .wasm as application/octet-stream.
      compiled = await WebAssembly.compile(await response.arrayBuffer());
      return compiled;
    } catch { return null; }
  }
  return {
    preload: () => pending ??= load(),
    get module() { return compiled; },
  };
}

const forceJS = new URLSearchParams(globalThis.location?.search).get("collision") === "js";
export const collisionLoader = forceJS ? { preload() {}, module: null } : createCollisionLoader();

function flags(enemy) {
  return (enemy.def.boss ? BOSS : 0) | (enemy.def.t3 ? T3 : 0) | (enemy.dead ? DEAD : 0);
}

// Grid membership is a snapshot, positions are not. Keep x and y enumerable
// for snapshots, with private, non-enumerable bookkeeping. Do not wrap custom
// getters or read-only coordinates: those worlds can use the JS solver.
const position = Symbol("collision position");
const coordinates = {
  x: {
    enumerable: true, configurable: true,
    get() { return this[position].x; },
    set(x) {
      const point = this[position];
      point.x = x;
      if (point.buffer) point.buffer[point.base] = x;
    },
  },
  y: {
    enumerable: true, configurable: true,
    get() { return this[position].y; },
    set(y) {
      const point = this[position];
      point.y = y;
      if (point.buffer) point.buffer[point.base + 1] = y;
    },
  },
};

function track(enemy) {
  for (const key of ["x", "y"]) {
    const field = Object.getOwnPropertyDescriptor(enemy, key);
    if (!field?.configurable || !field.writable) throw Error("Unsupported collision body");
  }
  return initializeCollisionPoint(enemy, enemy.x, enemy.y);
}

// The engine can install these fields at construction when WASM is ready.
// Enemies spawned during the download are upgraded by the first Rust build.
function initializeCollisionPoint(enemy, x = 0, y = 0) {
  const point = { x, y, buffer: null, base: 0 };
  Object.defineProperty(enemy, position, { value: point, configurable: true });
  Object.defineProperties(enemy, coordinates);
  return point;
}

function restorePositions(enemies) {
  for (const enemy of enemies) {
    const point = enemy[position];
    if (!point) continue;
    Object.defineProperties(enemy, {
      x: { value: point.x, enumerable: true, writable: true, configurable: true },
      y: { value: point.y, enumerable: true, writable: true, configurable: true },
    });
    delete enemy[position];
  }
}

export class WasmGrid {
  constructor(module) {
    const api = new WebAssembly.Instance(module).exports;
    if (api.collision_abi() !== 1 || !api.separate || !api.build) throw Error("Unsupported collision ABI");
    this.api = api;
    this.capacity = api.capacity();
    const ptr = api.bodies(), length = (this.capacity + 1) * STRIDE;
    if (!ptr || this.capacity <= 0 || this.capacity > 4096) throw Error("Invalid collision buffer");
    this.values = new Float64Array(api.memory.buffer, ptr, length);
    this.words = new Uint32Array(api.memory.buffer, ptr, length * 2);
    this.input = new Float64Array(0);
    this.prefix = this.input;
    this.large = [];
    this.bound = [];
  }

  release() {
    for (let i = 0; i < this.bound.length; i++) this.bound[i].buffer = null;
    this.bound.length = 0;
  }

  build(enemies) {
    this.release();
    const count = enemies.length;
    if (count > this.capacity) return false;
    if (this.input.length < count * STRIDE) {
      this.input = new Float64Array(Math.min(this.capacity, count * 2) * STRIDE);
      this.inputWords = new Uint32Array(this.input.buffer);
    }
    const { input, inputWords, large } = this;
    large.length = 0;
    for (let i = 0; i < count; i++) {
      const p = enemies[i], base = i * STRIDE;
      const point = p[position] ?? p;
      input[base] = point.x;
      input[base + 1] = point.y;
      input[base + 2] = p.def.radius;
      inputWords[base * 2 + 6] = flags(p);
      if (p.def.radius > 29 && !p.dead) large.push(i);
    }
    this.count = count;
    if (this.prefix.length !== count * STRIDE) this.prefix = input.subarray(0, count * STRIDE);
    this.values.set(this.prefix);
    // Don't install and remove getters every tick on an oversized grid.
    if (!this.api.build(count)) return false;
    for (let i = 0; i < count; i++) {
      const p = enemies[i], point = p[position] ?? track(p);
      point.buffer = this.values;
      point.base = i * STRIDE;
      this.bound[i] = point;
    }
    return true;
  }

  // Only used after a trap. Rebuilding from live positions would move bodies
  // between cells midway through the tick and include newly spawned summons.
  originalBodies(enemies) {
    return Array.from({ length: this.count }, (_, i) => {
      const base = i * STRIDE, radius = this.input[base + 2];
      if (radius > 29) return enemies[i]; // JS retains these by reference
      return { x: this.input[base], y: this.input[base + 1], def: { radius },
        dead: !!(this.inputWords[base * 2 + 6] & DEAD) };
    });
  }

  separate(enemies, index, enemy) {
    const { values, words, count, large } = this;
    // Large bodies are tested outside the grid, with a live death check.
    for (let j = 0; j < large.length; j++) {
      const i = large[j], p = enemies[i], base = i * STRIDE;
      words[base * 2 + 6] = flags(p);
    }
    const slot = Math.min(index, count), base = slot * STRIDE;
    const point = this.bound[slot];
    // Summons added after build use the extra slot and aren't bound yet.
    if (!point) {
      values[base] = enemy.x;
      values[base + 1] = enemy.y;
    }
    values[base + 2] = enemy.def.radius;
    words[base * 2 + 6] = flags(enemy);
    if (!this.api.separate(slot)) throw Error("Invalid collision query");
    const output = point ?? enemy;
    output.x = values[base];
    output.y = values[base + 1];
  }
}

// Decide at tick boundaries only. Slow/blocked downloads and worlds that
// exceed the fixed memory budget can continue through the normal JS path.
export class EnemyCollisions {
  constructor(loader = collisionLoader) {
    this.loader = loader;
    this.grid = null;
    this.active = false;
    this.failed = false;
  }

  get positionInitializer() {
    return !this.failed && this.loader.module && (!this.grid || this.active)
      ? initializeCollisionPoint : null;
  }

  build(game) {
    const module = !this.failed && this.loader.module;
    if (module) {
      try {
        this.grid ??= new WasmGrid(module);
        if (this.grid.build(game.enemies)) {
          this.active = true;
          return;
        }
      } catch { this.failed = true; }
    }
    if (this.active || module) {
      this.grid?.release();
      restorePositions(game.enemies);
      this.active = false;
    }
    game.buildSeparation();
  }

  separate(game, index, enemy) {
    if (this.active) {
      try {
        this.grid.separate(game.enemies, index, enemy);
        return;
      } catch {
        this.failed = true;
        this.active = false;
        this.grid.release();
        restorePositions(game.enemies);
        game.buildSeparation(this.grid.originalBodies(game.enemies));
      }
    }
    game.separate(enemy);
  }
}
