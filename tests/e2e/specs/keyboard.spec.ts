import { expect, test, type Page } from "@playwright/test";
import { SAMPLE_BUTTON } from "./helpers";

async function focusIsVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return false;
    const s = getComputedStyle(el);
    const outline = s.outlineStyle !== "none" && s.outlineWidth !== "0px";
    return outline || s.boxShadow !== "none";
  });
}

test("the start page works by keyboard only", async ({ page }) => {
  await page.goto("/");
  const skip = page.getByRole("link", { name: "Skip to main content" });

  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  expect(await focusIsVisible(page)).toBe(true);
  await page.keyboard.press("Enter");

  const sample = page.getByRole("button", { name: SAMPLE_BUTTON });
  let reached = false;
  for (let i = 0; i < 8 && !reached; i += 1) {
    await page.keyboard.press("Tab");
    reached = await sample.evaluate((el) => el === document.activeElement);
    expect(await focusIsVisible(page)).toBe(true);
  }
  expect(reached).toBe(true);

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/session\//);
  await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
});
