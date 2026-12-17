import { expect, test } from "@playwright/test";
import { runBoth } from "./helpers";

test("two-student demo shows the same answer with two different causes", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/demo");
  await expect(page.getByRole("heading", { name: "Two-student demo" })).toBeVisible();
  await expect(page.getByText(/Scripted demonstration/).first()).toBeVisible();
  await page.getByRole("button", { name: "Start demo" }).click();
  await runBoth(page);

  const table = page.getByRole("table");
  await expect(table).toBeVisible({ timeout: 30_000 });
  const first = table.getByRole("row", { name: /First answer/ });
  await expect(first.getByRole("cell").nth(0)).toContainText("5.4");
  await expect(first.getByRole("cell").nth(1)).toContainText("5.4");

  const cause = table.getByRole("row", { name: /Most supported cause/ });
  await expect(cause.getByRole("cell").nth(0)).toContainText("Derivative slip");
  await expect(cause.getByRole("cell").nth(1)).toContainText("Update direction");

  const transfer = table.getByRole("row", { name: /Transfer per sub-skill/ });
  await expect(transfer.getByRole("cell").nth(0)).toContainText("Verdict:");
  await expect(transfer.getByRole("cell").nth(1)).toContainText("Verdict:");
});
