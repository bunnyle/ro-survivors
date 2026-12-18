// Only exchange data-channel ICE credentials, the SHA-256 fingerprint and
// bounded UDP candidates. Never apply pasted SDP or decompress input.
const ascii = new TextEncoder();
const read = new TextDecoder("utf-8", { fatal: true });
const digest = async bytes => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 4);
const hex = bytes => [...bytes].map(v => v.toString(16).padStart(2, "0")).join(":").toUpperCase();
const kinds = ["host", "srflx"];
const requireCode = ok => { if (!ok) throw Error("連線碼無效，請重新複製完整的 RO3 直連碼。"); };
const credential = s => /^[a-zA-Z0-9+/]{4,64}$/.test(s);
function address(s) {
  if (/^[a-f0-9-]{36}\.local$/i.test(s)) return true;
  if (/^[a-f0-9:]{3,39}$/i.test(s) && s.includes(":")) {
    try { return !!new URL("https://[" + s + "]/").hostname; } catch { return false; }
  }
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split(".").every(n => Number(n) <= 255);
}

export async function encode(sdp, replyTo = null) {
  const rows = sdp.split(/\r?\n/);
  const get = tag => rows.find(line => line.startsWith(tag))?.slice(tag.length) ?? "";
  const user = get("a=ice-ufrag:"), password = get("a=ice-pwd:");
  const fp = get("a=fingerprint:sha-256 ");
  const setup = ["actpass", "active", "passive"].indexOf(get("a=setup:"));
  requireCode(credential(user) && credential(password) && password.length >= 22 &&
    /^([\da-f]{2}:){31}[\da-f]{2}$/i.test(fp) && setup >= 0 && !!replyTo === (setup !== 0));
  const bytes = [setup, ...(replyTo ?? []), user.length, ...ascii.encode(user),
    password.length, ...ascii.encode(password), ...fp.split(":").map(x => parseInt(x,16))];
  let count = 0;
  for (const row of rows) {
    if (!row.startsWith("a=candidate:")) continue;
    const [, component, proto,, host, port,, kind] = row.split(" ");
    const type = kinds.indexOf(kind);
    if (component !== "1" || proto.toLowerCase() !== "udp" || type < 0 ||
        !address(host) || !(+port > 0 && +port <= 65535)) continue;
    const ipv4 = /^\d+\./.test(host);
    const ip = ipv4 ? host.split(".").map(Number) : ascii.encode(host);
    bytes.push(type, +port >> 8, +port & 255, ipv4 ? 0 : ip.length, ...ip);
    if (++count >= 12) break;
  }
  if (!count) throw Error("找不到可用的直連位址，請換個網路再試。");
  const tag = await digest(Uint8Array.from(bytes));
  const base64 = btoa(String.fromCharCode(...bytes, ...tag)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return { code: "RO3-" + base64, tag };
}

export async function decode(code, replyTo = null) {
  const value = code.trim();
  requireCode(/^RO3-[a-zA-Z0-9_-]{80,1500}$/.test(value));
  const raw = Uint8Array.from(atob(value.slice(4).replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
  const bytes = raw.slice(0,-4), tag = await digest(bytes);
  requireCode(hex(tag) === hex(raw.slice(-4)));
  let i = 0;
  function take(n) {
    requireCode(Number.isInteger(n) && i + n <= bytes.length);
    const part = bytes.subarray(i,i+n);
    i += n;
    return part;
  }
  const setup = bytes[i++];
  requireCode(setup < 3 && !!replyTo === (setup !== 0));
  if (replyTo) requireCode(hex(take(4)) === hex(replyTo));
  const u = read.decode(take(bytes[i++])), pwd = read.decode(take(bytes[i++]));
  requireCode(credential(u) && credential(pwd) && pwd.length >= 22);
  const fp = hex(take(32));
  const candidates = [];
  while (i < bytes.length) {
    const [type, hi, lo, size] = take(4), port = hi * 256 + lo;
    const host = size ? read.decode(take(size)) : take(4).join(".");
    requireCode(type < kinds.length && port > 0 && address(host) && candidates.length < 12);
    const n = candidates.length + 1, priority = [126,100][type] * 2**24 + (65535 - n)*256 + 255;
    candidates.push("a=candidate:" + n + " 1 udp " + priority + " " + host + " " + port + " typ " + kinds[type]);
  }
  requireCode(candidates.length > 0);
  const sdp = [
    "v=0", "o=- 738152593 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "a=group:BUNDLE 0",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 0.0.0.0",
    "a=ice-ufrag:" + u, "a=ice-pwd:" + pwd, "a=fingerprint:sha-256 " + fp,
    "a=setup:" + ["actpass","active","passive"][setup], "a=mid:0",
    "a=sctp-port:5000", "a=max-message-size:262144", ...candidates, "a=end-of-candidates", "",
  ].join("\r\n");
  return { tag, description: { type: replyTo ? "answer" : "offer", sdp } };
}
