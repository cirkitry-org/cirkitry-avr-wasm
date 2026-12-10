// cirKITry AVR compiler core: Arduino sketch -> Intel HEX for the ATmega328P (Arduino Uno).
// Runs the four programs built to WebAssembly from the official sources: cc1plus (GCC), as, ld, objcopy.
// Works in a browser worker and in Node (the build's self-test). `load(url)` returns the bytes of a file.
// Copyright (c) 2026 cirKITry Inc. MIT License (this file). The compiler programs it runs are GPL-3.0;
// their source and build scripts: https://github.com/cirkitry-org/cirkitry-avr-wasm

const defaultLoad = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`Couldn't download ${url} (${r.status})`); return new Uint8Array(await r.arrayBuffer()); };

export function createCompiler({ base, load = defaultLoad, importModule = (u) => import(u) }) {
  let manifest = null;
const packs = new Map();   // pack url -> [{ path, bytes }]
const modules = new Map(); // tool -> { factory, wasm: WebAssembly.Module }

async function getManifest() {
  if (!manifest) manifest = JSON.parse(new TextDecoder().decode(await load(new URL("manifest.json", base).href)));
  return manifest;
}

async function getPack(name) {
  if (packs.has(name)) return packs.get(name);
  const buf = await load(new URL(name, base).href);
  const n = new DataView(buf.buffer).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + n)));
  const start = 4 + n;
  const files = index.map((e) => ({ path: e.path, bytes: buf.subarray(start + e.offset, start + e.offset + e.size) }));
  packs.set(name, files);
  return files;
}

async function getTool(tool) {
  if (modules.has(tool)) return modules.get(tool);
  const entry = manifest.tools[tool];
  const [factoryMod, wasm] = await Promise.all([
    importModule(new URL(entry.js, base).href),
    // A large program may be stored in parts (hosts cap single files); join them before compiling.
    Promise.all([].concat(entry.wasm).map((w) => load(new URL(w, base).href)))
      .then((parts) => { if (parts.length === 1) return parts[0]; const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return all; })
      .then((b) => WebAssembly.compile(b)),
  ]);
  const t = { factory: factoryMod.default, wasm };
  modules.set(tool, t);
  return t;
}

/* Run one program with a fresh memory: write its input files, run main(args), read its outputs. */
async function run(tool, args, files, outputs) {
  const t = await getTool(tool);
  let log = "";
  const mod = await t.factory({
    noInitialRun: true,
    print: (s) => { log += s + "\n"; },
    printErr: (s) => { log += s + "\n"; },
    instantiateWasm: (imports, ok) => { WebAssembly.instantiate(t.wasm, imports).then((inst) => ok(inst)); return {}; },
  });
  for (const f of files) {
    const dir = f.path.slice(0, f.path.lastIndexOf("/")) || "/";
    try { mod.FS.mkdirTree(dir); } catch (e) { /* exists */ }
    mod.FS.writeFile(f.path, f.bytes);
  }
  let code = 0;
  try { code = mod.callMain(args) ?? 0; } catch (e) { if (e && typeof e.status === "number") code = e.status; else throw e; }
  const out = {};
  for (const p of outputs) { try { out[p] = mod.FS.readFile(p); } catch (e) { out[p] = null; } }
  return { code, log, out };
}

/* What the Arduino app adds before compiling: Arduino.h, declarations for every function
   (so they can be used before they're written), and #line so error line numbers match. */
function prepare(src) {
  const protos = [];
  const re = /^[ \t]*((?:unsigned\s+|signed\s+|static\s+|const\s+|inline\s+)*(?:void|int|long|float|double|bool|boolean|byte|char|short|word|String|size_t|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|unsigned)[\s*&]+)([A-Za-z_]\w*)\s*\(([^;{)]*)\)\s*\{/gm;
  let m;
  while ((m = re.exec(src))) {
    if (["setup", "loop", "if", "for", "while", "switch"].includes(m[2])) continue;
    protos.push(`${m[1].trim()} ${m[2]}(${m[3].trim()});`);
  }
  return `#include <Arduino.h>\n${protos.join("\n")}\n#line 1 "sketch.ino"\n${src}\n`;
}

function errorsFrom(log) {
  const errors = [];
  const re = /sketch\.ino:(\d+):(\d+): (?:fatal )?error: ([^\n]+)/g;
  let m;
  while ((m = re.exec(log))) errors.push({ line: +m[1], col: +m[2], text: m[3] });
  return errors;
}

function hexBytes(hex) {
  let n = 0;
  for (const line of hex.split(/\r?\n/)) if (line.startsWith(":") && line.slice(7, 9) === "00") n += parseInt(line.slice(1, 3), 16);
  return n;
}

async function compile(source) {
  const t0 = performance.now();
  const m = await getManifest();
  const [headers, libs] = await Promise.all([getPack(m.packs.headers), getPack(m.packs.libs)]);
  const sketch = { path: "/build/sketch.cpp", bytes: new TextEncoder().encode(prepare(source)) };

  // 1. C++ -> assembly
  const libIncludes = m.libraries.flatMap((l) => ["-I", l.include]);
  const cc = await run("cc1plus", [
    "-quiet", "-nostdinc", ...m.includeDirs.flatMap((d) => ["-isystem", d]), "-I", m.coreDir, "-I", m.variantDir, ...libIncludes,
    ...m.defines.map((d) => `-D${d}`), sketch.path,
    ...m.cflags, "-o", "/build/sketch.s",
  ], [...headers, sketch], ["/build/sketch.s"]);
  if (cc.code !== 0 || !cc.out["/build/sketch.s"]) {
    const errors = errorsFrom(cc.log);
    return { ok: false, errors: errors.length ? errors : [{ line: 1, col: 1, text: cc.log.trim().split("\n").slice(-3).join(" ") || "The code couldn't be compiled." }], log: cc.log };
  }

  // 2. assembly -> object
  const as = await run("as", [...m.asflags, "-o", "/build/sketch.o", "/build/sketch.s"],
    [{ path: "/build/sketch.s", bytes: cc.out["/build/sketch.s"] }], ["/build/sketch.o"]);
  if (as.code !== 0) return { ok: false, errors: [{ line: 1, col: 1, text: "Assembler error: " + as.log.trim() }], log: as.log };

  // 3. link with the Arduino core and the C libraries
  const ld = await run("ld", [
    ...m.ldflags, "-o", "/build/sketch.elf", m.crt, "-L", m.libDir, "/build/sketch.o",
    "--start-group", ...m.linkLibs.map((l) => `-l${l}`), "--end-group",
  ], [...libs, { path: "/build/sketch.o", bytes: as.out["/build/sketch.o"] }], ["/build/sketch.elf"]);
  if (ld.code !== 0 || !ld.out["/build/sketch.elf"]) {
    const miss = ld.log.match(/undefined reference to `([^']+)'/);
    const text = /undefined reference to `(setup|loop)'/.test(ld.log) ? "Every sketch needs a setup() and a loop() function."
      : miss ? `Something is used but never written: ${miss[1]}` : "Linker error: " + ld.log.trim().split("\n").slice(-2).join(" ");
    return { ok: false, errors: [{ line: 1, col: 1, text }], log: ld.log };
  }

  // 4. ELF -> Intel HEX
  const oc = await run("objcopy", ["-O", "ihex", "-R", ".eeprom", "/build/sketch.elf", "/build/sketch.hex"],
    [{ path: "/build/sketch.elf", bytes: ld.out["/build/sketch.elf"] }], ["/build/sketch.hex"]);
  if (oc.code !== 0 || !oc.out["/build/sketch.hex"]) return { ok: false, errors: [{ line: 1, col: 1, text: "objcopy error: " + oc.log.trim() }], log: oc.log };

  const hex = new TextDecoder().decode(oc.out["/build/sketch.hex"]);
  const flash = hexBytes(hex);
  if (flash > m.flashLimit) return { ok: false, errors: [{ line: 1, col: 1, text: `This program is ${flash} bytes, but the Uno only has room for ${m.flashLimit}.` }] };
  return { ok: true, hex, flash, ms: Math.round(performance.now() - t0) };
}

  return { compile, prepare };
}
