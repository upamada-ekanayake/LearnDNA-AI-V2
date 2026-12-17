/*
 * Vitest config for the Kiro OS sandbox, which denies named pipes. Vite's default TS/JSX
 * transform talks to an esbuild child process over piped stdio and hangs there, so this
 * config disables esbuild and transforms with SWC (the in-process native binding shipped
 * with Next.js). Test files, setup and environment are the same as vitest.config.mts.
 * Run with: node node_modules/vitest/vitest.mjs run --config vitest.sandbox.config.mjs --configLoader runner --pool threads
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const require = createRequire(import.meta.url);
const dirname = path.dirname(fileURLToPath(import.meta.url));
const { transform } = require("next/dist/build/swc/index.js");

function swcTransform() {
  return {
    name: "learndna-swc-transform",
    enforce: "pre",
    async transform(code, id) {
      const file = id.split("?")[0];
      if (file.includes("/node_modules/") || !/\.(ts|tsx|jsx)$/.test(file)) return null;
      const isTs = /\.tsx?$/.test(file);
      const result = await transform(code, {
        filename: file,
        sourceMaps: true,
        jsc: {
          target: "es2022",
          parser: isTs
            ? { syntax: "typescript", tsx: file.endsWith(".tsx") }
            : { syntax: "ecmascript", jsx: true },
          transform: { react: { runtime: "automatic", development: false } },
        },
        module: { type: "es6" },
      });
      return { code: result.code, map: result.map };
    },
  };
}

export default defineConfig({
  esbuild: false,
  plugins: [swcTransform()],
  resolve: { alias: { "@": path.resolve(dirname, "src") } },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"],
    pool: "threads",
    css: false,
  },
});
