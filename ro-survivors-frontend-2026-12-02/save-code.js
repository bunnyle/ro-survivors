// One-piece codes use the original ROS1 / ROS1Z format. New multipart codes
// carry the gzip CRC in each header to detect mixed sets, not to authenticate them.
export const maxFileBytes = 16 * 1024 * 1024;
const maxCompressed = maxFileBytes + 65536;
const maxBody = Math.ceil(maxCompressed * 4 / 3);
const maxParts = 12000;
export const maxCodeLength = maxBody + maxParts * 48;
const firstChar = 0x4e00;
const invalid = () => new Error("Invalid save code");

function base64url(bytes) {
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 32768) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  }
  return btoa(chunks.join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64url(body) {
  if (!/^[A-Za-z0-9_-]+$/.test(body)) throw invalid();
  const data = atob(body.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
  if (base64url(bytes) !== body) throw invalid();
  return bytes;
}

// ROS1Z stores the byte length in two 14-bit characters, then packs bits
// most significant first. Only the last character can have zero padding.
function denseCode(bytes) {
  const out = new Uint16Array(2 + Math.ceil(bytes.length * 8 / 14));
  out[0] = firstChar + (bytes.length >>> 14);
  out[1] = firstChar + (bytes.length & 16383);
  let acc = 0, bits = 0, index = 2;
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    if (bits >= 14) {
      bits -= 14;
      out[index++] = firstChar + ((acc >>> bits) & 16383);
    }
  }
  if (bits) out[index] = firstChar + ((acc << (14 - bits)) & 16383);
  const chunks = [];
  for (let i = 0; i < out.length; i += 32768) {
    chunks.push(String.fromCharCode(...out.subarray(i, i + 32768)));
  }
  return chunks.join("");
}

function fromDense(body) {
  if (body.length < 3 || /[^\u4e00-\u8dff]/.test(body)) throw invalid();
  const size = (body.charCodeAt(0) - firstChar) * 16384 + body.charCodeAt(1) - firstChar;
  if (size > maxCompressed || body.length !== 2 + Math.ceil(size * 8 / 14)) throw invalid();
  const bytes = new Uint8Array(size);
  let acc = 0, bits = 0, index = 0;
  for (let i = 2; i < body.length; i++) {
    acc = (acc << 14) | (body.charCodeAt(i) - firstChar);
    bits += 14;
    while (bits >= 8 && index < size) {
      bits -= 8;
      bytes[index++] = acc >>> bits;
    }
  }
  if (acc & ((1 << bits) - 1)) throw invalid();
  return bytes;
}

function checksum(bytes) {
  if (bytes.length < 18) throw invalid();
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(bytes.length - 8, true).toString(16).padStart(8, "0");
}

export async function compressSave(text) {
  const blob = new Blob([text]);
  if (blob.size > maxFileBytes) throw invalid();
  const stream = blob.stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  if (bytes.length > maxCompressed) throw invalid();
  return bytes;
}

export function encodeSaveCodes(bytes, dense = false, limit = 0) {
  const prefix = dense ? "ROS1Z" : "ROS1";
  const body = dense ? denseCode(bytes) : base64url(bytes);
  if (!limit || body.length + prefix.length + 1 <= limit) return [prefix + "-" + body];
  const group = checksum(bytes);
  const header = (i, n) => prefix + "~" + i + "/" + n + "@" + group + "-";
  const size = limit - header(maxParts, maxParts).length;
  if (size < 1) throw invalid();
  const count = Math.ceil(body.length / size);
  if (count > maxParts) throw invalid();
  return Array.from({length: count}, (_, i) => header(i + 1, count) + body.slice(i * size, (i + 1) * size));
}

export async function decodeSaveCode(input) {
  if (input.length > maxCodeLength) throw invalid();
  const parts = new Map();
  let dense, total, group, length = 0;
  for (const [token] of input.matchAll(/\S+/gu)) {
    const match = /^ROS1(Z?)(?:~([1-9]\d{0,4})\/([1-9]\d{0,4})(?:@([a-f0-9]{8}))?)?-(.+)$/u.exec(token);
    if (!match) throw invalid();
    const [, flag, number, count, tag, body] = match;
    const index = Number(number ?? 1), n = Number(count ?? 1);
    length += body.length;
    if (n > maxParts || index > n || parts.has(index) || length > maxBody) throw invalid();
    if (parts.size && (dense !== !!flag || total !== n || group !== tag)) throw invalid();
    dense = !!flag;
    total = n;
    group = tag;
    parts.set(index, body);
  }
  if (!parts.size) throw invalid();
  if (parts.size !== total) {
    const error = invalid();
    error.missing = [];
    for (let i = 1; i <= total && error.missing.length < 10; i++) {
      if (!parts.has(i)) error.missing.push(i);
    }
    throw error;
  }
  const body = Array.from({length: total}, (_, i) => parts.get(i + 1)).join("");
  const bytes = dense ? fromDense(body) : fromBase64url(body);
  if (bytes.length > maxCompressed || (group && checksum(bytes) !== group)) throw invalid();
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxFileBytes) {
      await reader.cancel();
      throw invalid();
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", {fatal: true}).decode(await new Blob(chunks).arrayBuffer());
}
