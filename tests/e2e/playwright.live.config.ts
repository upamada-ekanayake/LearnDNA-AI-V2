import { defineConfig } from "@playwright/test";

// Opt-in live AI browser smoke test. It does NOT start servers: start the backend in model mode
// (port 8765) and the built frontend (port 3000) first. See tests/e2e/live/live-ai.spec.ts.
export default defineConfig({
  testDir: "./live",
  outputDir: "./test-results-live", // not shared with the default config, so a concurrent run cannot wipe its traces
  timeout: 240_000,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
