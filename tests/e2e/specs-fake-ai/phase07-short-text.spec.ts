import { expect, test } from "@playwright/test";
import { expectAxeClean } from "../specs/phase06-helpers";
import { chooseModelMode } from "./material";
// Long enough to pass the 200-character form check. The word pair "thin drill" makes the fake provider return
// only two concepts (see serve_backend_fake_ai.py), so the extraction ends with too few concepts.
const THIN_TEXT =
  "Thin drill notes about my garden. I planted tomatoes near the fence, and the beans grew along the wall. " +
  "In the morning I water the lettuce, and in the evening I check the peppers for slugs. " +
  "The compost bin sits behind the shed, next to the old wheelbarrow and a pile of clay pots.";
test("Phase 07: text with too few usable concepts gets one friendly, announced message and no raw codes", async ({ page }) => {
  expect(THIN_TEXT.length).toBeGreaterThanOrEqual(200);
  // What the API says about the failed job, so a failure below is attributed to the right layer.
  const jobs: Array<{ status: string; error_code: string | null; message: string | null }> = [];
  page.on("response", async (r) => {
    if (r.request().method() === "GET" && /\/sessions\/[^/]+\/jobs\/[^/]+$/.test(r.url()) && r.status() === 200) jobs.push(await r.json());
  });
  await chooseModelMode(page);
  await page.getByLabel("Study material").fill(THIN_TEXT);
  await page.getByRole("button", { name: "Use pasted text" }).click();
  await expect.poll(() => jobs.some((j) => j.status === "failed"), { timeout: 30_000 }).toBe(true);
  const failed = jobs.find((j) => j.status === "failed");
  expect(failed?.error_code).toBe("extraction_too_few_concepts");
  expect(failed?.message).toContain("We could not find enough distinct concepts");
  const message = page.getByText("We could not find enough distinct concepts in this text to build a reliable graph. Try a longer text, upload a PDF, or use the sample material.");
  await expect(message).toBeVisible({ timeout: 30_000 });
  expect(await message.evaluate((el) => Boolean(el.closest('[aria-live="polite"], [role="alert"], [role="status"]')))).toBe(true);
  await expect(message).toHaveCount(1);
  const main = await page.getByRole("main").innerText();
  expect(main).not.toMatch(/extraction_too_few_concepts|Traceback|fake provider|127\.0\.0\.1|HTTP \d{3}/);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("button", { name: "Use pasted text" })).toBeEnabled();
  await expectAxeClean(page);
});
