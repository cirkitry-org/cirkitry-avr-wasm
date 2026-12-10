// Last packaging step for dist/:
//  1. strip debug info and the name section from every tools/*.wasm (code and data are untouched);
//  2. split any .wasm still over 20 MiB into parts (named .partN.wasm so hosts still send them compressed), because static hosts such as Cloudflare
//     cap a single file at 25 MiB. manifest.json then lists the parts in order; core.js joins them.
// Usage: node scripts/finish.mjs [distDir]
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const dist = process.argv[2] || "dist";
const PART = 20 * 1024 * 1024;

function leb(b, i) { let r = 0, s = 0, x; do { x = b[i++]; r += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80); return [r, i]; }

function strip(bytes) {
  if (bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) throw new Error("not a wasm file");
  const keep = [bytes.subarray(0, 8)];
  for (let i = 8; i < bytes.length;) {
    const id = bytes[i]; const [n, j] = leb(bytes, i + 1); const end = j + n;
    let drop = false;
    if (id === 0) { const [ln, k] = leb(bytes, j); const name = new TextDecoder().decode(bytes.subarray(k, k + ln)); drop = name === "name" || name.startsWith(".debug"); }
    if (!drop) keep.push(bytes.subarray(i, end));
    i = end;
  }
  return Buffer.concat(keep);
}

const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8"));
for (const [tool, entry] of Object.entries(manifest.tools)) {
  if (Array.isArray(entry.wasm)) continue; // already finished
  const path = join(dist, entry.wasm), before = readFileSync(path), out = strip(before);
  if (out.length <= PART) { writeFileSync(path, out); console.log(`${tool}: ${(before.length / 1e6).toFixed(1)} -> ${(out.length / 1e6).toFixed(1)} MB`); continue; }
  const parts = [];
  for (let o = 0, p = 1; o < out.length; o += PART, p++) { const name = entry.wasm.replace(/\.wasm$/, `.part${p}.wasm`); writeFileSync(join(dist, name), out.subarray(o, o + PART)); parts.push(name); }
  unlinkSync(path);
  entry.wasm = parts;
  console.log(`${tool}: ${(before.length / 1e6).toFixed(1)} -> ${(out.length / 1e6).toFixed(1)} MB in ${parts.length} parts`);
}
writeFileSync(join(dist, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
const big = readdirSync(join(dist, "tools")).filter((f) => readFileSync(join(dist, "tools", f)).length > 25 * 1024 * 1024);
if (big.length) { console.error("Still over 25 MiB:", big.join(", ")); process.exit(1); }
