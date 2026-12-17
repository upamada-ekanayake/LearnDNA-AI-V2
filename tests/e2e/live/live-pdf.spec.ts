/** Opt-in: real PDF through the real model. Needs backend in model mode (8765) and built frontend (3000). */
import { expect, test } from "@playwright/test";
import path from "node:path";
const API = "http://localhost:8765/api/v1";
test("a real gradient descent PDF is read by the AI model and mapped to the diagnosis catalog", async ({ page, request }) => {
  const status = await (await request.get(`${API}/provider/status`)).json();
  test.skip(status.mode !== "model" || !status.configured, "backend is not in live model mode");
  await page.goto("/");
  await page.getByRole("radio", { name: /Use AI model/ }).check();
  await page.locator('input[type="file"]').setInputFiles(path.join(__dirname, "..", "live-fixtures", "gradient-descent.pdf"));
  await page.getByRole("button", { name: "Use this PDF" }).click();
  await expect(page).toHaveURL(/\/session\//, { timeout: 120_000 });
  await expect(page.getByText(/Diagnosis available/).first()).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: path.join(__dirname, "..", "..", "..", "docs", "screenshots", "phase07", "p7-live-pdf-concept-map.png"), fullPage: true });
  const url = page.url();
  const id = url.split("/").pop() ?? "";
  const token = await page.evaluate((i) => sessionStorage.getItem(`learndna:token:${i}`) ?? "", id);
  const s = await (await request.get(`${API}/sessions/${id}`, { headers: { "X-Session-Token": token } })).json();
  console.log("model_calls_used", s.model_calls_used);
  expect(s.model_calls_used).toBeGreaterThan(0);
});