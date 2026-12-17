import { expect, test } from "@playwright/test";

test("pasted text in built-in mode explains that AI extraction is off and offers the sample", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: /Built-in only/ }).check();
  const text =
    "Gradient descent lowers a function by repeatedly stepping against its slope. " +
    "The learning rate scales each step, and the derivative gives the slope at the current point. " +
    "A step that is too large can overshoot the minimum, and a step that is too small is slow.";
  expect(text.length).toBeGreaterThanOrEqual(200);
  await page.getByLabel("Study material", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Use pasted text" }).click();

  const note = page.getByRole("status").filter({ hasText: "AI extraction is not enabled" });
  await expect(note).toBeVisible({ timeout: 30_000 });
  await expect(note).toContainText("built-in sample");
  await expect(page.getByRole("button", { name: "Use the built-in sample (gradient descent)" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});
