// Password hashing, tokens and signed GM cookies (Web Crypto only).
const enc = new TextEncoder();
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
export const randomHex = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));

export async function sha256(text) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

// PBKDF2-SHA256, 100k rounds (the Workers maximum).
export async function hashPassword(password, salt = randomHex(16)) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return { passHash: hex(bits), salt };
}

export function sameText(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}

export async function signValue(secret, value) {
  return `${value}.${await hmac(secret, value)}`;
}

export async function readSigned(secret, signed) {
  const at = String(signed ?? "").lastIndexOf(".");
  if (at < 1) return null;
  const value = signed.slice(0, at);
  return sameText(await hmac(secret, value), signed.slice(at + 1)) ? value : null;
}
