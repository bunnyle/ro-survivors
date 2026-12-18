// This listener is private to the reverse proxy. It has no database or admin key.
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {isIPv6} from "node:net";

const hosts = ["ro.philforge.com", "irons163.github.io", "unknown-ai-game.github.io"];
const redirect = "https://xaidating.com/auth/callback?client=ro-survivors";
const siteverify = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const upstream = "http://supabase-kong:8000/auth/v1/";
const minute = 60000;
const hash = text => createHash("sha256").update(text).digest("base64url");

// Group temporary IPv6 addresses from one network. Caddy replaces the header.
function network(ip) {
  if (!isIPv6(ip)) return ip;
  const addr = new URL("http://[" + ip + "]").hostname.slice(1, -1);
  const [left, right] = addr.split("::");
  const a = left ? left.split(":") : [];
  const b = right ? right.split(":") : [];
  return [...a, ...Array(8 - a.length - b.length).fill("0"), ...b].slice(0, 4).join(":");
}

export function limiter(now = Date.now, capacity = 20000) {
  const buckets = new Map();
  let sweep = 0;
  return (key, max, span = minute) => {
    const time = now();
    if (time >= sweep) {
      for (const [name, bucket] of buckets) if (time >= bucket.end) buckets.delete(name);
      sweep = time + 30000;
    }
    let bucket = buckets.get(key);
    if (!bucket || time >= bucket.end) {
      if (!bucket && buckets.size >= capacity) return 30;
      bucket = {end: time + span, used: 0};
      buckets.set(key, bucket);
    }
    if (++bucket.used > max) return Math.ceil((bucket.end - time) / 1000);
    return 0;
  };
}

const routes = {
  ro_cloud_commit: ["save", 48], ro_cloud_claim: ["lease", 36],
  ro_cloud_release: ["lease", 36], ro_cloud_handoff: ["handoff", 48],
  ro_find_friend: ["lookup", 24], ro_request_friend: ["invite", 10],
  ro_change_friend: ["change", 24], ro_friend_snapshot: ["list", 36],
  ro_friend_presence: ["presence", 48], ro_friend_packet: ["friend-packet", 100],
  ro_cloud_history: ["history", 30], ro_cloud_saves: ["read", 60],
  ro_player_profiles: ["profile", 36],
  ro_guild_war_pass: ["war-pass", 12], ro_redeem_guild_war_pass: ["war-check", 360],
  ro_guild_snapshot: ["guild-read", 120], ro_guild_action: ["guild-write", 60],
};

function reject(status, code, wait = 0) {
  throw Object.assign(new Error(code), {status, wait});
}

async function jsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const part of req) {
    if ((size += part.length) > 16384) reject(413, "body_too_large");
    chunks.push(part);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { reject(400, "invalid_json"); }
  if (!data || typeof data !== "object" || Array.isArray(data)) reject(400, "invalid_json");
  return data;
}

export function createGuard({key, secret, request = fetch, limit = limiter()}) {
  if (!key?.startsWith("sb_publishable_") || !secret) throw new Error("Missing game configuration");
  let pending = 0;
  function charge(...args) {
    const wait = limit(...args);
    if (wait) reject(429, "PT429", wait);
  }

  async function handle(req, res) {
    const ip = req.headers["x-ro-client-ip"];
    if (!ip) reject(403, "missing_proxy");
    const net = network(ip);
    const url = new URL(req.url, "http://guard");
    const origin = req.headers.origin;
    if (hosts.some(host => origin === "https://" + host)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Expose-Headers", "Retry-After, X-SB-Error-Code");
      res.setHeader("Vary", "Origin");
    }
    // Caddy forward_auth sends headers only. Saves and responses stream straight
    // between Caddy and Kong, including the existing JWT and RLS checks.
    if (req.method === "GET" && url.pathname === "/limit") {
      const name = req.headers["x-ro-path"]?.split("/").filter(Boolean).at(-1);
      const [group, max] = Object.hasOwn(routes, name) ? routes[name] : ["other", 36];
      charge("rest:" + net, 480);
      const token = req.headers.authorization;
      charge(group + ":" + (token ? hash(token) : net), max);
      res.writeHead(204).end();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    if (origin && !hosts.some(host => origin === "https://" + host)) reject(403, "invalid_origin");
    const path = url.pathname.match(/^\/auth\/v1\/(signup|resend|otp|token|verify|user)\/?$/)?.[1];
    if (!path || req.method !== (path === "user" ? "PUT" : "POST")) reject(400, "unsupported_request");
    const query = new URLSearchParams();
    const mail = ["signup", "resend", "otp"].includes(path);
    const grant = url.searchParams.get("grant_type");
    const refresh = path === "token" && grant === "refresh_token";
    const group = mail ? "mail" : refresh ? "refresh" : path;
    charge(group + ":" + net, mail ? 24 : refresh ? 120 : 30, mail ? 10 * minute : minute);
    if (pending >= 32) reject(503, "busy");
    pending++;
    try {
      const body = await jsonBody(req);
      const headers = {"content-type": "application/json", apikey: key, "x-forwarded-for": ip};
      const payload = {};
      if (req.headers["x-supabase-api-version"]) headers["x-supabase-api-version"] = req.headers["x-supabase-api-version"];
      if (path === "token") {
        if (!refresh && grant !== "password") reject(400, "unsupported_grant");
        query.set("grant_type", grant);
        if (refresh) payload.refresh_token = body.refresh_token;
      }
      if (path === "user") {
        if (!req.headers.authorization) reject(401, "missing_session");
        headers.authorization = req.headers.authorization;
      }
      if (path === "user" || path === "signup" || (path === "token" && !refresh)) {
        const pass = body.password;
        if (typeof pass !== "string" || [...pass].length < 8 || Buffer.byteLength(pass) > 72)
          reject(422, "weak_password");
        payload.password = pass;
      }
      if (path === "verify") {
        if (!["signup", "email"].includes(body.type) || typeof body.token !== "string" ||
            !/^[0-9]{6,10}$/.test(body.token)) reject(400, "invalid_verification");
        payload.token = body.token;
        payload.type = body.type;
      }
      if (!refresh && path !== "user") {
        if (typeof body.email !== "string" || body.email.length > 320 || !body.email.includes("@"))
          reject(400, "invalid_email");
        payload.email = body.email.trim();
      }
      if (mail) {
        const dest = url.searchParams.get("redirect_to");
        if (dest !== redirect && !(path === "otp" && dest === redirect + "-reset-password"))
          reject(400, "invalid_redirect");
        query.set("redirect_to", dest);
        if (path === "otp") payload.create_user = false;
        if (path === "resend") payload.type = "signup";
        if (body.code_challenge) {
          payload.code_challenge = body.code_challenge;
          payload.code_challenge_method = body.code_challenge_method;
        }
        const response = body.gotrue_meta_security?.captcha_token;
        if (typeof response !== "string" || !response || response.length > 2048) reject(403, "captcha_failed");
        const result = await request(siteverify, {
          method: "POST", body: new URLSearchParams({secret, response, remoteip: ip}),
          signal: AbortSignal.timeout(4000), redirect: "error",
        });
        if (!result.ok) reject(503, "captcha_unavailable");
        const proof = await result.json();
        if (proof.success !== true || !hosts.includes(proof.hostname) || proof.action !== path ||
            (origin && origin !== "https://" + proof.hostname)) reject(403, "captcha_failed");
      }
      if (payload.email) {
        const id = hash(payload.email.toLowerCase());
        charge(group + ":email:" + id, mail ? 5 : path === "verify" ? 8 : 12, mail ? 15 * minute : minute);
      }
      const result = await request(upstream + path + (query.size ? "?" + query : ""), {
        method: req.method, headers, body: JSON.stringify(payload), redirect: "error",
        signal: AbortSignal.timeout(9500),
      });
      for (const field of ["content-type", "x-sb-error-code", "retry-after", "x-supabase-api-version"]) {
        const value = result.headers.get(field);
        if (value) res.setHeader(field, value);
      }
      const bytes = Buffer.from(await result.arrayBuffer());
      res.writeHead(result.status).end(bytes);
    } finally { pending--; }
  }
  return createServer({requestTimeout: 15000, headersTimeout: 10000}, (req, res) => {
    handle(req, res).catch(error => {
      const code = error.status ? error.message : "guard_unavailable";
      if (error.wait) res.setHeader("Retry-After", error.wait);
      res.writeHead(error.status || 503, {"Content-Type": "application/json", "X-SB-Error-Code": code});
      res.end(JSON.stringify({code, error_code: code, message: code, msg: code}));
    });
  });
}

if (import.meta.main) {
  createGuard({key: process.env.GAME_KEY, secret: process.env.TURNSTILE_SECRET}).listen(8791);
}
