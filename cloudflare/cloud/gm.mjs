// GM backend at /gm. Only someone who knows the ADMIN_KEY secret can get in.
import { openStore } from "./store.mjs";
import { hashPassword, readSigned, sameText, signValue } from "./crypto.mjs";
import { MAX_SAVE_BYTES, checkSave, cleanName, cleanPassword, clientIp, fail, json, readJson, summarize, today } from "./common.mjs";
import GM_PAGE from "./gm-page.html";

const COOKIE = "ro_gm";
const GM_SESSION_MS = 12 * 3600e3;
const STATES = new Set(["ok", "info", "warn", "maintenance"]);

function cookie(request, name) {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

async function signedIn(request, key) {
  const value = await readSigned(key, cookie(request, COOKIE));
  return !!value && Number(value) > Date.now();
}

const page = () => new Response(GM_PAGE, {
  headers: {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  },
});

export async function handleGm(request, env, path) {
  const key = String(env.ADMIN_KEY ?? "");
  if (path === "" || path === "/") {
    if (key.length < 12) {
      return new Response("GM backend is off: set the ADMIN_KEY secret (at least 12 characters) for this Worker in the Cloudflare dashboard.",
        { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    return page();
  }
  if (key.length < 12) return fail(503, "noKey");
  const store = openStore(env);
  const api = path.replace(/^\/api\//, "");
  const method = request.method;
  // A custom header makes cross-site form posts impossible (plus SameSite=Strict).
  if (method !== "GET" && request.headers.get("x-gm") !== "1") return fail(403, "csrf");

  try {
    if (api === "login" && method === "POST") {
      if (!(await store.allow(`gm-login:${clientIp(request)}`, 5, 15 * 60e3))) return fail(429, "slow");
      const body = await readJson(request, 4096);
      if (!sameText(body.key ?? "", key)) {
        await store.log("login-failed", null, clientIp(request));
        return fail(401, "wrong");
      }
      await store.log("login", null, clientIp(request));
      const value = await signValue(key, String(Date.now() + GM_SESSION_MS));
      return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=${value}; Path=/gm; HttpOnly; Secure; SameSite=Strict; Max-Age=${GM_SESSION_MS / 1000}` });
    }
    if (!(await signedIn(request, key))) return fail(401, "login");
    if (api === "logout" && method === "POST") {
      return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/gm; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
    }

    if (api === "overview" && method === "GET") {
      const from = today(Date.now() - 29 * 864e5);
      let party = null;
      try {
        const res = await env.PARTY.get(env.PARTY.idFromName("party-v2")).fetch("https://party.internal/health");
        party = await res.json();
      } catch {}
      return json({
        stats: await store.stats(),
        visits: await store.visitsReport(from),
        announcement: (await store.getSetting("announcement")) ?? { state: "ok", message: "" },
        registrationClosed: !!(await store.getSetting("registrationClosed")),
        party,
        today: today(),
      });
    }

    if (api === "players" && method === "GET") {
      const url = new URL(request.url);
      return json(await store.listPlayers({
        q: url.searchParams.get("q") ?? "",
        sort: url.searchParams.get("sort") ?? "last_seen",
        offset: Math.max(0, Number(url.searchParams.get("offset")) || 0),
        limit: 50,
      }));
    }

    if (api === "announcement" && method === "POST") {
      const body = await readJson(request, 8192);
      const state = STATES.has(body.state) ? body.state : "ok";
      const message = String(body.message ?? "").slice(0, 500);
      const value = state === "ok" && !message ? null : { state, message, at: Date.now() };
      await store.setSetting("announcement", value);
      await store.log("announcement", null, value ? `${state}: ${message}` : "cleared");
      return json({ ok: true });
    }

    if (api === "registration" && method === "POST") {
      const body = await readJson(request, 1024);
      await store.setSetting("registrationClosed", body.open ? null : true);
      await store.log(body.open ? "registration-open" : "registration-closed");
      return json({ ok: true });
    }

    if (api === "log" && method === "GET") return json(await store.listLog(200));

    // Saves the save checks found odd (save-check.mjs); cleared per player.
    if (api === "flags" && method === "GET") {
      const all = new URL(request.url).searchParams.get("all") === "1";
      return json(await store.listFlags({ open: !all, limit: 200 }));
    }

    if (api === "feedback" && method === "GET") {
      const url = new URL(request.url);
      return json(await store.listFeedback({
        unread: url.searchParams.get("unread") === "1",
        offset: Math.max(0, Number(url.searchParams.get("offset")) || 0),
        limit: 50,
      }));
    }
    const fb = /^feedback\/(\d+)\/(read|delete)$/.exec(api);
    if (fb && method === "POST") {
      const id = Number(fb[1]);
      if (fb[2] === "read") {
        const body = await readJson(request, 1024);
        await store.setFeedbackRead(id, body.read !== false);
      } else {
        await store.deleteFeedback(id);
        await store.log("feedback-delete", null, `#${id}`);
      }
      return json({ ok: true });
    }

    if (api === "export" && method === "GET") {
      await store.log("export");
      return json(await store.exportAll(), 200, { "content-disposition": `attachment; filename="ro-survivors-cloud-${today()}.json"` });
    }

    const match = /^player\/(\d+)(?:\/([a-z]+))?$/.exec(api);
    if (match) {
      const id = Number(match[1]);
      const action = match[2] ?? "";
      const player = await store.getPlayer(id);
      if (!player) return fail(404, "notFound");
      if (!action && method === "GET") return json(player);

      if (action === "save" && method === "GET") {
        const rev = Number(new URL(request.url).searchParams.get("rev")) || 0;
        const save = rev ? await store.getSaveVersion(id, rev) : await store.getSave(id);
        if (!save?.data) return fail(404, "noSave");
        return new Response(save.data, { headers: {
          "content-type": "application/json", "cache-control": "no-store",
          "content-disposition": `attachment; filename="ro-survivors-${player.name}-rev${save.rev}.json"`,
        } });
      }

      if (action === "save" && method === "PUT") {
        const body = await readJson(request);
        const problem = checkSave(body.save);
        if (problem) return fail(400, problem);
        const data = JSON.stringify(body.save);
        if (data.length > MAX_SAVE_BYTES) return fail(413, "tooBig");
        const result = await store.putSave(id, { data, summary: JSON.stringify(summarize(body.save)), by: "gm", force: true });
        await store.log("save-edit", id, `rev ${result.rev}`);
        return json(result);
      }

      if (action === "restore" && method === "POST") {
        const body = await readJson(request, 1024);
        const old = await store.getSaveVersion(id, Number(body.rev));
        if (!old) return fail(404, "noSave");
        const result = await store.putSave(id, { data: old.data, summary: JSON.stringify(summarize(JSON.parse(old.data))), by: "gm", force: true });
        await store.log("save-restore", id, `rev ${old.rev} -> ${result.rev}`);
        return json(result);
      }

      if (action === "ban" && method === "POST") {
        const body = await readJson(request, 4096);
        const reason = String(body.reason ?? "").slice(0, 200);
        await store.setBanned(id, !!body.banned, reason);
        await store.log(body.banned ? "ban" : "unban", id, reason);
        return json({ ok: true });
      }

      if (action === "flags" && method === "POST") {
        const n = await store.clearFlags(id);
        await store.log("flags-clear", id, `${n}`);
        return json({ ok: true, cleared: n });
      }

      if (action === "gm" && method === "POST") {
        const body = await readJson(request, 1024);
        await store.setGm(id, !!body.gm);
        await store.log(body.gm ? "gm-on" : "gm-off", id);
        return json({ ok: true });
      }

      if (action === "password" && method === "POST") {
        const body = await readJson(request, 4096);
        const password = cleanPassword(body.password);
        if (!password) return fail(400, "badPassword");
        const hashed = await hashPassword(password);
        await store.setPassword(id, hashed.passHash, hashed.salt);
        await store.log("password-reset", id);
        return json({ ok: true });
      }

      if (action === "rename" && method === "POST") {
        const body = await readJson(request, 4096);
        const name = cleanName(body.name);
        if (!name) return fail(400, "badName");
        const result = await store.renamePlayer(id, name.name, name.nameKey);
        if (result.error) return fail(409, result.error);
        await store.log("rename", id, `${player.name} -> ${name.name}`);
        return json({ ok: true });
      }

      if (action === "delete" && method === "POST") {
        const body = await readJson(request, 4096);
        if (body.confirm !== player.name) return fail(400, "confirm");
        await store.deletePlayer(id);
        await store.log("delete", null, `${player.name} (#${id})`);
        return json({ ok: true });
      }
    }
    return fail(404, "notFound");
  } catch (error) {
    if (error.status) return fail(error.status, error.message);
    console.error("gm", error);
    return fail(500, "server");
  }
}
