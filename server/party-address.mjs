import { readFileSync } from "node:fs";
import { isIP, SocketAddress } from "node:net";

function address(value) {
  if (typeof value !== "string" || value.includes("%")) return null;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return null;
  // Give IPv4-mapped addresses and alternate IPv6 spellings one limit each.
  return new SocketAddress({ address: value, family: "ipv6" }).address.replace(/^::ffff:(?=\d+\.)/, "");
}

// Host Caddy reaches the loopback-published container port via the Docker
// bridge. Its gateway differs between Compose projects (including v1/v2).
export function dockerGateway(routes) {
  for (const line of routes.split("\n")) {
    const [, destination, gateway] = line.trim().split(/\s+/);
    if (destination === "00000000" && /^[\da-f]{8}$/i.test(gateway) && gateway !== "00000000")
      return Array.from(Buffer.from(gateway, "hex").reverse()).join(".");
  }
  return null;
}

export function partyClientAddress(trustedProxies = [], log = () => {}) {
  const trusted = new Set();
  for (const peer of trustedProxies) {
    if (peer === "docker-gateway") {
      let gateway;
      try { gateway = dockerGateway(readFileSync("/proc/net/route", "utf8")); } catch {}
      if (gateway) trusted.add(gateway);
      else log("No Docker gateway found. Set PARTY_TRUSTED_PROXIES to the exact Caddy peer IP.");
    } else {
      const ip = address(peer);
      if (!ip) throw new Error("Invalid IP in PARTY_TRUSTED_PROXIES");
      trusted.add(ip);
    }
  }
  return request => {
    const peer = address(request.socket.remoteAddress);
    if (!trusted.has(peer)) return peer;
    // One Caddy hop. Never walk left into client-supplied addresses.
    const forwarded = request.headers["x-forwarded-for"];
    return address(forwarded?.split(",").at(-1).trim()) ?? peer;
  };
}
