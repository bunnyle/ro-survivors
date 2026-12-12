// Cloudflare Worker for RO Survivors: serves the game from static assets and
// runs the upstream party (multiplayer) room server in a Durable Object at /party/.
import "./node-shims.mjs";
import { DurableObject } from "cloudflare:workers";
import { createPartyServer } from "../server/party-server.mjs";
import { handleCloudApi } from "./cloud/api.mjs";
import { handleGm } from "./cloud/gm.mjs";
import { openStore } from "./cloud/store.mjs";
export { GameStore } from "./cloud/store-do.mjs";

const PREFIX = "/party";
// Same-site requests are tagged with this origin before they reach the room
// server, so the game works on workers.dev and on any custom domain without
// listing them. Browsers never send this origin themselves.
const SELF_ORIGIN = "https://self.invalid";

export class PartyRooms extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const extra = String(env.ALLOWED_ORIGINS ?? "").split(",").map(origin => origin.trim()).filter(Boolean);
    this.app = createPartyServer({
      origins: [SELF_ORIGIN, ...extra],
      allowLocal: false,
      maxRooms: Number(env.MAX_ROOMS ?? 32),
      log: message => console.log(message),
    });
  }
  fetch(request) { return this.app.server.handle(request); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const partyOn = String(env.PARTY_ENABLED ?? "true") !== "false";
    // The game reads its party server address from this file. Point it at this
    // same site, so the upstream file never needs editing (Auto Sync stays clean).
    if (url.pathname === "/standalone-party-config.json" && partyOn) {
      return Response.json({ enabled: true, serverUrl: `${url.origin}${PREFIX}/` }, { headers: { "cache-control": "no-cache" } });
    }
    if (partyOn && (url.pathname === PREFIX || url.pathname.startsWith(`${PREFIX}/`))) {
      const inner = new URL(request.url);
      inner.pathname = url.pathname.slice(PREFIX.length) || "/";
      const headers = new Headers(request.headers);
      if (headers.get("origin") === url.origin) headers.set("origin", SELF_ORIGIN);
      const stub = env.PARTY.get(env.PARTY.idFromName("party-v2"));
      return stub.fetch(new Request(inner, { method: request.method, headers, body: request.body }));
    }
    // Player accounts and cloud saves.
    if (url.pathname.startsWith("/cloud/api/")) {
      return handleCloudApi(request, env, url.pathname.slice("/cloud/api/".length));
    }
    // GM backend (needs the ADMIN_KEY secret).
    if (url.pathname === "/gm" || url.pathname.startsWith("/gm/")) {
      return handleGm(request, env, url.pathname.slice("/gm".length));
    }
    // The game polls this for maintenance and news banners; the GM can set one.
    if (url.pathname === "/status.json") {
      try {
        const announcement = await openStore(env).getSetting("announcement");
        if (announcement) return Response.json(announcement, { headers: { "cache-control": "no-store" } });
      } catch (error) {
        console.error("status", error);
      }
    }
    // Cloudflare answers /index.html (and any /page.html) with a redirect to /
    // (/page). The game's service worker caches index.html, and Safari refuses a
    // page whose cached copy came from a redirect. Serve these files directly.
    if (url.pathname.endsWith(".html")) {
      const canonical = new URL(request.url);
      canonical.pathname = url.pathname.endsWith("/index.html") ? url.pathname.slice(0, -"index.html".length) : url.pathname.slice(0, -".html".length);
      const response = await env.ASSETS.fetch(new Request(canonical, request));
      if (response.status === 200) return new Response(response.body, { status: 200, headers: response.headers });
      if (response.status !== 404) return response;
    }
    return env.ASSETS.fetch(request);
  },
};
