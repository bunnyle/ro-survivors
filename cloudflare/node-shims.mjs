// Small stand-ins for node:http and the ws package, so the upstream
// server/party-server.mjs runs unchanged inside a Cloudflare Durable Object.
// wrangler.jsonc aliases "node:http" and "ws" to this file. Only the parts the
// party server uses are implemented.
import { EventEmitter } from "node:events";
import { Buffer } from "node:buffer";

// With nodejs_compat (compatibility date 2026), setTimeout returns Node-style
// timers with unref(), which the party server calls.
const later = fn => setTimeout(fn, 0);

// ---- ws ----
export class WebSocket extends EventEmitter {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  constructor(socket) {
    super();
    this.socket = socket; this.readyState = WebSocket.OPEN; this.bufferedAmount = 0; this.closed = false;
    socket.addEventListener("message", event => {
      if (this.readyState !== WebSocket.OPEN) return;
      const binary = typeof event.data !== "string";
      this.emit("message", binary ? Buffer.from(event.data) : Buffer.from(event.data, "utf8"), binary);
    });
    socket.addEventListener("close", event => this.finish(event.code, event.reason));
    socket.addEventListener("error", () => { this.emit("error", new Error("socket error")); this.finish(1006, ""); });
  }
  finish(code, reason) {
    if (this.closed) return;
    this.closed = true; this.readyState = WebSocket.CLOSED;
    later(() => this.emit("close", code, Buffer.from(String(reason ?? ""))));
  }
  send(data) {
    if (this.readyState !== WebSocket.OPEN) return;
    try { this.socket.send(data); } catch { this.finish(1006, ""); }
  }
  close(code = 1000, reason = "") {
    if (this.readyState !== WebSocket.OPEN) return;
    this.readyState = WebSocket.CLOSING;
    try { this.socket.close(code, String(reason).slice(0, 120)); } catch {}
    this.finish(code, reason);
  }
  terminate() { this.close(1001, "terminated"); }
  // The browser answers protocol pings itself; Workers cannot send one, so an
  // open socket counts as answered. Cloudflare reports dropped connections.
  ping() { if (this.readyState === WebSocket.OPEN) later(() => this.emit("pong")); }
}

export class WebSocketServer extends EventEmitter {
  constructor() { super(); this.clients = new Set(); }
  handleUpgrade(request, socket, head, callback) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const ws = new WebSocket(server);
    this.clients.add(ws);
    ws.on("close", () => this.clients.delete(ws));
    socket._response = new Response(null, { status: 101, webSocket: client });
    callback(ws);
  }
  close(callback) { callback?.(); }
}

// ---- node:http ----
class Server extends EventEmitter {
  constructor(handler) { super(); if (handler) this.on("request", handler); }
  listen(port, host, callback) { later(() => callback?.()); return this; }
  address() { return { port: 0 }; }
  close(callback) { callback?.(); }
  // Turn a Workers Request into the Node-style calls the party server makes.
  async handle(request) {
    const url = new URL(request.url);
    const headers = Object.fromEntries(request.headers);
    const remoteAddress = request.headers.get("cf-connecting-ip") ?? "0.0.0.0";
    if ((request.headers.get("upgrade") ?? "").toLowerCase() === "websocket") {
      const incoming = { method: request.method, url: url.pathname + url.search, headers, socket: { remoteAddress } };
      let refused = 0;
      const socket = { _response: null, write(text) { refused = Number(/^HTTP\/1\.1 (\d{3})/.exec(text)?.[1] ?? 400); }, destroy() {} };
      this.emit("upgrade", incoming, socket, null);
      return socket._response ?? new Response(null, { status: refused || 400 });
    }
    const body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
    const incoming = {
      method: request.method, url: url.pathname + url.search, headers, socket: { remoteAddress },
      async *[Symbol.asyncIterator]() { if (body?.length) yield body; },
    };
    return await new Promise(resolve => {
      const outgoing = { status: 200, headers: new Headers() };
      const response = {
        setHeader(name, value) { outgoing.headers.set(name, String(value)); },
        writeHead(status, extra = {}) { outgoing.status = status; for (const [k, v] of Object.entries(extra)) outgoing.headers.set(k, String(v)); return response; },
        end(text) { resolve(new Response([101, 204, 304].includes(outgoing.status) ? null : text ?? null, { status: outgoing.status, headers: outgoing.headers })); },
      };
      Promise.resolve(this.listeners("request")[0]?.(incoming, response)).catch(() => resolve(new Response(null, { status: 500 })));
    });
  }
}
export function createServer(handler) { return new Server(handler); }

// Both `import http from "node:http"` and `import ws from "ws"` get this.
export default { WebSocket, WebSocketServer, createServer };
