import { validQuickSeek } from "./standalone-town-quick-party.js";
import { FALCON_JOBS } from "./standalone-falcon.js";
import {validPvpParty} from "./standalone-town-pvp-protocol.js";
export const TOWN_MAP = "prt_fild08";
export const TOWN_VERSION = 1;
// Collision-grid coordinates, not screen pixels. This is the connected clearing
// immediately in front of Prontera's south gate; the rest of the field is closed.
export const TOWN_BOUNDS = Object.freeze({ x0: 130, y0: 18, x1: 235, y1: 115 });
export const TOWN_SPAWN = Object.freeze({ x: 174, y: 48 });
export const MAX_CHAT_LENGTH = 160;
export const MAX_PATH_POINTS = 64;
export const CHAT_INTERVAL = 900;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = value => typeof value === "number" && Number.isFinite(value);
export const validPeerId = value => typeof value === "string" && UUID.test(value);
export const validWhisperKey = value => typeof value === "string" && /^[A-Za-z0-9_-]{87}$/.test(value);
export const cleanText = (value, limit = MAX_CHAT_LENGTH) => typeof value === "string"
  ? Array.from(value.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim()).slice(0, limit).join("")
  : "";

export function createTownArea(walk, cellSize, bounds = TOWN_BOUNDS, preferred = TOWN_SPAWN) {
  const { w, h, mask: source } = walk ?? {};
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1
      || source?.length !== w * h || !finite(cellSize) || cellSize <= 0) {
    throw new TypeError("Invalid town collision map");
  }
  const rect = {
    x0: Math.max(0, Math.ceil(bounds.x0)), y0: Math.max(0, Math.ceil(bounds.y0)),
    x1: Math.min(w, Math.floor(bounds.x1)), y1: Math.min(h, Math.floor(bounds.y1)),
  };
  const mask = new Uint8Array(w * h);
  let seed = -1, best = Infinity;
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      const index = y * w + x;
      if (source[index] !== 1) continue;
      mask[index] = 1;
      const distance = (x - preferred.x) ** 2 + (y - preferred.y) ** 2;
      if (distance < best) { best = distance; seed = index; }
    }
  }
  if (seed < 0) throw new Error("The town area has no walkable ground");
  // Keep a single connected region so clicks cannot jump across water or cliffs.
  const connected = new Uint8Array(w * h), queue = new Int32Array(w * h);
  let head = 0, tail = 1;
  queue[0] = seed;
  connected[seed] = 1;
  while (head < tail) {
    const index = queue[head++], x = index % w, y = Math.floor(index / w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, next = ny * w + nx;
      if (nx < rect.x0 || nx >= rect.x1 || ny < rect.y0 || ny >= rect.y1
          || !mask[next] || connected[next]) continue;
      connected[next] = 1;
      queue[tail++] = next;
    }
  }
  const contains = (x, y) => {
    if (!finite(x) || !finite(y)) return false;
    const cx = Math.floor(x / cellSize), cy = Math.floor(y / cellSize);
    return cx >= 0 && cy >= 0 && cx < w && cy < h && connected[cy * w + cx] === 1;
  };
  const clamp = (x, y) => [
    Math.max(rect.x0 * cellSize + 0.01, Math.min(rect.x1 * cellSize - 0.01, finite(x) ? x : (seed % w + 0.5) * cellSize)),
    Math.max(rect.y0 * cellSize + 0.01, Math.min(rect.y1 * cellSize - 0.01, finite(y) ? y : (Math.floor(seed / w) + 0.5) * cellSize)),
  ];
  const nearest = (x, y) => {
    [x, y] = clamp(x, y);
    if (contains(x, y)) return { x, y };
    let chosen = seed, distance = Infinity;
    for (let i = 0; i < tail; i++) {
      const index = queue[i], px = (index % w + 0.5) * cellSize, py = (Math.floor(index / w) + 0.5) * cellSize;
      const next = (px - x) ** 2 + (py - y) ** 2;
      if (next < distance) { chosen = index; distance = next; }
    }
    return { x: (chosen % w + 0.5) * cellSize, y: (Math.floor(chosen / w) + 0.5) * cellSize };
  };
  const lineClear = (a, b) => {
    if (!contains(a.x, a.y) || !contains(b.x, b.y)) return false;
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (cellSize / 3));
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      if (!contains(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
    }
    return true;
  };
  const resolve = (x, y, tx, ty) => {
    [tx, ty] = clamp(tx, ty);
    if (contains(tx, ty)) return { x: tx, y: ty };
    if (contains(tx, y)) return { x: tx, y };
    if (contains(x, ty)) return { x, y: ty };
    return contains(x, y) ? { x, y } : nearest(x, y);
  };
  return Object.freeze({
    w, h, cellSize, bounds: Object.freeze(rect), mask: connected, contains, clamp, nearest, lineClear, resolve,
    spawn: Object.freeze({ x: (seed % w + 0.5) * cellSize, y: (Math.floor(seed / w) + 0.5) * cellSize }),
    speed: cellSize * 9,
  });
}

export function validateLook(value, jobs, equipment) {
  if (!record(value) || !jobs.has(value.job) || !["m", "f"].includes(value.gender)) return null;
  if (value.promotion !== undefined && !jobs.has(value.promotion)) return null;
  const result = { job: value.job, gender: value.gender };
  for (const [key, max] of [["hair", 83], ["hairColor", 31], ["cloth", 255]]) {
    const number = value[key] ?? (key === "hair" ? 1 : 0);
    if (!Number.isInteger(number) || number < 0 || number > max) return null;
    result[key] = number;
  }
  if (value.promotion) result.promotion = value.promotion;
  if (value.peco === true) result.peco = true;
  if (value.advancedOutfit === true) result.advancedOutfit = true;
  if (typeof value.pet === "string" && equipment?.pets?.has(value.pet)) result.pet = value.pet;
  result.equip = {};
  const items = equipment?.items ?? equipment;
  const headgear = equipment?.headgear ?? items;
  if (record(value.equip)) {
    for (const key of ["headTop", "headMid", "headLow", "weapon", "shield", "offhand"]) {
      const id = value.equip[key];
      const allowed = key.startsWith("head") ? headgear : items;
      if (Number.isSafeInteger(id) && id > 0 && id < 10000000 && (!allowed || allowed.has(id))) result.equip[key] = id;
    }
    const cart = value.equip.cart;
    if (Number.isInteger(cart) && cart >= 0 && cart < (equipment?.cartCount ?? 5)) result.equip.cart = cart;
    if (value.equip.falcon === true && FALCON_JOBS.includes(value.job)) result.equip.falcon = true;
  }
  return result;
}

export function validateMotion(value, area) {
  if (!record(value) || !["stop", "path", "velocity"].includes(value.type)
      || !area.contains(value.x, value.y) || !Number.isSafeInteger(value.seq) || value.seq < 0
      || !finite(value.at) || !Number.isInteger(value.f) || value.f < 0 || value.f > 511) return null;
  const motion = { type: value.type, x: value.x, y: value.y, at: value.at, seq: value.seq, f: value.f };
  if (value.type === "path") {
    if (!Array.isArray(value.points) || !value.points.length || value.points.length > MAX_PATH_POINTS) return null;
    motion.points = [];
    let previous = motion;
    for (const point of value.points) {
      if (!record(point) || !area.lineClear(previous, point)) return null;
      const next = { x: point.x, y: point.y };
      motion.points.push(next);
      previous = next;
    }
  } else if (value.type === "velocity") {
    if (!finite(value.vx) || !finite(value.vy) || Math.hypot(value.vx, value.vy) > area.speed * 1.03) return null;
    motion.vx = value.vx; motion.vy = value.vy;
  }
  return motion;
}

export function sampleMotion(motion, elapsedSeconds, area) {
  let x = motion.x, y = motion.y;
  const elapsed = Math.max(0, Math.min(motion.type === "velocity" ? 6 : 120, elapsedSeconds));
  if (motion.type === "path") {
    let distance = elapsed * area.speed;
    for (const point of motion.points) {
      const length = Math.hypot(point.x - x, point.y - y);
      if (length > distance) {
        const t = length ? distance / length : 0;
        return area.resolve(x, y, x + (point.x - x) * t, y + (point.y - y) * t);
      }
      distance -= length; x = point.x; y = point.y;
    }
  } else if (motion.type === "velocity") {
    const steps = Math.max(1, Math.ceil(elapsed * area.speed / (area.cellSize * 0.4)));
    for (let step = 0; step < steps; step++) {
      ({ x, y } = area.resolve(x, y, x + motion.vx * elapsed / steps, y + motion.vy * elapsed / steps));
    }
  }
  return { x, y };
}

export function parsePeer(value, id, area, jobs, equipment) {
  if (!record(value) || value.v !== TOWN_VERSION || value.map !== TOWN_MAP || value.id !== id || !validPeerId(id)) return null;
  const name = cleanText(value.name, 24), look = validateLook(value.look, jobs, equipment), motion = validateMotion(value.motion, area);
  if (!name || !look || !motion) return null;
  const lookSeq = value.lookSeq ?? 0;
  if (!Number.isSafeInteger(lookSeq) || lookSeq < 0) return null;
  const quick = validQuickSeek(value.quick);
  const pvpParty=value.pvpChallenges===1?validPvpParty(value.pvpParty):null;
  const contact = validPeerId(value.friendContact) ? {friendContact: value.friendContact} : {};
  // A cosmetic tag only. Membership and invitations use the authenticated service.
  const emblem = value.guild?.emblem, guildName = cleanText(value.guild?.name, 16);
  const title = cleanText(value.guild?.title, 12);
  const guild = guildName && Number.isInteger(emblem) && emblem >= 0 && emblem < 20
    ? {guild: {name: guildName, emblem, ...(title ? {title} : {})}} : {};
  const guildInvites = value.guildInvites === 1 && !!contact.friendContact && !value.guild;
  return { id, name, look, lookSeq, motion, ...contact, ...guild, guildInvites, partyInvites: value.partyInvites === 1, inspect: value.inspect === 1 && validWhisperKey(value.whisperKey), ...(value.pvpChallenges===1?{pvpChallenges:true,...value.pvpDuels===1?{pvpDuels:true}:{},pvpBusy:value.pvpBusy===1,...pvpParty?{pvpParty}:{}}:{}), ...(validWhisperKey(value.whisperKey) ? { whisperKey: value.whisperKey } : {}), ...(quick && value.partyInvites === 1 ? { quick } : {}) };
}
