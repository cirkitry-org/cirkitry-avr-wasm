// Bundle many small files (headers, libraries) into one .pack file the browser fetches once.
// Format: 4-byte little-endian length N, then N bytes of JSON [{ path, offset, size }], then the file bytes.
// Usage: node scripts/pack.mjs out.pack <virtual-dir>=<real-dir> [<virtual-path>=<real-file> ...]
import { readFileSync, writeFileSync, statSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";

const [out, ...specs] = process.argv.slice(2);
if (!out || !specs.length) { console.error("usage: pack.mjs out.pack vdir=realdir ..."); process.exit(1); }

const entries = [];
function walk(vdir, real) {
  for (const name of readdirSync(real).sort()) {
    const r = join(real, name), v = posix.join(vdir, name), st = statSync(r);
    if (st.isDirectory()) walk(v, r);
    else entries.push({ path: v, real: r });
  }
}
for (const spec of specs) {
  const i = spec.indexOf("="), v = spec.slice(0, i), r = spec.slice(i + 1);
  if (statSync(r).isDirectory()) walk(v, r); else entries.push({ path: v, real: r });
}

let offset = 0;
const bodies = entries.map((e) => { const b = readFileSync(e.real); const rec = { path: e.path, offset, size: b.length }; offset += b.length; return [rec, b]; });
const index = Buffer.from(JSON.stringify(bodies.map(([rec]) => rec)));
const head = Buffer.alloc(4); head.writeUInt32LE(index.length, 0);
writeFileSync(out, Buffer.concat([head, index, ...bodies.map(([, b]) => b)]));
console.log(`${out}: ${entries.length} files, ${(offset / 1e6).toFixed(2)} MB`);
