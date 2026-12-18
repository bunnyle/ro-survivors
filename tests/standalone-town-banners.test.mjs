import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { castleBanner, watchCastleOwner } from "../ro-survivors-frontend-2026-12-02/standalone-town-banners.js";
import { guildEmblemArt } from "../ro-survivors-frontend-2026-12-02/standalone-guilds.js";

const owner = { id: "prior", name: "王城", emblem: 0 };
const rival = { id: "new", name: "城南", emblem: 19 };
const status = { now: 3599000, end: 3600000, owner, holder: rival.id, rows: [rival, owner] };
const url = "https://battles.example/v2";
const reply = data => ({ ok: true, json: async () => data });

test("flags use the settled owner, never the current holder, rankings or a fallback guild", () => {
  assert.deepEqual(castleBanner(status), { name: owner.name, emblem: 0 });
  assert.deepEqual(castleBanner({ ...status, owner: null }), { name: null, emblem: null });
  for (const emblem of [-1, 20, 1.1, "4", null]) {
    assert.equal(castleBanner({ ...status, owner: { ...owner, emblem } }), null);
  }
  assert.equal(castleBanner({ ...status, now: status.end }), null);
  assert.equal(castleBanner({ ...status, owner: undefined }), null);
  const labels = Array.from({ length: 20 }, (_, id) => guildEmblemArt(id).label);
  assert.equal(new Set(labels).size, 20);
  assert.equal(labels[10], "翡翠雙翼");
});

test("the gate refreshes after the server's hour boundary, sleeps in background and stops on exit", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const doc = new EventTarget(), seen = [], calls = [];
  const stop = watchCastleOwner(url, value => seen.push(value), doc, async (endpoint, options) => {
    calls.push([endpoint.href, options.credentials, options.cache]);
    return reply({ ...status, owner: [owner, rival, null][calls.length - 1] });
  });
  await flush();
  assert.deepEqual(calls, [[url + "/guild-war", "omit", "no-store"]]);
  t.mock.timers.tick(999);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(501);
  await flush();
  assert.deepEqual(seen.map(b => b.emblem), [0, 19]);
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(3600000);
  assert.equal(calls.length, 2);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  await flush();
  assert.deepEqual(seen.map(b => b.emblem), [0, 19, null]);
  stop();
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(3600000);
  assert.equal(calls.length, 3);
});

test("an outage clears stale flags, disabled servers stop polling and departed players ignore late replies", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const doc = new EventTarget(), seen = [];
  let calls = 0;
  const stop = watchCastleOwner(url, banner => seen.push(banner), doc, async () => {
    if (++calls === 1) return reply(status);
    if (calls === 2) throw Error("offline");
    return {ok: false, status: 404};
  });
  await flush();
  t.mock.timers.tick(1500);
  await flush();
  assert.deepEqual(seen, [{name: owner.name, emblem: 0}, null]);
  t.mock.timers.tick(60000);
  await flush();
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(3600000);
  assert.equal(calls, 3);
  stop();

  const late = Promise.withResolvers();
  let signal;
  const leave = watchCastleOwner(url, value => seen.push(value), doc, (_, options) => {
    signal = options.signal;
    return late.promise;
  });
  leave();
  assert.ok(signal.aborted);
  late.resolve(reply(status));
  await flush();
  assert.equal(seen.length, 3);
});
