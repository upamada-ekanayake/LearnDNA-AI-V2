/**
 * Browser check for the Content-Security-Policy and the other security headers.
 * Run against a built app (`next start`) and a backend, both on non-default ports. Example:
 *   node scripts/csp-check.mjs http://localhost:3101
 * It uses the Playwright install in tests/e2e. It fails (exit 1) on any CSP violation, console error,
 * page error, or missing header.
 */
import { createRequire } from "node:module";
import path from "node:path";

const base = process.argv[2] ?? "http://localhost:3101";
const require = createRequire(path.resolve(import.meta.dirname, "../../tests/e2e/package.json"));
const { chromium } = require("playwright");

const problems = [];
const steps = [];
const browser = await chromium.launch();
const page = await browser.newPage();
await page.addInitScript(() => {
  window.__csp = [];
  document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
});
let expect503 = false; // the PDF step: rules_only mode answers 503, which Chrome logs as a console error
page.on("console", (m) => {
  if (expect503 && /status of 503/.test(m.text())) return;
  if (m.type() === "error" || /content security policy/i.test(m.text())) problems.push(`console ${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));

async function collect(label) {
  const v = await page.evaluate(() => window.__csp ?? []);
  if (v.length) problems.push(`${label}: CSP violations ${JSON.stringify(v)}`);
  steps.push(label);
}

const home = await page.goto(base);
const h = home.headers();
for (const [k, want] of [
  ["x-content-type-options", /^nosniff$/],
  ["x-frame-options", /^DENY$/],
  ["referrer-policy", /^strict-origin-when-cross-origin$/],
  ["permissions-policy", /camera=\(\)/],
  ["content-security-policy", /default-src 'self'.*object-src 'none'.*frame-ancestors 'none'/],
]) {
  if (!want.test(h[k] ?? "")) problems.push(`header ${k} is ${h[k] ?? "missing"}`);
}
console.log("CSP:", h["content-security-policy"]);
await page.getByRole("heading", { level: 1 }).waitFor();
await collect("home");

// PDF upload control: choose a file, send it (rules_only answers 503 "PDF upload is unavailable").
await page.locator('input[type="file"]').setInputFiles({ name: "t.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
await page.getByText(/Selected: t\.pdf/).waitFor();
expect503 = true;
await page.getByRole("button", { name: "Use this PDF" }).click();
await page.getByText(/PDF upload is unavailable|AI extraction is not enabled/i).first().waitFor();
expect503 = false;
await collect("pdf upload control");

// Sample flow, then the session dialog.
await page.getByRole("button", { name: /built-in sample \(gradient descent\)/ }).click();
await page.waitForURL(/\/session\//);
await page.getByRole("heading", { name: "Concepts in your material" }).waitFor();
await page.locator(".react-flow").first().waitFor();
await collect("sample flow: concept map (React Flow)");
await page.getByRole("button", { name: "Session settings" }).click();
await page.getByRole("dialog", { name: "Session settings" }).waitFor();
await collect("session dialog");
await page.keyboard.press("Escape");

// Two-student demo, run both.
await page.goto(`${base}/demo`);
await page.getByRole("button", { name: "Run both students" }).click();
await page.getByText("Both students finished. The comparison is below.").waitFor({ timeout: 90_000 });
await collect("demo run both");

// Labs.
for (const route of ["/lab", "/probability-lab"]) {
  await page.goto(`${base}${route}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.waitForTimeout(800);
  await collect(`lab ${route}`);
}

await browser.close();
console.log("checked:", steps.join(" | "));
if (problems.length) {
  console.error("PROBLEMS:\n" + problems.join("\n"));
  process.exit(1);
}
console.log("OK: no CSP violations, console errors or page errors");
