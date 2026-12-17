import { expect, test } from "@playwright/test";
import { runBoth } from "./helpers";

test("a student who keeps the misconception shows 'not yet shown'", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/demo");
  await page.getByLabel(/^Negative control/).selectOption("A_retains");
  await page.getByRole("button", { name: "Start demo" }).click();
  await expect(page.getByRole("region", { name: /Student B \(control: A_retains\)/ })).toBeVisible();
  await runBoth(page);

  const table = page.getByRole("table");
  await expect(table).toBeVisible({ timeout: 30_000 });
  await expect(table.getByText(/not yet shown/i).first()).toBeVisible();
});
