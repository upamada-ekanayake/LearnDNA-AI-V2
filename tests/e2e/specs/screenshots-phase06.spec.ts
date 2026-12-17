import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { answerProbes, openSampleSession } from "./helpers";
import { answerGradientTransferCorrectly, startGradientDiagnostic, submitStudentAAnswer } from "./flows";
import { clippedText, settleAndMeasure } from "./screenshots-phase06-metrics";

const SHOTS = path.resolve(__dirname, "..", "..", "..", "docs", "screenshots", "phase06");
mkdirSync(SHOTS, { recursive: true });

const SIZES = [
  { tag: "1440", width: 1440, height: 900, scale: 1 },
  { tag: "1280", width: 1280, height: 800, scale: 1 },
  { tag: "768", width: 768, height: 1024, scale: 1 },
  { tag: "390", width: 390, height: 844, scale: 1 },
  { tag: "320", width: 320, height: 640, scale: 1 },
  // 200 percent zoom of a 1280 px window: 640 CSS px at twice the pixel density.
  { tag: "zoom200", width: 640, height: 400, scale: 2 },
] as const;

type Metric = { shot: string; scrollWidth: number; viewport: number; smallTargets: string[]; clipped: string[] };

for (const size of SIZES) {
  test.describe(`Phase 06 screenshots at ${size.tag}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale });

    test(`capture the main pages at ${size.tag}`, async ({ page }) => {
      test.setTimeout(240_000);
      const metrics: Metric[] = [];
      const shot = async (n: string, desc: string, full = true) => {
        const name = `p6-${n}-${desc}-${size.tag}.png`;
        metrics.push({ shot: name, ...(await settleAndMeasure(page)), clipped: await clippedText(page) });
        await page.screenshot({ path: path.join(SHOTS, name), fullPage: full });
      };
      const mobileNav = size.width < 1024;

      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await shot("01", "home");
      if (mobileNav) {
        await page.getByRole("button", { name: "Menu" }).click();
        await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
        await shot("15", "mobile-nav-open", false);
        await page.getByRole("button", { name: "Menu" }).click();
      }

      await openSampleSession(page);
      await shot("02", "upload-map");
      // Details panel: from the map on wide screens, from the list on phones (the default view for each).
      const map = page.locator(".react-flow__node");
      if ((await page.getByRole("tab", { name: "Map" }).getAttribute("aria-selected")) === "true") await map.nth(1).click();
      else await page.getByRole("tabpanel").getByRole("button").nth(1).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByText("Loading details.")).toHaveCount(0);
      await shot("03", "map-details", false);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Session settings" }).click();
      await expect(page.getByRole("dialog", { name: "Session settings" })).toBeVisible();
      await page.getByRole("button", { name: "Delete session" }).click();
      await shot("14", "settings-dialog", false);
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.keyboard.press("Escape");

      const form = await startGradientDiagnostic(page);
      await shot("04", "solve");
      await submitStudentAAnswer(form);
      await answerProbes(page);
      await expect(page.getByRole("region", { name: "What your answers suggest" })).toBeVisible();
      await shot("05", "diagnosis-conclusion");
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(page.getByRole("heading", { name: /Fix it/ })).toBeVisible();
      // Wait for the lesson itself, not the loading line.
      await expect(page.getByRole("button", { name: "Continue to practice" })).toBeVisible();
      const toggle = page.getByRole("button", { name: /^Try it yourself in the/ });
      if (await toggle.count()) {
        await toggle.click();
        await expect(page.getByRole("heading", { level: 3, name: /Lab$/ })).toBeVisible();
      }
      await shot("06", "lesson-lab");
      await page.getByRole("button", { name: "Continue to practice" }).click();
      await page.getByRole("button", { name: "Skip practice" }).click();
      await answerGradientTransferCorrectly(page);
      await page.getByRole("button", { name: "See your progress" }).click();
      await expect(page.getByRole("heading", { name: "Your Learning DNA" })).toBeVisible();
      await shot("09", "progress-dashboard");

      await page.goto("/lab");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.getByRole("button", { name: "Step", exact: true }).click();
      await page.getByRole("button", { name: "Step", exact: true }).click();
      await shot("07", "gradient-lab");
      await page.goto("/probability-lab");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.getByRole("radiogroup", { name: "Highlight on the sample space" }).locator("label").filter({ hasText: /^A given B$/ }).click();
      await shot("08", "probability-lab");

      for (const fam of [
        { radio: "Gradient descent", n: ["10", "11"], key: "gd" },
        { radio: "Probability", n: ["12", "13"], key: "prob" },
      ]) {
        await page.goto("/demo");
        await page.getByRole("radio", { name: fam.radio }).check();
        await shot(fam.n[0] as string, `demo-${fam.key}-before`);
        await page.getByRole("button", { name: "Run both students" }).click();
        await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
        await expect(page.getByRole("article")).toHaveCount(2);
        await shot(fam.n[1] as string, `demo-${fam.key}-after`);
      }
      writeFileSync(path.join(SHOTS, `metrics-${size.tag}.json`), JSON.stringify(metrics, null, 2));
    });
  });
}
