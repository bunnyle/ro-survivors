import {validPeerId} from "./standalone-town-protocol.js";

// The equipment profile another south-gate player shows through 查看裝備: the
// same snapshot the original online lobby sent for "Inspeccionar". It arrives
// from a peer, so every field is bounded and typed here before the game's own
// inspect panel rebuilds it (unknown items, cards and talents are dropped there).
export const INSPECT_SLOTS = Object.freeze(["head_top","head_mid","head_low","armor","weapon","shield","garment","shoes","acc1","acc2"]);
const STATS = ["str","agi","vit","int","dex","luk"];
export const MAX_INSPECT_JSON = 12000;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const int = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max ? value : undefined;
const count = value => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(Math.round(value), 1e12) : 0;
// Talent ids look like "swordsman.0.sword_mastery"; skill ids like "bash".
const TALENT_ID = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
// An item affix is {stat, value} and, for skill affixes, the skill it raises.
function affix(value) {
  if (!record(value) || typeof value.stat !== "string" || !/^[a-z_]{1,24}$/.test(value.stat)
      || typeof value.value !== "number" || !Number.isFinite(value.value) || Math.abs(value.value) > 1000) return null;
  if (value.skill === undefined) return {stat:value.stat, value:value.value};
  return typeof value.skill === "string" && value.skill.length <= 48 && TALENT_ID.test(value.skill) ? {stat:value.stat, value:value.value, skill:value.skill} : null;
}

function gear(value) {
  if (!record(value) || !INSPECT_SLOTS.includes(value.slot)) return null;
  const itemId = int(value.itemId, 1, 9999999);
  if (!itemId || (value.cards !== undefined && !Array.isArray(value.cards)) || (value.cards?.length ?? 0) > 4) return null;
  const cards = (value.cards ?? []).map(card => int(card, 1, 9999999) ?? null);
  const affixes = Array.isArray(value.affixes) ? value.affixes.slice(0, 8).map(affix).filter(Boolean) : undefined;
  const item = {slot:value.slot, itemId, cards};
  for (const [key, max] of [["quality", 9], ["refine", 10], ["ilvl", 99], ["tier", 99]]) {
    const number = int(value[key], 0, max);
    if (number !== undefined) item[key] = number;
  }
  if (affixes?.length) item.affixes = affixes;
  return item;
}

export function sanitizeInspectProfile(value) {
  if (!record(value) || !record(value.stats) || !record(value.talents) || !Array.isArray(value.gear) || value.gear.length > INSPECT_SLOTS.length) return null;
  const level = int(value.level, 1, 999), jobLevel = int(value.jobLevel, 1, 999);
  if (!level || !jobLevel) return null;
  const stats = {};
  for (const key of STATS) { const number = int(value.stats[key], 1, 999); if (number !== undefined) stats[key] = number; }
  const talents = {};
  for (const [key, rank] of Object.entries(value.talents).slice(0, 200)) {
    const number = int(rank, 1, 99);
    if (key.length <= 64 && !key.startsWith("__") && TALENT_ID.test(key) && number) talents[key] = number;
  }
  const items = [], used = new Set();
  for (const entry of value.gear) {
    const item = gear(entry);
    if (item && !used.has(item.slot)) { used.add(item.slot); items.push(item); }
  }
  const source = record(value.record) ? value.record : {};
  const advancedJob = typeof value.advancedJob === "string" && /^[a-z][a-z_]{0,31}$/.test(value.advancedJob) ? value.advancedJob : undefined;
  const profile = {level, jobLevel, stats, talents, gear:items,
    record:{stage:int(source.stage, 0, 999) ?? 0, bestLevel:count(source.bestLevel), wins:count(source.wins), runs:count(source.runs), totalKills:count(source.totalKills), mvps:count(source.mvps)},
    ...(advancedJob ? {advancedJob} : {}),
    ...(typeof value.gs === "number" && Number.isFinite(value.gs) && value.gs >= 0 ? {gs:Math.min(Math.round(value.gs), 1e9)} : {})};
  return JSON.stringify(profile).length <= MAX_INSPECT_JSON ? profile : null;
}

// A fingerprint of a sanitized profile. Sanitizing is idempotent and keeps key
// order, so the viewer and the player asked compute the same value for the same
// equipment, stats and talents, and "same" replaces a repeated download.
const HASH = /^[0-9a-f]{32}$/;
const validHash = value => typeof value === "string" && HASH.test(value);
export async function inspectProfileHash(profile) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(profile))));
  return Array.from(digest.slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Identity and recipient are authenticated by the encrypted inbox envelope.
export function validTownInspectMessage(value) {
  if (!record(value) || !validPeerId(value.requestId)) return null;
  if (value.type === "request") return {type:"request", requestId:value.requestId, ...(validHash(value.have) ? {have:value.have} : {})};
  if (value.type === "same") return validHash(value.hash) ? {type:"same", requestId:value.requestId, hash:value.hash} : null;
  if (value.type === "profile") {
    const profile = sanitizeInspectProfile(value.profile);
    return profile ? {type:"profile", requestId:value.requestId, profile} : null;
  }
  return null;
}
