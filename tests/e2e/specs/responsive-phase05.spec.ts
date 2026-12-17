import { expect, test, type Page } from "@playwright/test";

const PATHS = ["/lab", "/probability-lab"];

async function expectNoHorizontalScroll(page: Page, width: number): Promise<void> {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width);
}

test.describe("320 px viewport, labs", () => {
  test.use({ viewport: { width: 320, height: 800 } });
  for (const path of PATHS) {
    test(`no horizontal scroll on ${path}, also after interacting`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoHorizontalScroll(page, 320);
      if (path === "/lab") {
        await page.getByRole("button", { name: "Run 10 steps" }).click();
        await page.getByRole("radio", { name: "Add the gradient (wrong)" }).check();
        await page.getByRole("button", { name: "Run 10 steps" }).click();
      } else {
        await page.getByLabel("Count: A and B", { exact: true }).fill("99");
      }
      await expectNoHorizontalScroll(page, 320);
    });
  }

  test("every control on /lab is at least 44 px tall", async ({ page }) => {
    await page.goto("/lab");
    const small = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("main button, main input:not([type=radio]):not([type=checkbox])"))
        .map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? el.id, h: Math.round(el.getBoundingClientRect().height) }))
        .filter((x) => x.h < 44),
    );
    expect(small).toEqual([]);
  });
});

test.describe("200 percent zoom, labs", () => {
  test.use({ viewport: { width: 640, height: 800 }, deviceScaleFactor: 2 });
  for (const path of PATHS) {
    test(`no horizontal scroll on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoHorizontalScroll(page, 640);
    });
  }
});
