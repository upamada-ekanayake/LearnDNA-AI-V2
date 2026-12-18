import { defineConfig } from "@playwright/test";
// Read-only checks against the PUBLIC deployment. Set PUBLIC_URL; starts no servers.
export default defineConfig({
  testDir: "./public",
  outputDir: "./test-results-public",
  timeout: 240_000,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: { baseURL: process.env.PUBLIC_URL ?? "https://learn-dna-ai-v2.vercel.app", trace: "off" },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});