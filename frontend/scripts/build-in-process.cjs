/*
 * `npm run build:sandbox` - production build that works inside the Kiro OS sandbox
 * (no child processes with piped stdio). Type checking and linting are run first as
 * separate steps, so nothing is skipped. Outside the sandbox use `npm run build`.
 */
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const node = process.execPath;
const env = { ...process.env, LEARNDNA_IN_PROCESS_BUILD: "1", NEXT_TELEMETRY_DISABLED: "1" };

function run(label, args) {
  // stdio "inherit" avoids named pipes, which the sandbox denies.
  const result = spawnSync(node, args, { cwd: root, env, stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`${label} failed (exit ${result.status ?? result.error?.message})`);
    process.exit(result.status || 1);
  }
}

run("typecheck", ["node_modules/typescript/bin/tsc", "--noEmit"]);
run("lint", ["node_modules/eslint/bin/eslint.js", "."]);
run("next build", [
  "--require",
  path.join(__dirname, "strip-functions-on-post.cjs"),
  "node_modules/next/dist/bin/next",
  "build",
]);
