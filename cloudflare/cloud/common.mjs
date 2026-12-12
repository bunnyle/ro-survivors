// Small helpers shared by the player API and the GM backend.
export const MAX_SAVE_BYTES = 2 * 1024 * 1024;
export const CHARACTERS_KEY = "ro-survivors.characters.v1";

export const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

export const fail = (status, error, extra = {}) => json({ error, ...extra }, status);

export const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

export function clientIp(request) {
  return request.headers.get("cf-connecting-ip") ?? "local";
}

export function country(request) {
  return String(request.cf?.country ?? "").slice(0, 2);
}

// 3-16 letters (any language), digits or _.
export function cleanName(raw) {
  const name = String(raw ?? "").normalize("NFKC").trim();
  if (!/^[\p{L}\p{N}_]{3,16}$/u.test(name)) return null;
  return { name, nameKey: name.toLowerCase() };
}

export function cleanPassword(raw) {
  const password = String(raw ?? "");
  return password.length >= 6 && password.length <= 128 ? password : null;
}

export async function readJson(request, limit = MAX_SAVE_BYTES + 4096) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > limit) throw Object.assign(new Error("tooBig"), { status: 413 });
  const text = await request.text();
  if (text.length > limit) throw Object.assign(new Error("tooBig"), { status: 413 });
  try { return JSON.parse(text || "{}"); } catch { throw Object.assign(new Error("bad"), { status: 400 }); }
}

// The game's own export format (save-transfer.js). Checked loosely here; the
// game checks every field before it loads a save.
export function checkSave(save) {
  if (!save || typeof save !== "object" || Array.isArray(save)) return "bad";
  if (save.format !== "ro-survivors-save" || save.version !== 1) return "bad";
  if (!save.data || typeof save.data !== "object" || Array.isArray(save.data)) return "bad";
  if (!Array.isArray(save.data[CHARACTERS_KEY] ?? [])) return "bad";
  return null;
}

export function summarize(save) {
  const characters = Array.isArray(save?.data?.[CHARACTERS_KEY]) ? save.data[CHARACTERS_KEY] : [];
  return characters.slice(0, 20).map(c => ({
    name: String(c?.name ?? "").slice(0, 16),
    job: String(c?.promotion ?? c?.job ?? "").slice(0, 30),
    level: Number(c?.level) || 1,
    jobLevel: Number(c?.jobLevel) || 1,
  }));
}
