/*
 * Sandbox-only build helper, loaded with `node --require` by scripts/build-in-process.cjs.
 *
 * The Kiro OS sandbox denies named pipes, so Next.js cannot use child-process workers there.
 * With `experimental.workerThreads`, Next posts its config (which contains functions such as
 * the default generateBuildId) to worker threads, and structured clone rejects functions.
 * Child-process workers serialize messages and silently drop functions, so this helper does
 * the same for messages posted to worker threads. It is not used by a normal build.
 */
const { Worker } = require("node:worker_threads");

function stripFunctions(value, seen = new WeakMap()) {
  if (typeof value === "function") return undefined;
  if (value === null || typeof value !== "object") return value;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Date || value instanceof RegExp) {
    return value;
  }
  if (seen.has(value)) return seen.get(value);
  if (value instanceof Map) {
    const out = new Map();
    seen.set(value, out);
    for (const [k, v] of value) if (typeof v !== "function") out.set(k, stripFunctions(v, seen));
    return out;
  }
  if (value instanceof Set) {
    const out = new Set();
    seen.set(value, out);
    for (const v of value) if (typeof v !== "function") out.add(stripFunctions(v, seen));
    return out;
  }
  const out = Array.isArray(value) ? [] : {};
  seen.set(value, out);
  for (const key of Object.keys(value)) {
    const v = value[key];
    if (typeof v !== "function") out[key] = stripFunctions(v, seen);
  }
  return out;
}

const originalPost = Worker.prototype.postMessage;
Worker.prototype.postMessage = function postMessage(message, transferList) {
  try {
    return originalPost.call(this, message, transferList);
  } catch (error) {
    if (error && error.name === "DataCloneError") {
      return originalPost.call(this, stripFunctions(message), transferList);
    }
    throw error;
  }
};
