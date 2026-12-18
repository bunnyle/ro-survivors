import { spawn } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import assert from "node:assert/strict";

function get(url, headers) {
  return new Promise((resolve, reject) => {
    request(url, { headers, agent: false }, async response => {
      const chunks = [];
      for await (const data of response) chunks.push(data);
      resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) });
    }).on("error", reject).end();
  });
}

test("local server negotiates gzip, preserves response bytes and revalidates compressed text", async t => {
  const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], {
    cwd: new URL("../", import.meta.url), stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => server.kill());
  const [line] = await once(server.stdout, "data", { signal: AbortSignal.timeout(10000) });
  const root = line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  const url = root + "assets/manifest.json";
  const plain = await get(url, { "Accept-Encoding": "gzip;q=0" });
  assert.equal(plain.status, 200);
  assert.equal(plain.headers["content-encoding"], undefined);
  assert.match(plain.headers.vary, /Accept-Encoding/);
  const headers = { "Accept-Encoding": "br, gzip, deflate" };
  const zip = await get(url, headers);
  assert.equal(zip.headers["content-encoding"], "gzip");
  assert.ok(zip.body.length < plain.body.length / 2);
  assert.deepEqual(gunzipSync(zip.body), plain.body);
  const cached = await get(url, { ...headers, "If-None-Match": zip.headers.etag });
  assert.equal(cached.status, 304);
  assert.equal(cached.body.length, 0);
  const index = await get(root + "assets/startup-packs.json", {});
  const binary = await get(root + "assets/" + JSON.parse(index.body).startup.packs[0].file, headers);
  assert.equal(binary.status, 200);
  assert.equal(binary.headers["content-encoding"], undefined);
});
