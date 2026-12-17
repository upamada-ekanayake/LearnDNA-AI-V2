import { expect, test, type Page } from "@playwright/test";

const PATHS = ["/", "/demo"];

async function expectNoHorizontalScroll(page: Page, width: number): Promise<void> {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width);
}

test.describe("320 px viewport", () => {
  test.use({ viewport: { width: 320, height: 800 } });
  for (const path of PATHS) {
    test(`no horizontal scroll on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoHorizontalScroll(page, 320);
    });
  }
});

// 200 percent zoom of a 1280 px window is a 640 CSS px viewport at twice the pixel density.
test.describe("200 percent zoom", () => {
  test.use({ viewport: { width: 640, height: 800 }, deviceScaleFactor: 2 });
  for (const path of PATHS) {
    test(`no horizontal scroll on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoHorizontalScroll(page, 640);
    });
  }
});
