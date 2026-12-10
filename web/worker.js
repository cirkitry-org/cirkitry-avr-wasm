// cirKITry AVR compiler worker (module Web Worker). Keeps one compiler so downloads are reused.
// Copyright (c) 2026 cirKITry Inc. MIT License.
import { createCompiler } from "./core.js";
let compiler = null;
self.onmessage = async (e) => {
  const { id, source, base } = e.data;
  try {
    compiler ||= createCompiler({ base });
    self.postMessage({ id, result: await compiler.compile(source) });
  } catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
};
