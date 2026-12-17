/*
 * Sandbox-only preload (node --require). Not used by normal commands.
 *
 * The Kiro OS sandbox denies named pipes, so any child process with piped stdio hangs.
 * On Windows, Rollup (used by Vite/Vitest) runs `node -p <report script>` with piped stdout
 * at import time only to read `process.report.getReport().header` (MinGW detection).
 * This preload answers exactly that call in-process with the same data. Every other
 * spawnSync call is passed through unchanged.
 */
const childProcess = require("node:child_process");

const originalSpawnSync = childProcess.spawnSync;

childProcess.spawnSync = function spawnSync(command, args) {
  const isReportProbe =
    command === process.execPath &&
    Array.isArray(args) &&
    args[0] === "-p" &&
    typeof args[1] === "string" &&
    args[1].includes("getReport().header");
  if (!isReportProbe) return originalSpawnSync.apply(this, arguments);

  const previous = process.report.excludeNetwork;
  process.report.excludeNetwork = true;
  const header = process.report.getReport().header;
  process.report.excludeNetwork = previous;
  const stdout = JSON.stringify(header) + "\n";
  return { pid: 0, output: [null, stdout, ""], stdout, stderr: "", status: 0, signal: null };
};

/*
 * Vite on Windows runs `exec("net use")` once to map network drives for realpath. When the
 * command fails, Vite keeps its safe JS realpath, which is correct for local drives. Here
 * that one call fails fast instead of hanging on a pipe.
 */
const originalExec = childProcess.exec;
childProcess.exec = function exec(command, ...rest) {
  if (command !== "net use") return originalExec.call(this, command, ...rest);
  const callback = rest.find((arg) => typeof arg === "function");
  if (callback) setImmediate(() => callback(new Error("net use is unavailable in the sandbox"), "", ""));
  return { pid: 0, kill() {}, on() { return this; }, once() { return this; } };
};

// ESM `import { exec } from "node:child_process"` reads these patched functions too.
require("node:module").syncBuiltinESMExports();
