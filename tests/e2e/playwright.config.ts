import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

const root = path.resolve(__dirname, "..", "..");
const isWindows = process.platform === "win32";
const npmCommand = isWindows ? "npm.cmd" : "npm";
const backendPython = isWindows
  ? path.join(root, "backend", ".venv-clean", "Scripts", "python.exe")
  : path.join(root, "backend", ".venv-clean", "bin", "python");
const databasePath = path.join(os.tmpdir(), "learndna-e2e.sqlite3");

export default defineConfig({
  testDir: "./specs",
  timeout: 90_000,
  retries: 0,
  forbidOnly: true,
  reporter: "list",
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure", actionTimeout: 15_000 },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: [
    {
      command: `"${backendPython}" "${path.join(__dirname, "serve_backend.py")}"`,
      cwd: path.join(root, "backend"),
      url: "http://localhost:8765/api/v1/health",
      env: {
        LLM_MODE: "rules_only",
        ALLOWED_ORIGINS: "http://localhost:3000",
        DATABASE_PATH: databasePath,
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // `npm run build` (`npm.cmd` on Windows) must run first (in frontend/), with NEXT_PUBLIC_API_BASE_URL=http://localhost:8765,
      // because the value is inlined at build time. PowerShell here does not allow `&&`.
      command: `${npmCommand} run start`,
      cwd: path.join(root, "frontend"),
      url: "http://localhost:3000",
      env: { NEXT_PUBLIC_API_BASE_URL: "http://localhost:8765" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});

