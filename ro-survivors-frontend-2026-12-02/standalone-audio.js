const volume = { sfx: .57, ambient: .57, ui: .57, music: .35 };

// Several sound IDs can share a file. Cache the decoded audio by URL and only
// keep a promise while a request is in flight. A transient failure can retry.
export class SoundBank {
  buffers = new Map();
  pending = new Map();
  failedUntil = new Map();

  // Native window.fetch cannot be called with the bank as its receiver.
  constructor(fetcher = (...args) => fetch(...args), now = () => performance.now()) {
    this.fetcher = fetcher;
    this.now = now;
  }

  load(url, context) {
    if (!url || !context || this.failedUntil.get(url) > this.now()) return Promise.resolve(null);
    if (this.buffers.has(url)) return Promise.resolve(this.buffers.get(url));
    if (this.pending.has(url)) return this.pending.get(url);
    const task = this.decode(url, context).finally(() => this.pending.delete(url));
    this.pending.set(url, task);
    return task;
  }

  async decode(url, context) {
    try {
      const response = await this.fetcher(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Error("Sound HTTP " + response.status);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      this.buffers.set(url, buffer);
      this.failedUntil.delete(url);
      return buffer;
    } catch {
      this.failedUntil.set(url, this.now() + 5000);
      return null;
    }
  }
}

export class GameAudio {
  ctx = null;
  bank = new SoundBank();
  channels = new Map();
  voices = new Map();
  bgmEl = null;
  pendingTrack = null;
  hiddenMute = false;
  urlMute = false;
  hush = false;

  constructor(assets, settings, observe, update) {
    this.ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    this.assets = assets;
    this.settings = settings;
    this.update = update;
    observe(() => {
      this.applyVolumes();
      this.resumeEffects();
    });
    const visibility = event => {
      const mute = (document.hidden || !document.hasFocus()) && settings.muteHidden;
      if (mute !== this.hiddenMute) {
        this.hiddenMute = mute;
        this.applyVolumes();
      }
      if (event.type !== "blur") {
        this.resumeEffects();
        this.resumeMusic();
      }
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("blur", visibility);
    window.addEventListener("focus", visibility);
    window.addEventListener("pageshow", visibility);

    // Safari may require a fresh gesture after an interruption. Capture it
    // before game controls stop propagation or play their button sound.
    const resume = () => {
      this.resumeEffects(true);
      this.resumeMusic();
    };
    for (const event of ["touchend", "click", "keydown"]) {
      document.addEventListener(event, resume, { capture: true, passive: true });
    }
  }

  get muted() { return this.settings.muted; }
  silent() { return this.muted || this.hiddenMute || this.urlMute || this.hush; }

  applyVolumes() {
    const settings = this.settings;
    if (this.master) this.master.gain.setTargetAtTime(this.silent() ? 0 : settings.master, this.ctx.currentTime, .03);
    for (const [key, channel] of this.channels) channel.gain.value = volume[key] * settings[key];
    if (this.bgmEl) {
      const level = this.silent() ? 0 : Math.min(1, volume.music * settings.music * settings.master);
      this.syncPlaybackSession(level > 0 && !!this.bgmEl.dataset?.id);
      this.bgmEl.volume = level;
      this.bgmEl.muted = level <= 0;
    }
    if (this.pendingTrack && this.ctx && !this.silent() && settings.master > 0 && settings.music > 0) {
      this.music(this.pendingTrack);
    }
  }

  // Match Web Audio to the music's media session on iOS. Only change a
  // default session and release our override when the music is muted.
  syncPlaybackSession(audible) {
    if (!this.ios) return;
    try {
      const session = navigator.audioSession;
      if (!session) return;
      if (audible && session.type === "auto") {
        session.type = "playback";
        this.ownsPlayback = true;
      } else if (!audible && this.ownsPlayback) {
        if (session.type === "playback") session.type = "auto";
        this.ownsPlayback = false;
      }
    } catch { /* The session API is optional. Keep the normal audio path. */ }
  }

  unlock() {
    if (!this.ctx) {
      if (this.pendingTrack && !this.silent() && this.settings.music > 0 && this.settings.master > 0) {
        this.syncPlaybackSession(true);
      }
      // Let iOS choose the output sample rate when routing between the
      // built-in speaker and headphones. Other platforms keep the memory cap.
      const options = this.ios ? { latencyHint: "interactive" } : { sampleRate: 22050, latencyHint: "balanced" };
      try { this.ctx = new AudioContext(options); }
      catch { this.ctx = new AudioContext({ latencyHint: "balanced" }); }
      this.master = this.ctx.createGain();
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = .002;
      limiter.release.value = .2;
      this.master.connect(limiter).connect(this.ctx.destination);
      for (const key of ["sfx", "ambient", "ui"]) {
        const channel = this.ctx.createGain();
        channel.connect(this.master);
        this.channels.set(key, channel);
      }
      // Request Web Audio from the gesture before starting the queued music.
      this.resumeEffects();
      this.applyVolumes();
      return;
    }
    this.resumeEffects();
  }

  resumeEffects(gesture = false) {
    const ctx = this.ctx;
    if (!ctx || document.hidden || this.silent() || this.settings.master <= 0) return;
    if (ctx.state === "running") {
      if (!gesture || !this.ios) return;
      // WebKit can report "running" while its rendering clock is frozen.
      // Compare separate gestures, never the touchend/click pair of one tap.
      const now = performance.now();
      if (this.clockTime !== ctx.currentTime) {
        this.clockTime = ctx.currentTime;
        this.clockAt = now;
      } else if (now - this.clockAt >= 1000) {
        this.clockTime = null;
        ctx.suspend().then(() => this.resumeEffects()).catch(() => {});
      }
      return;
    }
    if (ctx.state !== "suspended" && ctx.state !== "interrupted") return;
    this.clockTime = null;
    // The music element can keep playing while the UI and combat graph stalls.
    // Leave it alone and retry Web Audio on the next gesture if blocked.
    ctx.resume().catch(() => {});
  }

  memory() {
    let bytes = 0, playing = 0;
    for (const buffer of this.bank.buffers.values()) bytes += buffer.length * buffer.numberOfChannels * 4;
    for (const count of this.voices.values()) playing += count;
    return { mb: Math.round(bytes / 1e6), playing };
  }

  play(id, gain = 1, limit = 4, channel = "sfx") { this.playAt(id, gain, 0, limit, channel); }
  ui(id, gain = 1) { this.playAt(id, gain, 0, 2, "ui"); }

  tick() {
    const channel = this.channels.get("ui");
    if (this.silent() || !channel || this.settings.ui <= 0) return;
    const now = this.ctx.currentTime;
    const wave = this.ctx.createOscillator();
    wave.type = "sine";
    wave.frequency.setValueAtTime(820, now);
    wave.frequency.exponentialRampToValueAtTime(520, now + .04);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(1e-4, now);
    gain.gain.exponentialRampToValueAtTime(.12, now + .002);
    gain.gain.exponentialRampToValueAtTime(1e-4, now + .045);
    wave.connect(gain).connect(channel);
    wave.start(now);
    wave.stop(now + .06);
  }

  playAt(id, gain = 1, pan = 0, limit = 4, key = "sfx") {
    const channel = this.channels.get(key);
    const url = this.assets.sounds.get(id);
    if (!url || !channel || this.silent() || this.settings[key] <= 0 || this.settings.master <= 0) return;
    const buffer = this.bank.buffers.get(url);
    if (!buffer) {
      // A burst of identical hits should not turn into a burst of late sounds.
      if (this.bank.pending.has(url)) return;
      const start = performance.now();
      this.bank.load(url, this.ctx).then(decoded => {
        if (decoded && performance.now() - start < 750) this.playAt(id, gain, pan, limit, key);
      });
      return;
    }
    const active = this.voices.get(id) ?? 0;
    if (active >= limit) return;
    this.voices.set(id, active + 1);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const node = this.ctx.createGain();
    node.gain.value = gain;
    if (pan !== 0 && this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = pan;
      source.connect(node).connect(panner).connect(channel);
    } else source.connect(node).connect(channel);
    source.onended = () => this.voices.set(id, (this.voices.get(id) ?? 1) - 1);
    source.start();
  }

  loop(id) {
    const channel = this.channels.get("ambient");
    const url = this.assets.sounds.get(id);
    if (!url || !channel) return null;
    const buffer = this.bank.buffers.get(url);
    if (!buffer) {
      void this.bank.load(url, this.ctx);
      return null;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(channel);
    source.start();
    return {
      setVolume: level => gain.gain.setTargetAtTime(level, this.ctx.currentTime, .3),
      stop() { try { source.stop(); } catch {} gain.disconnect(); },
    };
  }

  music(id) {
    const url = this.assets.bgm.get(id);
    if (!url) return;
    this.pendingTrack = null;
    if (this.bgmEl?.dataset.id === id) return this.resumeMusic();
    this.musicRetryAt = null;
    if (this.bgmEl?.dataset.id) {
      this.bgmEl.pause();
      this.bgmEl.removeAttribute("src");
      this.bgmEl.load(); // Abort the previous track's remaining network transfer.
      delete this.bgmEl.dataset.id;
    }
    if (!this.ctx || this.silent() || this.settings.music <= 0 || this.settings.master <= 0) {
      this.syncPlaybackSession(false);
      this.pendingTrack = id;
      return;
    }
    // Safari grants playback permission per element. A map can finish loading
    // long after the tap that started the expedition, so keep that same player.
    const audio = this.bgmEl ??= new Audio();
    audio.preload = "none";
    audio.src = url;
    audio.dataset.id = id;
    audio.loop = true;
    this.applyVolumes();
    this.resumeMusic(true);
  }

  resumeMusic(newTrack = false) {
    const audio = this.bgmEl;
    if (!audio?.dataset?.id || document.hidden || this.silent() ||
        this.settings.music <= 0 || this.settings.master <= 0) return;
    if (!newTrack && !audio.paused && !audio.error && this.musicRetryAt == null) return;
    if (this.musicRetryAt > performance.now()) return;
    if (audio.error) audio.load();
    this.musicRetryAt = null;
    // A quick track change can reject an older play promise. Only retry the
    // latest request. Back off after network errors, but allow an immediate tap
    // to unlock playback when a gesture is required.
    const request = this.musicRequest = audio.play();
    request.catch(error => {
      if (this.musicRequest !== request) return;
      this.musicRetryAt = error.name === "NotAllowedError" ? 0 : performance.now() + 5000;
    });
  }

  toggleMute() {
    if (this.urlMute) {
      this.urlMute = false;
      this.applyVolumes();
    } else this.update({ muted: !this.muted });
  }
}
