import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
const OUT = path.join(__dirname, "..", "..", "..", "deliverables", "phase08b", "screenshots");
function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("request", (r) => { if (/localhost|127\.0\.0\.1/.test(r.url())) problems.push(`localhost request: ${r.url()}`); });
  return problems;
}
for (const family of ["Gradient descent", "Probability"]) {
  test(`public demo: Run both students (${family})`, async ({ page }) => {
    const problems = watch(page);
    await page.goto("/demo");
    await page.getByRole("radio", { name: family }).check();
    await page.getByRole("button", { name: /Run both students/ }).click();
    await expect(page.getByText(/Both students finished/)).toBeVisible({ timeout: 180_000 });
    await expect(page.getByText("Identical to the other student's answer").first()).toBeVisible();
    await expect(page.getByText(/Not a calibrated or validated confidence/).first()).toBeVisible();
    const slug = family.toLowerCase().replace(/ /g, "-");
    await page.screenshot({ path: path.join(OUT, `public-demo-${slug}-1440.png`), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(OUT, `public-demo-${slug}-390.png`), fullPage: true });
    expect(problems).toEqual([]);
  });
}
test("public sample flow and labs load without console errors", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await page.screenshot({ path: path.join(OUT, "public-home-1440.png"), fullPage: true });
  await page.getByRole("button", { name: "Use the built-in sample (gradient descent)" }).click();
  await expect(page.getByRole("heading", { name: "About you" })).toBeVisible({ timeout: 120_000 });
  await page.screenshot({ path: path.join(OUT, "public-sample-map.png"), fullPage: true });
  await page.goto("/lab");
  await expect(page.getByRole("heading", { name: "Gradient Descent Lab" }).first()).toBeVisible();
  await page.screenshot({ path: path.join(OUT, "public-gradient-lab.png"), fullPage: true });
  await page.goto("/probability-lab");
  await page.screenshot({ path: path.join(OUT, "public-probability-lab.png"), fullPage: true });
  expect(problems).toEqual([]);
});