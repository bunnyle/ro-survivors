// Persistence for the existing Endless Tower engine. Combat, scoring, floor
// rewards and upgrades remain owned by the game's injected rules.
const DAY = 24 * 60 * 60 * 1000;
export const STANDALONE_TOWER_RESUME_WINDOW = 7 * DAY;
export const STANDALONE_TOWER_MAX_REPLAY_TICKS = 2_000_000;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const amount = (value) => Number.isSafeInteger(value) && value >= 0;

export class StandaloneTowerError extends Error {
  constructor(code) {
    super(`Standalone tower: ${code}`);
    this.name = "StandaloneTowerError";
    this.code = code;
  }
}

/** All adapters must be synchronous; saveCharacter atomically persists one
 * character. It must not overwrite the shared stash from a character snapshot.
 * maxFloor and floorPoints are the original Wc/mA rules supplied by the host.
 * Existing character.endless balances and unknown save fields are preserved.
 */
export function createStandaloneTowerStore(adapters) {
  const { isStandalone, getCharacter, saveCharacter, maxFloor, floorPoints } = adapters;
  const now = adapters.now ?? Date.now;
  const seed = adapters.seed ?? (() => Math.floor(Math.random() * 2 ** 32));
  for (const fn of [isStandalone, getCharacter, saveCharacter, maxFloor, floorPoints, now, seed]) {
    if (typeof fn !== "function") throw new TypeError("Synchronous tower adapters are required.");
  }
  const fail = (code) => { throw new StandaloneTowerError(code); };
  const sync = (fn, ...args) => {
    const value = fn(...args);
    if (value && typeof value.then === "function") fail("invalid");
    return value;
  };
  const copy = (value) => {
    try { return JSON.parse(JSON.stringify(value)); } catch { fail("invalid"); }
  };
  const integer = (value, minimum = 0) => {
    if (!amount(value) || value < minimum) fail("invalid");
    return value;
  };
  const timestamp = () => integer(sync(now));
  const nextSeed = () => {
    const value = integer(sync(seed));
    if (value > 0xffffffff) fail("invalid");
    return value;
  };
  const add = (left, right) => integer(left + right);
  const progressOf = (character) => {
    const old = character.endless ?? {};
    if (!record(old) || !record(old.ups ?? {}) || !Array.isArray(old.skills ?? [])) fail("invalid");
    const progress = {
      ...old, reached: integer(old.reached ?? 1, 1), best: integer(old.best ?? 0),
      earned: integer(old.earned ?? 0), spent: integer(old.spent ?? 0),
      ups: { ...(old.ups ?? {}) }, skills: [...(old.skills ?? [])],
    };
    if (progress.spent > progress.earned) fail("invalid");
    return progress;
  };
  const presetOf = (preset) => {
    if (!record(preset) || !Array.isArray(preset.cards)
        || !(preset.deity === null || preset.deity === undefined || typeof preset.deity === "string")) {
      fail("invalid");
    }
    return { deity: preset.deity ?? null, cards: copy(preset.cards) };
  };
  const metadataOf = (character) => {
    const old = character.standaloneTower ?? {};
    if (!record(old) || (old.v !== undefined && old.v !== 1)) fail("version");
    const floors = old.floors ?? {};
    if (!record(floors)) fail("invalid");
    const preset = presetOf({ deity: floors.deity, cards: floors.cards ?? [] });
    if (floors.seed !== undefined && (!amount(floors.seed) || floors.seed > 0xffffffff)) fail("invalid");
    return {
      ...copy(old), v: 1, serial: integer(old.serial ?? 0),
      bestScore: Math.max(integer(old.bestScore ?? 0), integer(character.endless?.bestScore ?? 0)),
      floors: { ...copy(floors), next: integer(floors.next ?? 1, 1), ...preset },
      session: old.session ? copy(old.session) : null,
    };
  };
  const read = (id) => {
    if (sync(isStandalone) !== true) fail("standalone");
    if (typeof id !== "string" || !id) fail("character");
    const character = sync(getCharacter, id);
    if (!record(character) || character.id !== id) fail("character");
    return { character, progress: progressOf(character), metadata: metadataOf(character) };
  };
  const commit = (state) => {
    sync(saveCharacter, {
      ...state.character, endless: state.progress, standaloneTower: state.metadata,
    });
  };
  const sessionOf = (state, run, statuses = ["active"]) => {
    const session = state.metadata.session;
    if (!record(session) || session.run !== run) fail("stale");
    if (!statuses.includes(session.status)) fail("closed");
    return session;
  };
  const descriptor = (session, best) => ({
    run: session.run, seed: session.seed, wave: session.wave, last: session.last,
    char: copy(session.char), best,
    preset: session.mode === "floors" ? copy(session.preset) : null,
  });
  const describe = (state) => {
    const { metadata, progress } = state;
    const session = metadata.session;
    const suspended = session?.mode === "score"
      && ["suspended", "active"].includes(session.status) && !session.resumed
      && record(session.checkpoint) && amount(session.saved)
      && timestamp() - session.saved <= STANDALONE_TOWER_RESUME_WINDOW
      ? {
        run: session.run, wave: Math.min(session.last, session.creditedThrough + 1),
        score: session.checkpoint?.score ?? session.score ?? 0, saved: session.saved,
      } : null;
    return {
      progress: copy(progress), bestScore: metadata.bestScore, suspended,
      floors: { next: metadata.floors.next, cards: metadata.floors.cards.length },
    };
  };
  const snapshotCharacter = (state) => {
    const { standaloneTower: _session, ...character } = state.character;
    return copy({ ...character, endless: state.progress });
  };
  const finishState = (state, session, score) => {
    integer(score);
    const played = session.creditedThrough >= session.wave;
    if (session.mode === "score" && played) {
      state.metadata.bestScore = Math.max(state.metadata.bestScore, score, session.score ?? 0);
    }
    session.status = "finished";
    session.checkpoint = null;
    session.score = Math.max(session.score ?? 0, score);
    return played ? "saved" : "empty";
  };
  const restorePacket = (session, payload) => {
    if (!record(payload) || !Array.isArray(payload.runs) || !Array.isArray(payload.picks)
        || payload.runs.length % 3 || payload.picks.length % 2) fail("invalid");
    const ticks = integer(payload.ticks);
    if (ticks > STANDALONE_TOWER_MAX_REPLAY_TICKS) fail("invalid");
    let expanded = 0;
    for (let i = 0; i < payload.runs.length; i += 3) {
      const x = payload.runs[i], y = payload.runs[i + 1];
      if (!Number.isInteger(x) || !Number.isInteger(y)
          || Math.abs(x) > 1024 || Math.abs(y) > 1024) fail("invalid");
      expanded += integer(payload.runs[i + 2], 1);
      if (expanded > ticks) fail("invalid");
    }
    if (expanded !== ticks) fail("invalid");
    let last = -1;
    for (let i = 0; i < payload.picks.length; i += 2) {
      const tick = integer(payload.picks[i]), choice = integer(payload.picks[i + 1]);
      if (tick < last || tick > payload.ticks || !amount(choice)) fail("invalid");
      last = tick;
    }
    const score = integer(payload.score ?? session.score ?? 0);
    // The host already cuts moves and picks at endless.resumeTick(). Keep
    // choices at exactly that tick: JV.beforeTick() consumes them on resume.
    return {
      ...copy(payload), run: session.run, seed: session.seed, wave: session.wave,
      last: session.last, char: copy(session.char), score,
    };
  };

  const resumable = (state, run) => {
    const session = sessionOf(state, run, ["suspended", "active"]);
    if (session.mode !== "score" || session.resumed || !session.checkpoint) fail("resume");
    if (timestamp() - integer(session.saved) > STANDALONE_TOWER_RESUME_WINDOW) fail("expired");
    return session;
  };

  const store = {
    info(id) { return describe(read(id)); },

    start(id, { mode = "score", rechoose = false } = {}) {
      const state = read(id);
      if (mode !== "score" && mode !== "floors") fail("mode");
      const last = integer(sync(maxFloor, state.character));
      if (!last) fail("locked");
      const floors = state.metadata.floors;
      const wave = mode === "floors" ? floors.next : 1;
      if (wave > last) fail("floorslocked");
      const previous = state.metadata.session;
      if (previous && previous.status !== "finished") finishState(state, previous, previous.score ?? 0);
      state.metadata.serial = add(state.metadata.serial, 1);
      if (mode === "floors" && floors.seed === undefined) floors.seed = nextSeed();
      const session = {
        run: `${id}:tower:${state.metadata.serial}`, mode,
        seed: mode === "floors" ? floors.seed : nextSeed(), wave, last,
        char: snapshotCharacter(state),
        preset: mode === "floors" ? (rechoose ? { rechoose: true } : presetOf(floors)) : null,
        creditedThrough: wave - 1, points: 0, score: 0,
        status: "active", resumed: false, checkpoint: null,
      };
      state.metadata.session = session;
      commit(state);
      return descriptor(session, state.progress.best);
    },

    clearFloor(id, run, floor, points, preset = null) {
      const state = read(id), session = sessionOf(state, run);
      integer(floor, 1);
      integer(points);
      if (floor < session.wave || floor > session.last) fail("floor");
      if (points !== integer(sync(floorPoints, floor))) fail("points");
      if (floor <= session.creditedThrough) {
        return { ...describe(state), credited: false, pointsAdded: 0 };
      }
      if (floor !== session.creditedThrough + 1) fail("sequence");
      const build = session.mode === "floors" ? presetOf(preset) : null;
      session.creditedThrough = floor;
      session.points = add(session.points, points);
      if (preset?.score !== undefined) session.score = Math.max(session.score, integer(preset.score));
      state.progress.best = Math.max(state.progress.best, floor);
      state.progress.reached = Math.max(state.progress.reached, Math.min(floor + 1, session.last));
      state.progress.earned = add(state.progress.earned, points);
      if (build) Object.assign(state.metadata.floors, build, { next: floor + 1 });
      commit(state);
      return { ...describe(state), credited: true, pointsAdded: points };
    },

    saveCheckpoint(id, run, payload) {
      const state = read(id), session = sessionOf(state, run);
      if (session.mode !== "score") fail("mode");
      session.checkpoint = restorePacket(session, payload);
      session.score = Math.max(session.score, session.checkpoint.score);
      session.saved = timestamp();
      commit(state);
      return true;
    },

    suspend(id, run) {
      const state = read(id), session = sessionOf(state, run);
      if (session.mode !== "score") {
        finishState(state, session, 0);
        commit(state);
        return true;
      }
      if (session.resumed || !session.checkpoint) {
        finishState(state, session, session.score ?? 0);
        commit(state);
        return false;
      }
      session.status = "suspended";
      session.saved = timestamp();
      commit(state);
      return true;
    },

    // Load the frozen appearance before spending the single resume. Re-read
    // and revalidate the session in resume() after asynchronous loading.
    resumeCharacter(id, run) {
      return copy(resumable(read(id), run).char);
    },

    resume(id, run) {
      const state = read(id), session = resumable(state, run);
      // Imported checkpoints bypass saveCheckpoint, so validate again before
      // consuming the one permitted resume or allowing q1() to expand moves.
      const restore = { ...restorePacket(session, session.checkpoint), best: state.progress.best };
      session.status = "active";
      session.resumed = true;
      const started = descriptor(session, state.progress.best);
      commit(state);
      return { started, restore };
    },

    finish(id, run, score = 0) {
      const state = read(id), session = sessionOf(state, run, ["active", "suspended", "finished"]);
      if (session.status === "finished") {
        return { ...describe(state), status: session.creditedThrough >= session.wave ? "saved" : "empty" };
      }
      const status = finishState(state, session, score);
      commit(state);
      return { ...describe(state), status };
    },

    resetFloors(id) {
      const state = read(id), session = state.metadata.session;
      if (session?.mode === "floors" && session.status === "active") fail("busy");
      state.metadata.floors = { next: 1, deity: null, cards: [] };
      commit(state);
      return describe(state);
    },
  };
  return Object.freeze(store);
}
