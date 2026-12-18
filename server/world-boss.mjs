import { readFileSync, writeFileSync, renameSync } from "node:fs";
import {
  WORLD_BOSS_FIRST_POOL, WORLD_BOSS_POOL_SCALE, WORLD_BOSS_MAX_POINTS_PER_SEC, WORLD_BOSS_RESERVE, WORLD_BOSS_DEFAULT_TIMES,
  WORLD_BOSS_DEFAULT_MINUTES, WORLD_BOSS_NOTICE_MINUTES, WORLD_BOSS_NOTICES, WORLD_BOSS_FEED_KEEP, WORLD_BOSS_FEED_SHOWN, WORLD_BOSS_LOW_SHARE, WORLD_BOSS_BURROW_BONUS,
  worldBossShare, worldBossPhase, worldBossWindow, nextWorldBossPool, worldBossLastHitItem, WORLD_BOSS_RANK_LIMIT, mayaWorldGear,
} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js";

// The world boss: one shared pool of hunt points per scheduled event. Players
// fight their own queen in the browser and report points; the service keeps the
// pool, the phase everyone sees, and each player's total. Like the rest of this
// service it trusts the client within plausibility limits; it is not anti-cheat.
//
// Players are keyed by "kind:id" ("anon:…" now, "account:…" once accounts exist;
// the HTTP layer decides which key a request may use). Limits are per player, not
// per run, so extra tabs do not add speed:
// - a rate bucket of WORLD_BOSS_MAX_POINTS_PER_SEC with a WORLD_BOSS_RESERVE;
// - one counting run at a time: a newer run takes over, the older one is "replaced".
//
// The event keeps a short feed of what happens in it: a player joins, someone
// makes the queen burrow, the pool enters a new phase or runs low, the last hit,
// the escape. Players see the others' entries while they fight.
//
// times: "always" for hourly starts, or ["HH:MM", ...] in Taiwan time.
export function createWorldBoss({ now = Date.now, times = WORLD_BOSS_DEFAULT_TIMES, minutes = WORLD_BOSS_DEFAULT_MINUTES,
  firstPool = WORLD_BOSS_FIRST_POOL, file = null, log = () => {}, random = Math.random } = {}) {
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 24 * 60) throw new RangeError("WORLD_BOSS_MINUTES must be 1–1440");
  const windowAt = at => worldBossWindow(at, { times, minutes });
  // aliases: an anonymous key linked to an account key; requests under the old key count for the account.
  let pool = firstPool, event = null, dirty = false, noticed = null;
  // Announcements for the south gate stream (party-server.mjs): "soon" before an
  // event, "open" when it starts, and the feed entries in WORLD_BOSS_NOTICES.
  const listeners = new Set();
  const notify = (type, data) => { for (const listener of listeners) try { listener(type, data); } catch {} };
  const aliases = new Map();
  const resolve = key => aliases.get(key) ?? key;

  // Snapshot v3: { pool, aliases, event } with players as arrays. v1 (keyed by
  // pid) is read as anonymous keys. Before v3 the pool was on the old scale: the
  // next pool is multiplied by WORLD_BOSS_POOL_SCALE once (the open event keeps
  // its own). A broken file starts fresh.
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, "utf8"));
      if (Number.isFinite(saved.pool) && saved.pool > 0) pool = (saved.v ?? 1) < 3 ? saved.pool * WORLD_BOSS_POOL_SCALE : saved.pool;
      if ((saved.v ?? 1) < 3) dirty = true;
      for (const [from, to] of saved.aliases ?? []) aliases.set(from, to);
      if (saved.event?.id) event = { ...saved.event, players: new Map(saved.event.players.map(player => {
        const key = player.key ?? `anon:${player.pid}`;
        return [key, { pooled: 0, tokens: WORLD_BOSS_RESERVE, refilledAt: saved.event.startsAt, active: null, ids: [key],
          ...player, key, runs: new Map(player.runs ?? []) }];
      })) };
    } catch (error) {
      if (error.code !== "ENOENT") log(`world boss snapshot unreadable: ${error.message}`);
    }
  }
  function save() {
    if (!file || !dirty) return;
    const snapshot = { v: 3, pool, aliases: [...aliases],
      event: event && { ...event, players: [...event.players.values()].map(player => ({ ...player, runs: [...player.runs] })) } };
    writeFileSync(`${file}.tmp`, JSON.stringify(snapshot));
    renameSync(`${file}.tmp`, file);
    dirty = false;
  }

  // Feed entries keep the player key so a view can mark one's own; views never show keys.
  function say(type, at, player = null, extra = {}) {
    event.feed ??= [];
    event.feedSeq = (event.feedSeq ?? 0) + 1;
    const entry = { id: event.feedSeq, at, type, ...player ? { key: player.key, name: player.name, job: player.job } : {}, ...extra };
    event.feed.push(entry);
    if (event.feed.length > WORLD_BOSS_FEED_KEEP) event.feed.splice(0, event.feed.length - WORLD_BOSS_FEED_KEEP);
    if (WORLD_BOSS_NOTICES.includes(type)) { const { key, ...shown } = entry; notify("feed", { event: event.id, ...shown }); }
  }

  function finish(result, at, player = null) {
    if (!event || event.result) return;
    event.result = result;
    event.endedAt = at;
    // Freeze the final standings and the one counting run per player before
    // notifying listeners. These records are private to the event snapshot.
    if (result === "defeated") event.rankWinners = ranking().slice(0, WORLD_BOSS_RANK_LIMIT)
      .map(({ key, active }, index) => ({ key, run: active, rank: index + 1 }));
    say(result, at, player, event.lastHit ? { reward: event.lastHit.reward } : {});
    const players = [...event.players.values()].filter(player => player.points > 0).length;
    pool = nextWorldBossPool(event.max, { result, minutes: (at - event.startsAt) / 6e4, share: worldBossShare(event.left, event.max), players });
    dirty = true;
    log(`world boss ${event.id} ${result} left=${Math.round(event.left)}/${event.max} players=${event.players.size} next=${pool}`);
  }

  // Opens the current event, closes an expired one. Called on every request.
  function tick(at = now()) {
    if (event && !event.result && at >= event.endsAt) finish("escaped", event.endsAt);
    const { current, next } = windowAt(at);
    // A snapshot may still contain a half-hour event from the old schedule.
    // Never replace it with an earlier start or reopen the same time slot.
    if (current && (!event || current.startsAt > event.startsAt)) {
      event = { id: current.id, startsAt: current.startsAt, endsAt: current.endsAt, max: pool, left: pool,
        result: null, endedAt: null, lastHit: null, players: new Map(), feed: [], feedSeq: 0, low: false };
      dirty = true;
      log(`world boss ${event.id} opened pool=${pool}`);
      notify("open", { event: event.id, startsAt: event.startsAt, endsAt: event.endsAt, max: event.max });
    }
    // The coming event is announced once, WORLD_BOSS_NOTICE_MINUTES before it, but
    // not while the current one is still being fought (back-to-back events).
    const fighting = event && !event.result && at >= event.startsAt && at < event.endsAt;
    if (next && !fighting && next.startsAt - at <= WORLD_BOSS_NOTICE_MINUTES * 6e4 && noticed !== next.id && next.id !== event?.id) {
      noticed = next.id;
      notify("soon", { event: next.id, startsAt: next.startsAt });
    }
  }

  // listener(type, data) for "soon", "open" and "feed"; returns an unsubscribe.
  function subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }

  function ranking() {
    return [...event.players.values()].filter(player => player.points > 0).sort((a, b) => b.points - a.points || a.firstAt - b.firstAt);
  }

  function view(key = null, at = now()) {
    tick(at);
    const { next } = windowAt(at);
    const base = { now: at, active: !!event && !event.result && at >= event.startsAt && at < event.endsAt, next: next?.startsAt ?? null };
    if (!event) return { ...base, event: null, me: null };
    const ranked = ranking(), share = worldBossShare(event.left, event.max);
    const own = key ? event.players.get(resolve(key)) : null;
    return { ...base,
      event: { id: event.id, startsAt: event.startsAt, endsAt: event.endsAt, max: event.max, left: Math.round(event.left),
        share, phase: worldBossPhase(share), result: event.result, endedAt: event.endedAt, lastHit: event.lastHit,
        players: ranked.length, top: ranked.slice(0, 10).map(({ name, job, points }) => ({ name, job, points: Math.floor(points) })),
        feed: (event.feed ?? []).slice(-WORLD_BOSS_FEED_SHOWN).map(({ key: who, ...entry }) =>
          key && who !== undefined ? { ...entry, mine: who === resolve(key) } : entry) },
      me: !key ? null : own ? { points: Math.floor(own.points), pooled: Math.floor(own.pooled), rank: ranked.indexOf(own) + 1 || null }
        : { points: 0, pooled: 0, rank: null } };
  }

  // A report: points since the run's last accepted report. Sequence numbers only
  // go up, so a retried report is acknowledged without being counted twice.
  // burrows: how many times the queen burrowed since the last report; it only
  // feeds the event's feed, and needs at least the burrow bonus in accepted points.
  function report({ key, name, job, run: runId, seq, points, burrows = 0, eventId }, at = now()) {
    tick(at);
    if (!event || at < event.startsAt || (eventId && event.id !== eventId))
      return { accepted: 0, pooled: 0, reason: "closed" };
    key = resolve(key);
    let player = event.players.get(key);
    let run = player?.runs.get(runId);
    // The browser has at most one outstanding batch. A replay must recover
    // its receipt (including a partial acceptance) without spending twice.
    const hit = event.winningReport;
    const won = hit && resolve(hit.key) === key && hit.run === runId && hit.seq === seq;
    if (won || (run?.seq === seq && run.lastAccepted != null && (event.result || player.active === runId))) {
      return { accepted: 0, pooled: 0, reason: "duplicate", previousAccepted: run?.lastAccepted,
        ...won ? { lastHitReward: event.lastHit.reward } : {} };
    }
    if (event.result) return { accepted: 0, pooled: 0, reason: "closed" };
    if (!player) {
      if (event.players.size >= 100000) return { accepted: 0, pooled: 0, reason: "full" };
      player = { key, ids: [key], name, job, points: 0, pooled: 0, firstAt: at,
        tokens: WORLD_BOSS_RESERVE, refilledAt: at, active: null, runs: new Map() };
      event.players.set(key, player);
      player.name = name; player.job = job;
      say("join", at, player);
    }
    player.name = name; player.job = job;
    if (!run) {
      if (player.runs.size >= 500) return { accepted: 0, pooled: 0, reason: "runs" };
      run = { seq: 0, points: 0 };
      player.runs.set(runId, run);
      player.active = runId;
    }
    if (player.active !== runId) return { accepted: 0, pooled: 0, reason: "replaced" };
    if (seq <= run.seq) return { accepted: 0, pooled: 0, reason: "duplicate" };
    run.seq = seq;
    dirty = true;
    player.tokens = Math.min(WORLD_BOSS_RESERVE, player.tokens + (at - player.refilledAt) / 1000 * WORLD_BOSS_MAX_POINTS_PER_SEC);
    player.refilledAt = at;
    const accepted = Math.max(0, Math.min(points, player.tokens));
    run.lastAccepted = accepted;
    // Every accepted point deals one damage. Only overkill counts toward rank alone.
    const pooled = Math.min(accepted, event.left);
    const phase = worldBossPhase(worldBossShare(event.left, event.max));
    player.tokens -= accepted;
    run.points += accepted; player.points += accepted; player.pooled += pooled; event.left -= pooled;
    const burrowed = accepted >= WORLD_BOSS_BURROW_BONUS ? burrows : 0;
    if (burrowed > 0) say("burrow", at, player, { count: burrowed });
    if (event.left <= 1e-6) {
      event.left = 0;
      event.lastHit = { name: player.name, job: player.job, reward: worldBossLastHitItem(random) };
      event.winningReport = { key, run: runId, seq };
      finish("defeated", at, player);
      // Do not wait for the periodic snapshot to persist a completed draw.
      try { save(); } catch (error) { log(`world boss save failed: ${error.message}`); }
    } else {
      const share = worldBossShare(event.left, event.max), next = worldBossPhase(share);
      if (next > phase) say("phase", at, player, { phase: next });
      if (!event.low && share <= WORLD_BOSS_LOW_SHARE) { event.low = true; say("low", at, player); }
    }
    return { accepted, pooled, reason: accepted < points ? "capped" : "ok",
      ...event.lastHit ? { lastHitReward: event.lastHit.reward } : {} };
  }

  // Keep check, draw and snapshot synchronous. Only retries of the original
  // settlement can recover its receipt. Public views never include it.
  function claimRankReward({ key, run, eventId, claimId }, at = now()) {
    tick(at);
    if (event?.result !== "defeated" || event.id !== eventId || !event.rankWinners)
      return { status: "ineligible" };
    const owner = resolve(key);
    const winners = event.rankWinners.filter(winner => resolve(winner.key) === owner);
    const winner = winners.find(entry => entry.run === run);
    if (!winner) return { status: "ineligible" };
    const claimed = winners.find(entry => entry.receipt);
    if (claimed) {
      if (winner !== claimed || claimed.receipt.claimId !== claimId) return { status: "claimed" };
      return { status: "replayed", receipt: { ...claimed.receipt } };
    }
    winner.receipt = { eventId, run, claimId, rank: winner.rank, id: mayaWorldGear(random) };
    dirty = true;
    try { save(); } catch (error) {
      delete winner.receipt;
      log(`world boss rank claim save failed: ${error.message}`);
      return { status: "unavailable" };
    }
    return { status: "granted", receipt: { ...winner.receipt } };
  }

  // Accounts, later: once a player signs in, the browser's anonymous key is linked
  // to the account. The current event's entries merge, and the anonymous key keeps
  // counting for the account from then on.
  function link(fromKey, toKey) {
    if (fromKey === toKey || aliases.has(toKey)) return false;
    aliases.set(fromKey, toKey);
    for (const [from, to] of aliases) if (to === fromKey) aliases.set(from, toKey);
    const from = event?.players.get(fromKey);
    if (from) {
      event.players.delete(fromKey);
      const into = event.players.get(toKey);
      if (!into) event.players.set(toKey, { ...from, key: toKey, ids: [toKey, ...from.ids] });
      else {
        into.points += from.points; into.pooled += from.pooled; into.firstAt = Math.min(into.firstAt, from.firstAt);
        into.ids = [...new Set([...into.ids, ...from.ids])];
        into.tokens = Math.min(into.tokens, from.tokens);
        for (const [id, run] of from.runs) into.runs.set(id, run);
      }
    }
    dirty = true;
    return true;
  }

  return { view, report, claimRankReward, link, tick, save, subscribe, get pool() { return pool; } };
}
