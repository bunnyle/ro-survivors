import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createMapReader, requireSheets } from "../ro-survivors-frontend-2026-12-02/standalone-map-assets.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const { maps } = JSON.parse(await readFile(new URL("manifest.json", root)));

test("all shipped maps satisfy grid and mesh bounds including empty walls and shared scenery", async () => {
  const readMap = createMapReader(async file => new Response(await readFile(new URL(file, root))));
  for (const [id, file] of Object.entries(maps)) {
    const { map, urls } = await readMap(id, file, url => url);
    assert.equal(map.name, id);
    assert.equal(map.cells.length, map.width * map.height * 8, id);
    assert.equal(map.heights.length, map.width * map.height * 4, id);
    if (map.walk) assert.equal(map.walk.mask.length, map.walk.w * map.walk.h, id);
    if (map.altitude) assert.equal(map.altitude.heights.length, map.altitude.w * map.altitude.h * 4, id);
    assert.ok(urls.includes(map.atlas) && urls.includes(map.shadow) && urls.includes(map.light));
    if (map.models) assert.ok(map.models.textures.every(texture => urls.includes(texture)));
    if (id === "endless") {
      assert.equal(map.walk.mask.byteLength, 25600);
      assert.ok(map.themes.length > 0 && map.themes.every(theme => theme.cells.length === map.cells.length));
    }
  }
});

test("only maps flagged as missing every ambient clip skip the optional metadata", async () => {
  const requests = [];
  const files = {
    "map.json": {width:1, height:1, cells:"cells", heights:"heights", walls:"walls", ambient:"ambient.json"},
    "ambient.json": {files:["sounds/a1.wav"], emitters:[{s:0}]},
  };
  const readMap = createMapReader(async file => {
    requests.push(file);
    return files[file] ? Response.json(files[file]) : new Response(new Uint8Array({cells:32,heights:16,walls:0}[file]));
  });
  const skipped = await readMap("test", "map.json", url => url, false);
  assert.equal(skipped.map.ambient, null);
  assert.deepEqual(skipped.sounds, []);
  assert.ok(!requests.includes("ambient.json"));
  const normal = await readMap("test", "map.json", url => url);
  assert.deepEqual(normal.sounds, [["amb_test_0", "sounds/a1.wav"]]);
  assert.deepEqual(normal.map.ambient.emitters, [{s:0}]);
});

test("reject HTTP failures and truncated binary data, then bypass stale cache on retry", async () => {
  const map = {
    width: 1, height: 1, cells: "cells", heights: "heights", walls: "walls", models: "models.json",
    collision: { file: "walk", w: 2, h: 2 }, altitude: { file: "altitude", w: 2, h: 2 },
    themes: [{ id: "test", cells: "theme" }],
  };
  const models = { models: [{meshes:[{offset: 0, count: 3}]}], textures: [] };
  const sizes = {cells: 32, heights: 16, walls: 80, walk: 4, altitude: 64, theme: 32, "models.bin": 60};
  for (const key of ["map.json", "models.json", ...Object.keys(sizes)]) {
    const modes = [];
    const readMap = createMapReader(async (file, { cache }) => {
      if (file === key) {
        modes.push(cache);
        if (modes.length === 1) return new Response("{}", { status: 503 });
        if (modes.length === 2 && key in sizes) return new Response(new Uint8Array(sizes[key] - 4));
      }
      if (file === "map.json") return Response.json(map);
      if (file === "models.json") return Response.json(models);
      return new Response(new Uint8Array(sizes[file]));
    });
    const run = () => readMap("test", "map.json", url => url);
    await assert.rejects(run(), /HTTP 503/, key);
    if (key in sizes) await assert.rejects(run(), /Invalid map data length/, key);
    await run();
    await run();
    assert.deepEqual(modes, ["default", "reload", ...(key in sizes ? ["reload"] : []), "default"]);
  }
});

test("required sheets reject unresolved placeholders, while a retry uses the newly loaded sheet", async () => {
  const sheets = new Map([["lunatic", {loaded:false}]]);
  let attempts = 0;
  const scene = {
    sheetInfo: id => sheets.get(id),
    async loadSheets(ids) {
      assert.equal(ids.length, 1);
      if (++attempts === 2) sheets.get("lunatic").loaded = true;
    },
  };
  await assert.rejects(requireSheets(scene, ["lunatic", "lunatic"]), /lunatic/);
  await requireSheets(scene, ["lunatic"]);
  await assert.rejects(requireSheets(scene, ["missing"]), /missing/);
});

test("retry refreshes only the rejected atlas before decoding the same URL", async () => {
  const sheets = { lunatic: { url: "lunatic.png", loaded: false }, poring: { url: "poring.png", loaded: true } };
  const calls = [];
  let repaired = false;
  const scene = {
    sheetInfo: id => sheets[id],
    async loadSheets() { sheets.lunatic.loaded = repaired; },
  };
  const attempt = () => requireSheets(scene, ["lunatic", "poring", "lunatic"], async (url, options) => {
    calls.push([url, options.cache]);
    return { ok: true, async arrayBuffer() { repaired = true; } };
  });
  await assert.rejects(attempt(), /lunatic/);
  assert.deepEqual(calls, []);
  await attempt();
  await attempt();
  assert.deepEqual(calls, [["lunatic.png", "reload"]]);
});
