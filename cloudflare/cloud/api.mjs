// Player accounts and cloud saves, at /cloud/api/*.
import { openStore } from "./store.mjs";
import { hashPassword, randomHex, sameText, sha256 } from "./crypto.mjs";
import { gmFlags, handleInGameGm } from "./ingame-gm.mjs";
import { MAX_SAVE_BYTES, checkSave, cleanName, cleanPassword, clientIp, country, fail, json, readJson, summarize, today } from "./common.mjs";

const SESSION_MS = 90 * 864e5;
const MINUTE = 60e3;

async function session(request, store) {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!/^[0-9a-f]{64}$/.test(token)) return { token: null, player: null };
  return { token, tokenHash: await sha256(token), player: await store.getSession(await sha256(token)) };
}

async function startSession(store, player) {
  const token = randomHex(32);
  await store.createSession(await sha256(token), player.id, SESSION_MS);
  return token;
}

export async function handleCloudApi(request, env, path) {
  if (String(env.ACCOUNTS_ENABLED ?? "true") === "false") return fail(404, "off");
  const store = openStore(env);
  const ip = clientIp(request);
  const method = request.method;
  try {
    if (path === "status" && method === "GET") return json({ accounts: true });

    if (path === "visit" && method === "POST") {
      if (!(await store.allow(`visit:${ip}`, 20, 60 * MINUTE))) return json({ ok: true });
      const body = await readJson(request, 4096);
      const device = ["desktop", "mobile", "app"].includes(body.device) ? body.device : "other";
      let referrer = "";
      try { referrer = body.referrer ? new URL(body.referrer).hostname : ""; } catch {}
      const entries = [["views", "all"], ["country", country(request) || "??"], ["device", device],
        ["lang", String(body.lang ?? "").slice(0, 5) || "??"]];
      if (body.first) entries.push(["new", "all"]);
      if (referrer) entries.push(["referrer", referrer]);
      if (body.ref) entries.push(["campaign", String(body.ref).slice(0, 40)]);
      await store.recordVisit(today(), entries);
      return json({ ok: true });
    }

    if ((path === "register" || path === "login") && method === "POST") {
      if (!(await store.allow(`${path}:${ip}`, path === "register" ? 5 : 20, path === "register" ? 60 * MINUTE : 15 * MINUTE))) {
        return fail(429, "slow");
      }
      const body = await readJson(request, 4096);
      const name = cleanName(body.name);
      const password = cleanPassword(body.password);
      if (!name) return fail(400, "badName");
      if (!password) return fail(400, "badPassword");
      if (path === "register") {
        if (String(env.REGISTRATION_OPEN ?? "true") === "false" || (await store.getSetting("registrationClosed"))) return fail(403, "regClosed");
        const hashed = await hashPassword(password);
        const created = await store.createPlayer({ ...name, ...hashed, country: country(request) });
        if (created.error) return fail(409, created.error);
        const player = { id: created.id, name: name.name };
        return json({ token: await startSession(store, player), name: player.name });
      }
      const player = await store.findPlayer(name.nameKey);
      const check = await hashPassword(password, player?.salt ?? "x".repeat(32));
      if (!player || !sameText(check.passHash, player.passHash)) return fail(401, "wrong");
      if (player.banned) return fail(403, "banned", { reason: player.banReason });
      await store.touchPlayer(player.id, { country: country(request), login: true });
      return json({ token: await startSession(store, player), name: player.name });
    }

    const { tokenHash, player } = await session(request, store);
    if (!player) return fail(401, "session");
    if (player.banned) return fail(403, "banned", { reason: player.banReason });

    if (path === "me" && method === "GET") {
      return json(player.gm ? { name: player.name, gm: true, flags: await gmFlags(store, player.id) } : { name: player.name });
    }
    if (path.startsWith("gm/")) return await handleInGameGm(request, store, player, path);
    if (path === "logout" && method === "POST") { await store.deleteSession(tokenHash); return json({ ok: true }); }

    if (path === "save" && method === "GET") {
      await store.touchPlayer(player.id, { country: country(request) });
      const save = await store.getSave(player.id);
      return json({ rev: save.rev, save: save.data ? JSON.parse(save.data) : null, updated: save.updated ?? null, by: save.updatedBy ?? null });
    }

    if (path === "save" && method === "PUT") {
      if (!(await store.allow(`save:${player.id}`, 30, MINUTE))) return fail(429, "slow");
      const body = await readJson(request);
      const problem = checkSave(body.save);
      if (problem) return fail(400, problem);
      const data = JSON.stringify(body.save);
      if (data.length > MAX_SAVE_BYTES) return fail(413, "tooBig");
      const result = await store.putSave(player.id, { baseRev: Number(body.baseRev) || 0, data, summary: JSON.stringify(summarize(body.save)) });
      if (result.conflict) {
        return json({ error: "conflict", rev: result.rev, save: result.data ? JSON.parse(result.data) : null, by: result.updatedBy }, 409);
      }
      return json({ rev: result.rev });
    }
    return fail(404, "notFound");
  } catch (error) {
    if (error.status) return fail(error.status, error.message);
    console.error("cloud api", error);
    return fail(500, "server");
  }
}
