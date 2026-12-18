import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const crate = new URL("../rust/collision/", import.meta.url);
const output = new URL("../ro-survivors-frontend-2026-12-02/build/collision.wasm", import.meta.url);
const target = "wasm32-unknown-unknown";
execFileSync("cargo", [
  "rustc", "--locked", "--release", "--target", target, "--target-dir", "target",
  "--", "-C", "link-arg=-zstack-size=65536",
], { cwd: fileURLToPath(crate), stdio: "inherit" });
const bytes = await readFile(new URL(`target/${target}/release/ro_collision.wasm`, crate));
const { instance } = await WebAssembly.instantiate(bytes);
if (instance.exports.collision_abi() !== 1) throw Error("Unsupported collision ABI");
if (process.argv.includes("--check")) {
  if (!bytes.equals(await readFile(output))) throw Error("Rebuild and commit build/collision.wasm with npm run build:collision");
} else {
  await writeFile(output, bytes);
}
console.log(`Collision WASM: ${bytes.length} bytes, ${instance.exports.memory.buffer.byteLength} bytes of linear memory`);
