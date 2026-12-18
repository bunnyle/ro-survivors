import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { createTownNetwork } from "../ro-survivors-frontend-2026-12-02/standalone-town-network.js";
import { TOWN_MAP, TOWN_VERSION } from "../ro-survivors-frontend-2026-12-02/standalone-town-protocol.js";

// Supabase rejoins an errored channel, but removes a CLOSED channel from the
// client. A Presence push can still settle after either event.
async function connect(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const id = crypto.randomUUID(), room = "test-town", inbox = `${room}:inbox:${id}`;
  const channels = new Map(), created = [], tracks = [], replies = [], sent = [];
  const statuses = [], counts = [], received = [];
  const client = {
    channel(name) {
      if (channels.has(name)) return channels.get(name);
      const handlers = new Map();
      const channel = {
        on(type, { event }, callback) { handlers.set(event, callback); return this; },
        emit(event, payload) { handlers.get(event)({ payload }); },
        subscribe(callback) { this.notify = callback; },
        close() { channels.delete(name); this.notify("CLOSED"); },
        presenceState() { return this.presence ?? {}; },
        async track(state) { tracks.push(state); return replies.shift() ?? "ok"; },
        async send({ payload }) { sent.push({ channel, kind: payload.kind }); return "ok"; },
      };
      channels.set(name, channel);
      created.push(name);
      return channel;
    },
    async removeAllChannels() { for (const channel of channels.values()) channel.close(); },
    realtime: { disconnect() {} },
  };
  const network = await createTownNetwork({
    config: { room }, id, whisperIdentity: { publicKey: "test" }, clientFactory: () => client,
    metadata: () => ({ id, motion: { seq: tracks.length } }),
    area: { contains: () => true }, jobs: new Set(["swordsman"]),
    onPeer() {}, onMotion() {}, onLeave() {}, onChat: message => received.push(message.text),
    onStatus: value => statuses.push(value), onCount: n => counts.push(n),
  });
  t.after(() => network.close());
  const tick = async ms => { t.mock.timers.tick(ms); await flush(); };
  channels.get(inbox).notify("SUBSCRIBED");
  channels.get(room).notify("SUBSCRIBED");
  await flush();
  assert.equal(network.online, true);
  assert.equal(counts.at(-1), 1);
  return { network, room, inbox, channels, created, tracks, replies, sent, received, statuses, counts, tick };
}

for (const kind of ["room", "inbox"]) {
  test(`town replaces a CLOSED ${kind} and resumes chat without a browser online event`, async t => {
    const state = await connect(t);
    const { network, channels, created, counts, statuses, sent, tick } = state;
    const name = state[kind], old = channels.get(name);
    old.close();
    assert.equal(network.online, false);
    assert.equal(counts.at(-1), 0);
    assert.equal(statuses.at(-1), "reconnecting");
    await tick(1000);
    assert.deepEqual(created.slice(2), [name], "keep the healthy subscription");
    const next = channels.get(name);
    assert.notEqual(next, old);
    assert.equal(network.online, false);
    next.notify("SUBSCRIBED");
    await flush();
    old.notify("CLOSED");
    assert.equal(network.online, true);
    assert.equal(counts.at(-1), 1);
    const room = channels.get(state.room);
    const peer = {
      v: TOWN_VERSION, map: TOWN_MAP, id: crypto.randomUUID(), name: "Bob",
      look: { job: "swordsman", gender: "m" }, motion: { type: "stop", x: 10, y: 20, f: 0, at: 1, seq: 0 },
    };
    room.presence = { [peer.id]: [peer] };
    room.emit("sync");
    assert.equal(counts.at(-1), 2);
    channels.get(state.inbox).emit("state", { ...peer, motion: { ...peer.motion, seq: 1, x: 30 } });
    assert.equal(network.peer(peer.id).motion.x, 30);
    room.emit("town", { ...peer, kind: "chat", payload: { text: "hi", messageId: crypto.randomUUID() } });
    assert.deepEqual(state.received, ["hi"]);
    assert.equal((await network.sendChat("hello")).ok, true);
    assert.equal(sent.at(-1).channel, room);
  });
}

test("town retries a timed-out Presence registration even when both channels stay joined", async t => {
  const { network, room, channels, replies, tracks, statuses, counts, sent, tick } = await connect(t);
  const channel = channels.get(room);
  channel.notify("CHANNEL_ERROR");
  replies.push("timed out", "timed out");
  channel.notify("SUBSCRIBED");
  await flush();
  assert.equal(network.online, false);
  assert.equal(statuses.filter(s => s === "online").length, 1, "wait for Presence before enabling chat");
  await tick(1000);
  assert.equal(tracks.length, 3);
  await tick(1999);
  assert.equal(tracks.length, 3, "back off after repeated failures");
  await tick(1);
  assert.equal(network.online, true);
  assert.equal(counts.at(-1), 1);
  assert.equal(tracks.at(-1).motion.seq, 3, "retry with fresh metadata");
  assert.deepEqual(sent.map(m => m.kind), ["hello", "hello"]);
  await tick(15000);
  assert.equal(tracks.length, 5, "exactly one periodic Presence update");
});

test("a late Presence timeout cannot disconnect a newer successful town join", async t => {
  const { network, room, channels, replies, tracks, counts, statuses, tick } = await connect(t);
  const channel = channels.get(room);
  const old = Promise.withResolvers();
  replies.push(old.promise);
  channel.notify("CHANNEL_ERROR");
  channel.notify("SUBSCRIBED");
  await flush();
  channel.notify("CHANNEL_ERROR");
  channel.notify("SUBSCRIBED");
  await flush();
  assert.equal(tracks.length, 3);
  assert.equal(network.online, true);
  const before = statuses.length;
  old.resolve("timed out");
  await flush();
  assert.equal(network.online, true);
  assert.equal(statuses.length, before);
  assert.equal(counts.at(-1), 1);
  await tick(15000);
  assert.equal(tracks.length, 4, "keep the new session's periodic updates");
});

test("leaving town cancels a scheduled reconnect and ignores late channel callbacks", async t => {
  const { network, room, channels, created, tracks, statuses, tick } = await connect(t);
  const channel = channels.get(room);
  channel.close();
  const before = statuses.length;
  await network.close();
  channel.notify("SUBSCRIBED");
  await tick(60000);
  assert.equal(created.length, 2);
  assert.equal(tracks.length, 1);
  assert.equal(statuses.length, before);
  assert.equal(network.online, false);
});
