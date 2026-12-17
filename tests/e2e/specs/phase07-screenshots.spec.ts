import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { settleAnimations } from "./helpers";

// Phase 07 evidence: final two-student results after "Run both students", from the real running app.
const OUT = path.resolve(__dirname, "..", "..", "..", "docs", "screenshots", "phase07");
mkdirSync(OUT, { recursive: true });

for (const size of [
  { tag: "1440", width: 1440, height: 900 },
  { tag: "390", width: 390, height: 844 },
]) {
  for (const family of [
    { radio: "Gradient descent", slug: "gradient-descent" },
    { radio: "Probability", slug: "probability" },
  ]) {
    test(`final two-student result, ${family.slug}, ${size.tag}`, async ({ page }) => {
      test.setTimeout(150_000);
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto("/demo");
      await page.getByRole("radio", { name: family.radio }).check();
      await page.getByRole("button", { name: "Run both students" }).click();
      await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
      await expect(page.getByRole("article")).toHaveCount(2);
      await settleAnimations(page);
      // Full-page capture from the top: taken after scrolling, Chromium paints the sticky header and the fixed
      // sidebar at the scroll offset, in the middle of the image (see layout/ARTIFACT-*.png). That is a capture artefact.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT, `p7-two-student-${family.slug}-${size.tag}-full.png`), fullPage: true });
      // Live viewport with the result cards in view.
      await page.getByRole("article").first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT, `p7-two-student-${family.slug}-${size.tag}-viewport.png`) });
    });
  }
}
