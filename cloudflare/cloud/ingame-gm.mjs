// In-game GM tools at /cloud/api/gm/*, for player accounts that were marked
// as GM in the /gm backend. Every call checks the GM mark again in the
// database (the session lookup reads it), so taking the mark away in /gm stops
// these tools at once. Every change is written to the GM operation log.
//
// The tools change cloud saves, never the browser directly: the server writes
// a new save "by gm", and the game swaps it in on the character screen at its
// next sync (fork-cloud-save.js). Open maps and Hide are switches kept on the server
// and read by the GM's own game through /cloud/api/me.
import ITEMS from "./gm-items.json";
import { CHARACTERS_KEY, MAX_SAVE_BYTES, fail, json, readJson, summarize } from "./common.mjs";

const ACCOUNT_KEY = "ro-survivors.account.v1";
const MAX_BASE_LEVEL = 99;
const MAX_COUNT = 99;
const MAX_KAFRA = 1_000_000;

export async function gmFlags(store, playerId) {
  const flags = (await store.getSetting(`gm-flags:${playerId}`)) ?? {};
  return { maps: !!flags.maps, hide: !!flags.hide };
}

const uid = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map(b => (b % 36).toString(36)).join("") + Date.now().toString(36).slice(-8);
};

function findCharacter(characters, key) {
  const text = String(key ?? "");
  return characters.find(c => c?.id === text) ?? characters.find(c => String(c?.name ?? "").toLowerCase() === text.toLowerCase()) ?? null;
}

// One change to a parsed save. Returns a short log line, or throws {status, message}.
function change(save, body) {
  const bad = message => { throw Object.assign(new Error(message), { status: 400 }); };
  const data = save.data;
  if (body.action === "level") {
    const characters = Array.isArray(data[CHARACTERS_KEY]) ? data[CHARACTERS_KEY] : [];
    const character = findCharacter(characters, body.character);
    if (!character) bad("noCharacter");
    const parts = [];
    if (body.level !== undefined && body.level !== null && body.level !== "") {
      const level = Math.trunc(Number(body.level));
      if (!(level >= 1 && level <= MAX_BASE_LEVEL)) bad("badLevel");
      parts.push(`Base ${character.level ?? 1}→${level}`);
      character.level = level;
      character.exp = 0;
    }
    if (body.jobLevel !== undefined && body.jobLevel !== null && body.jobLevel !== "") {
      const jobLevel = Math.trunc(Number(body.jobLevel));
      // 50 for every job; 100 after the Glast Heim advancement. A job level
      // already above 50 (awakening) may stay where it is.
      const cap = character.advancedJob ? 100 : Math.max(50, Math.min(100, Number(character.jobLevel) || 1));
      if (!(jobLevel >= 1 && jobLevel <= cap)) bad("badJobLevel");
      parts.push(`Job ${character.jobLevel ?? 1}→${jobLevel}`);
      character.jobLevel = jobLevel;
      character.jobExp = 0;
    }
    if (!parts.length) bad("nothing");
    return `${character.name}: ${parts.join(", ")}`;
  }

  if (body.action === "give") {
    const account = data[ACCOUNT_KEY] && typeof data[ACCOUNT_KEY] === "object" ? data[ACCOUNT_KEY] : null;
    if (!account) bad("noAccount");
    const id = String(Math.trunc(Number(body.id)));
    const count = Math.trunc(Number(body.count ?? 1));
    if (body.kind === "kafra") {
      if (!(count >= 1 && count <= MAX_KAFRA)) bad("badCount");
      account.kafra = Math.min(Number.MAX_SAFE_INTEGER, (Number(account.kafra) || 0) + count);
      return `Kafra +${count}`;
    }
    if (!(count >= 1 && count <= MAX_COUNT)) bad("badCount");
    if (body.kind === "gear") {
      const item = ITEMS.gear[id];
      if (!item) bad("badItem");
      account.inventory = Array.isArray(account.inventory) ? account.inventory : [];
      for (let i = 0; i < count; i++) account.inventory.push({ uid: uid(), itemId: Number(id), cards: Array.from({ length: item[1] }, () => null) });
      return `${item[2]} (#${id}) ×${count}`;
    }
    if (body.kind === "card") {
      const name = ITEMS.cards[id];
      if (!name) bad("badItem");
      account.cards = account.cards && typeof account.cards === "object" ? account.cards : {};
      account.cards[id] = (Number(account.cards[id]) || 0) + count;
      return `${name} (#${id}) ×${count}`;
    }
    if (body.kind === "material") {
      const name = ITEMS.materials[id];
      if (!name) bad("badItem");
      account.materials = account.materials && typeof account.materials === "object" ? account.materials : {};
      account.materials[id] = (Number(account.materials[id]) || 0) + count;
      return `${name} (#${id}) ×${count}`;
    }
    bad("badKind");
  }
  bad("badAction");
}

export async function handleInGameGm(request, store, player, path) {
  const method = request.method;
  if (!player.gm) return fail(403, "notGm");

  if (path === "gm/items" && method === "GET") {
    return json(ITEMS, 200, { "cache-control": "private, max-age=3600" });
  }

  if (path === "gm/players" && method === "GET") {
    const q = new URL(request.url).searchParams.get("q") ?? "";
    return json(await store.findPlayers(q, 10));
  }

  if (path === "gm/flags" && method === "POST") {
    const body = await readJson(request, 1024);
    const flags = await gmFlags(store, player.id);
    for (const key of ["maps", "hide"]) if (typeof body[key] === "boolean") flags[key] = body[key];
    await store.setSetting(`gm-flags:${player.id}`, flags.maps || flags.hide ? flags : null);
    await store.log("ingame-switch", player.id, `by ${player.name}: maps ${flags.maps ? "on" : "off"}, hide ${flags.hide ? "on" : "off"}`);
    return json(flags);
  }

  if (path === "gm/act" && method === "POST") {
    if (!(await store.allow(`gm-act:${player.id}`, 60, 60e3))) return fail(429, "slow");
    const body = await readJson(request, 4096);
    const target = body.target ? await store.findPlayerById(Math.trunc(Number(body.target))) : player;
    if (!target) return fail(404, "noPlayer");
    const current = await store.getSave(target.id);
    if (!current.data) return fail(404, "noSave");
    const save = JSON.parse(current.data);
    const line = change(save, body);
    const data = JSON.stringify(save);
    if (data.length > MAX_SAVE_BYTES) return fail(413, "tooBig");
    const result = await store.putSave(target.id, { data, summary: JSON.stringify(summarize(save)), by: "gm", force: true });
    await store.log(`ingame-${body.action}`, target.id, `by ${player.name}: ${line}`);
    return json({ ok: true, rev: result.rev, done: line, self: target.id === player.id });
  }

  return fail(404, "notFound");
}
