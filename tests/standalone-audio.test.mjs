import test from "node:test";
import assert from "node:assert/strict";
import { GameAudio, SoundBank } from "../ro-survivors-frontend-2026-12-02/standalone-audio.js";

function mockGlobals(t, globals) {
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
}

test("sound requests share one decode and back off on transient errors without caching failures", async () => {
  let now = 0, hits = 0, decodes = 0;
  const bank = new SoundBank(async () => ++hits === 1 ? new Response("", { status: 503 }) : new Response("audio"), () => now);
  const context = { decodeAudioData() { decodes++; return { length: 55 }; } };
  const pending = bank.load("shared.wav", context);
  assert.equal(bank.load("shared.wav", context), pending);
  assert.equal(await pending, null);
  assert.equal(await bank.load("shared.wav", context), null);
  assert.equal(hits, 1);
  now = 5001;
  const buffer = await bank.load("shared.wav", context);
  assert.equal(await bank.load("shared.wav", context), buffer);
  assert.equal(hits, 2);
  assert.equal(decodes, 1);
  assert.equal(bank.pending.size, 0);
});

test("unlock downloads nothing, first hit plays once, mute and voice limits apply to pending audio", async t => {
  const connects = { connect(node) { return node; } };
  const sources = [], calls = [];
  class FakeContext {
    destination = {};
    createDynamicsCompressor() { return { ...connects, threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} }; }
    createGain() { return { ...connects, gain: { setTargetAtTime() {} } }; }
    createBufferSource() { return { ...connects, start() { sources.push(this); } }; }
    decodeAudioData() { return { length: 250000, numberOfChannels: 1 }; }
  }
  mockGlobals(t, { AudioContext: FakeContext, window: new EventTarget(), document: new EventTarget() });
  const settings = { muted: true, master: 1, sfx: 1, ui: 1, ambient: 1 };
  const assets = { sounds: new Map([["a", "hit.wav"], ["b", "hit.wav"], ["c", "other.wav"]]) };
  const audio = new GameAudio(assets, settings, callback => callback(), data => Object.assign(settings, data));
  audio.bank = new SoundBank(async url => { calls.push(url); return new Response("audio"); });
  audio.unlock();
  audio.play("a");
  assert.deepEqual(calls, []);
  audio.toggleMute();
  audio.play("a", 1, 1);
  audio.play("a", 1, 1);
  await audio.bank.pending.get("hit.wav");
  assert.deepEqual(calls, ["hit.wav"]);
  assert.equal(sources.length, 1);
  audio.play("a", 1, 1);
  assert.equal(sources.length, 1);
  sources[0].onended();
  audio.play("b");
  assert.equal(sources.length, 2);
  assert.deepEqual(audio.memory(), { mb: 1, playing: 1 });
  audio.play("c");
  audio.toggleMute();
  await audio.bank.pending.get("other.wav");
  assert.equal(sources.length, 2);
  assert.deepEqual(calls, ["hit.wav", "other.wav"]);
});

test("Web Audio recovers on foreground or the next tap without restarting music or overriding mute", async t => {
  const doc = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true });
  const win = new EventTarget();
  mockGlobals(t, { document: doc, window: win });
  const settings = { master: 1, music: 1, muted: false, muteHidden: true };
  const audio = new GameAudio({}, settings, () => {}, () => {});
  const tap = () => doc.dispatchEvent(new Event("touchend"));
  tap();
  assert.equal(audio.ctx, null, "don't create a context before unlock");
  let attempts = 0;
  audio.ctx = {
    state: "interrupted",
    async resume() {
      if (++attempts === 1) throw new Error("needs a gesture");
      this.state = "running";
    },
  };
  audio.bgmEl = { play: () => assert.fail("music is already playing") };
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  tap();
  assert.equal(attempts, 0);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  await Promise.resolve();
  assert.equal(attempts, 1);
  tap();
  assert.equal(audio.ctx.state, "running");
  doc.dispatchEvent(new Event("click"));
  assert.equal(attempts, 2, "the click after a successful tap does not resume twice");
  audio.ctx.state = "suspended";
  settings.muted = true;
  tap();
  win.dispatchEvent(new Event("focus"));
  assert.equal(attempts, 2);
  settings.muted = false;
  win.dispatchEvent(new Event("pageshow"));
  assert.equal(audio.ctx.state, "running");
  assert.equal(attempts, 3);
});

test("an iPhone with a frozen running audio clock retries only on a fresh gesture", async t => {
  const doc = new EventTarget(), events = [];
  let ms = 0;
  mockGlobals(t, { document: doc, window: new EventTarget(), navigator: {userAgent: "iPhone"},
    performance: { now: () => ms } });
  const audio = new GameAudio({}, { master: 1, music: 1 }, () => {}, () => {});
  audio.ctx = {
    state: "running", currentTime: 1,
    async suspend() { events.push("suspend"); this.state = "suspended"; },
    async resume() { events.push("resume"); this.state = "running"; },
  };
  const tap = () => doc.dispatchEvent(new Event("touchend"));
  tap();
  ms = 1500;
  audio.ctx.currentTime = 2;
  tap();
  ms += 30;
  doc.dispatchEvent(new Event("click"));
  assert.deepEqual(events, [], "a normal audio clock and a synthetic click must not interrupt sound");
  ms += 1500;
  tap();
  await Promise.resolve();
  assert.deepEqual(events, ["suspend", "resume"]);
});

test("iOS uses the device sample rate and shares music playback without taking over another session", t => {
  const session = { type: "auto" }, changes = [];
  const node = { connect(next) { return next; } };
  class Context {
    constructor(options) { changes.push(options.sampleRate); }
    state = "running";
    currentTime = 1;
    createGain() { return { ...node, gain: { setTargetAtTime() {} } }; }
    createDynamicsCompressor() { return { ...node, threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} }; }
  }
  mockGlobals(t, { document: new EventTarget(), window: new EventTarget(), AudioContext: Context,
    navigator: {userAgent: "iPhone", audioSession: session} });
  const settings = { master: 1, music: 1, muted: false, ui: 1, sfx: 1, ambient: 1 };
  const audio = new GameAudio({}, settings, () => {}, () => {});
  audio.bgmEl = { dataset: { id: "field" } };
  audio.unlock();
  assert.deepEqual(changes, [undefined]);
  assert.equal(session.type, "playback");
  settings.muted = true;
  audio.applyVolumes();
  assert.equal(session.type, "auto");
  session.type = "play-and-record";
  settings.muted = false;
  audio.applyVolumes();
  assert.equal(session.type, "play-and-record");
});

test("music waits for unlock and volume, and switching songs cancels the old transfer", t => {
  const events = [];
  class Track {
    dataset = {};
    play() { events.push("play " + this.src); this.paused = false; return Promise.resolve(); }
    pause() { events.push("pause " + this.src); this.paused = true; }
    removeAttribute(name) { assert.equal(name, "src"); delete this.src; }
    load() { assert.equal(this.src, undefined); events.push("cancel"); }
  }
  mockGlobals(t, { Audio: Track, window: new EventTarget(), document: new EventTarget() });
  const settings = { music: 1, master: 1, muted: false };
  const audio = new GameAudio({bgm:new Map([["title","title.mp3"],["town","town.mp3"]])},settings,()=>{},()=>{});
  audio.music("title");
  assert.deepEqual(events, []);
  audio.ctx = {};
  settings.muted = true;
  audio.applyVolumes();
  assert.deepEqual(events, []);
  settings.muted = false;
  audio.applyVolumes();
  const player = audio.bgmEl;
  audio.music("title");
  audio.music("town");
  assert.equal(audio.bgmEl, player, "keep the player that was unlocked by a gesture");
  assert.equal(audio.bgmEl.preload, "none");
  assert.deepEqual(events, ["play title.mp3","pause title.mp3","cancel","play town.mp3"]);
});

test("a blocked map track retries on a tap, skipping stale tracks, mute and active playback", async t => {
  const doc = new EventTarget(), attempts = [];
  let rejectField, now = 0;
  class Track {
    dataset = {};
    paused = true;
    play() {
      attempts.push(this.src);
      if (this.src === "field.mp3") return new Promise((_, reject) => { rejectField = reject; });
      if (this.src === "boss.mp3" && attempts.length === 3) {
        return Promise.reject(new DOMException("tap required", "NotAllowedError"));
      }
      if (this.src === "sewer.mp3" && attempts.length === 5) {
        return Promise.reject(new DOMException("network unavailable", "NetworkError"));
      }
      this.paused = false;
      return Promise.resolve();
    }
    pause() { this.paused = true; }
    removeAttribute() { delete this.src; }
    load() {}
  }
  mockGlobals(t, { Audio: Track, window: new EventTarget(), document: doc, performance: { now: () => now } });
  const settings = { master: 1, music: 1, muted: false };
  const bgm = new Map(["title", "field", "boss", "sewer"].map(id => [id, id + ".mp3"]));
  const audio = new GameAudio({ bgm }, settings, () => {}, () => {});
  audio.ctx = { state: "running" };
  audio.music("title");
  audio.music("field");
  audio.music("boss");
  rejectField(new DOMException("track changed", "AbortError"));
  await Promise.resolve();
  const tap = () => doc.dispatchEvent(new Event("touchend"));
  settings.muted = true;
  tap();
  settings.muted = false;
  settings.music = 0;
  tap();
  assert.equal(attempts.length, 3);
  settings.music = 1;
  tap();
  tap();
  assert.deepEqual(attempts, ["title.mp3", "field.mp3", "boss.mp3", "boss.mp3"]);
  assert.equal(audio.bgmEl.paused, false);
  audio.music("sewer");
  await Promise.resolve();
  tap();
  assert.equal(attempts.length, 5, "ordinary taps do not hammer an unavailable track");
  now = 5001;
  tap();
  assert.deepEqual(attempts.slice(4), ["sewer.mp3", "sewer.mp3"]);
  assert.equal(audio.bgmEl.paused, false);
});
