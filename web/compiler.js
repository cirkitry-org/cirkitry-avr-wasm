// cirKITry AVR compiler: compile an Arduino sketch to Intel HEX in the browser.
// Copyright (c) 2026 cirKITry Inc. MIT License (this file).
//
//   import { compileSketch } from "./compiler.js";
//   const r = await compileSketch(code);   // { ok: true, hex, flash, ms } or { ok: false, errors: [{ line, col, text }] }
//
// One worker is kept alive so the downloads and the compiled programs are reused between compiles.

let worker = null, nextId = 1;
const waiting = new Map();
const base = new URL("./", import.meta.url).href;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = (e) => {
    const p = waiting.get(e.data.id); if (!p) return;
    waiting.delete(e.data.id);
    if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data.result);
  };
  worker.onerror = (e) => { for (const p of waiting.values()) p.reject(new Error(e.message || "compiler crashed")); waiting.clear(); worker = null; };
  return worker;
}

export function compileSketch(source) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ id, source, base });
  });
}
