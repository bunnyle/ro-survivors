// Save checks for cloud saves a player uploads (PUT /cloud/api/save).
//
// A save is never refused for these: a flagged save is kept as normal and
// listed in /gm under 可疑存檔, so the GM decides (look, restore an older
// version, ban, or clear the flag). Saves written by the GM (in /gm or with the
// in-game GM tools) are never checked.
//
// Two kinds of check:
// - limits: values the game itself can never reach (too many characters, base
//   level over 99, job level over 100, negative Kafra or item counts). Item ids
//   are not checked: the fork's map modules add gear at run time, so a fixed
//   list would flag real items.
// - jumps: a much bigger gain since the last cloud save than normal play gives
//   in one sync (the game syncs about once a minute and on the character
//   screen). Skipped for the first save of an account, which may carry months
//   of progress from the browser. The numbers below are first guesses; raise
//   them here if real players get flagged.
import { CHARACTERS_KEY } from "./common.mjs";

export const ACCOUNT_KEY = "ro-survivors.account.v1";
export const LIMITS = {
  characters: 15,         // the game's maxCharacters
  baseLevel: 99,
  jobLevel: 100,          // 50, or 100 after the Glast Heim advancement
  kafra: 1e12,
};
export const JUMPS = {
  baseLevels: 40,         // base levels on one character
  jobLevels: 40,
  kafra: 500_000,         // Kafra points
  gear: 60,               // pieces of gear in the account inventory
  cards: 40,              // cards, all kinds together
  materials: 300,         // refine materials, all kinds together
};
const MAX_REASONS = 12;

function account(data) {
  let value = data?.[ACCOUNT_KEY];
  if (typeof value === "string") { try { value = JSON.parse(value); } catch { value = null; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
const characters = data => (Array.isArray(data?.[CHARACTERS_KEY]) ? data[CHARACTERS_KEY] : []).filter(c => c && typeof c === "object");
const sum = map => Object.values(map && typeof map === "object" ? map : {}).reduce((total, n) => total + (Number(n) || 0), 0);

function totals(data) {
  const a = account(data) ?? {};
  return {
    kafra: Number(a.kafra) || 0,
    gear: Array.isArray(a.inventory) ? a.inventory.length : 0,
    cards: sum(a.cards),
    materials: sum(a.materials),
  };
}

// Returns a list of reasons ([] when nothing looks wrong). Each reason is
// {code, ...numbers}; /gm shows them in words.
export function checkSuspicious(next, previous) {
  const reasons = [];
  const add = reason => { if (reasons.length < MAX_REASONS) reasons.push(reason); };
  const data = next?.data ?? {};
  const list = characters(data);

  if (list.length > LIMITS.characters) add({ code: "characters", value: list.length, max: LIMITS.characters });
  for (const c of list) {
    const name = String(c.name ?? "").slice(0, 16);
    const level = Number(c.level), jobLevel = Number(c.jobLevel);
    if (c.level !== undefined && !(Number.isInteger(level) && level >= 1 && level <= LIMITS.baseLevel)) add({ code: "baseLevel", name, value: c.level });
    if (c.jobLevel !== undefined && !(Number.isInteger(jobLevel) && jobLevel >= 1 && jobLevel <= LIMITS.jobLevel)) add({ code: "jobLevel", name, value: c.jobLevel });
  }

  const a = account(data);
  if (a) {
    const kafra = Number(a.kafra ?? 0);
    if (!Number.isFinite(kafra) || kafra < 0 || kafra > LIMITS.kafra) add({ code: "kafraValue", value: String(a.kafra).slice(0, 20) });
    for (const kind of ["cards", "materials"]) {
      for (const [id, n] of Object.entries(a[kind] && typeof a[kind] === "object" ? a[kind] : {})) {
        if (!(Number(n) >= 0)) add({ code: "badCount", kind, id: id.slice(0, 12), value: String(n).slice(0, 20) });
      }
    }
  }

  if (previous?.data) {
    const before = new Map(characters(previous.data).map(c => [c.id, c]));
    for (const c of list) {
      const old = before.get(c.id);
      if (!old) continue;
      const base = (Number(c.level) || 1) - (Number(old.level) || 1);
      const job = (Number(c.jobLevel) || 1) - (Number(old.jobLevel) || 1);
      if (base >= JUMPS.baseLevels) add({ code: "baseJump", name: String(c.name ?? "").slice(0, 16), from: Number(old.level) || 1, to: Number(c.level) || 1 });
      if (job >= JUMPS.jobLevels) add({ code: "jobJump", name: String(c.name ?? "").slice(0, 16), from: Number(old.jobLevel) || 1, to: Number(c.jobLevel) || 1 });
    }
    const now = totals(data), then = totals(previous.data);
    for (const key of ["kafra", "gear", "cards", "materials"]) {
      if (now[key] - then[key] >= JUMPS[key]) add({ code: `${key}Jump`, from: then[key], to: now[key] });
    }
  }
  return reasons;
}
