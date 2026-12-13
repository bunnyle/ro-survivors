// Player accounts and cloud saves, at /cloud/api/*.
import { openStore } from "./store.mjs";
import { hashPassword, randomHex, sameText, sha256 } from "./crypto.mjs";
import { gmFlags, handleInGameGm } from "./ingame-gm.mjs";
import { checkSuspicious } from "./save-check.mjs";
import { MAX_SAVE_BYTES, checkSave, cleanName, cleanPassword, clientIp, country, fail, json, readJson, summarize, today } from "./common.mjs";

const SESSION_MS = 90 * 864e5;
const MINUTE = 60e3;
const WEEK = 7 * 864e5;
const TICKET_MS = 15 * MINUTE;
const RECOVER_TRIES = 5;   // wrong answers per account per week
const FEEDBACK_KINDS = new Set(["bug", "idea", "account", "other"]);
const FEEDBACK_MAX = 2000;

// The opening screen's five security questions: each answer is one of the
// game's listed options. Only a salted PBKDF2 hash of all five is stored.
function cleanAnswers(raw) {
  if (!Array.isArray(raw) || raw.length !== 5) return null;
  const answers = raw.map(a => String(a ?? "").normalize("NFKC").trim().toLowerCase());
  return answers.every(a => a && a.length <= 64) ? answers : null;
}
const hashAnswers = (answers, salt) => hashPassword(answers.join("\u001f"), salt);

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
        let recovery = {};
        if (body.answers !== undefined) {
          const answers = cleanAnswers(body.answers);
          if (!answers) return fail(400, "badAnswers");
          const h = await hashAnswers(answers);
          recovery = { recovery: "set", recoveryHash: h.passHash, recoverySalt: h.salt };
        } else if (body.declined) {
          recovery = { recovery: "declined" };
        }
        const created = await store.createPlayer({ ...name, ...hashed, ...recovery, country: country(request) });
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

    // Forgotten password, step 1: all five answers right gives a one-time ticket.
    if (path === "recover/check" && method === "POST") {
      if (!(await store.allow(`recover:${ip}`, 10, 60 * MINUTE))) return fail(429, "slow");
      const body = await readJson(request, 4096);
      const name = cleanName(body.name);
      const answers = cleanAnswers(body.answers);
      if (!name || !answers) return fail(400, "badAnswers");
      const player = await store.findPlayer(name.nameKey);
      // Same answer for unknown names and accounts without questions, and the same work.
      const key = `recover-account:${player?.id ?? name.nameKey}`;
      const check = await hashAnswers(answers, player?.recoverySalt || "x".repeat(32));
      const right = player?.recovery === "set" && sameText(check.passHash, player.recoveryHash);
      if (!right || player.banned) {
        const allowed = await store.allow(key, RECOVER_TRIES, WEEK);
        const left = allowed ? Math.max(0, RECOVER_TRIES - (await store.countLimit(key))) : 0;
        return fail(401, "wrongAnswers", { left });
      }
      if (!(await store.underLimit(key, RECOVER_TRIES))) return fail(401, "wrongAnswers", { left: 0 });
      const ticket = randomHex(32);
      await store.createTicket(await sha256(ticket), player.id, TICKET_MS);
      return json({ ticket });
    }

    // Step 2: a new password with that ticket; signs out every other device.
    if (path === "recover" && method === "POST") {
      if (!(await store.allow(`recover-set:${ip}`, 10, 60 * MINUTE))) return fail(429, "slow");
      const body = await readJson(request, 4096);
      const password = cleanPassword(body.password);
      if (!password) return fail(400, "badPassword");
      const ticket = String(body.ticket ?? "");
      const id = /^[0-9a-f]{64}$/.test(ticket) ? await store.useTicket(await sha256(ticket)) : null;
      if (!id) return fail(401, "ticket");
      const player = await store.findPlayerById(id);
      if (!player) return fail(401, "ticket");
      if (player.banned) return fail(403, "banned");
      const hashed = await hashPassword(password);
      await store.setPassword(id, hashed.passHash, hashed.salt);
      await store.log("password-recovered", id, "security questions");
      await store.touchPlayer(id, { country: country(request), login: true });
      return json({ token: await startSession(store, player), name: player.name });
    }

    // In-game feedback (feedback.js). Guests may send it too; a signed-in
    // player's account name is kept with it. Read in /gm under 意見回饋.
    if (path === "feedback" && method === "POST") {
      if (!(await store.allow(`feedback:${ip}`, 5, 60 * MINUTE))) return fail(429, "slow");
      if (!(await store.allow("feedback:all", 300, 60 * MINUTE))) return fail(429, "slow");
      const body = await readJson(request, 16384);
      const text = String(body.text ?? "").normalize("NFC").replace(/\r\n?/g, "\n").trim();
      if (text.length < 5) return fail(400, "short");
      if (text.length > FEEDBACK_MAX) return fail(400, "long");
      const { player: who } = await session(request, store);
      await store.addFeedback({
        playerId: who?.id ?? null,
        name: who?.name ?? "",
        category: FEEDBACK_KINDS.has(body.category) ? body.category : "other",
        text,
        country: country(request),
        lang: String(body.lang ?? "").slice(0, 12),
        device: ["desktop", "mobile", "app"].includes(body.device) ? body.device : "other",
        version: String(body.version ?? "").replace(/[^\w.\-]/g, "").slice(0, 40),
      });
      return json({ ok: true });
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
      const before = await store.getSave(player.id);
      const result = await store.putSave(player.id, { baseRev: Number(body.baseRev) || 0, data, summary: JSON.stringify(summarize(body.save)) });
      if (result.conflict) {
        return json({ error: "conflict", rev: result.rev, save: result.data ? JSON.parse(result.data) : null, by: result.updatedBy }, 409);
      }
      // Never refuses the save: anything odd is only listed in /gm (save-check.mjs).
      try {
        const reasons = checkSuspicious(body.save, before.data ? JSON.parse(before.data) : null);
        if (reasons.length) await store.addFlag(player.id, result.rev, reasons);
      } catch (error) { console.error("save check", error); }
      return json({ rev: result.rev });
    }
    return fail(404, "notFound");
  } catch (error) {
    if (error.status) return fail(error.status, error.message);
    console.error("cloud api", error);
    return fail(500, "server");
  }
}
