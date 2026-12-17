import { expect, test } from "@playwright/test";
import { openSampleSession } from "./helpers";
import { startGradientDiagnostic } from "./flows";
import { expectAxeClean, expectNoHorizontalScroll, smallTapTargets } from "./phase06-helpers";

test.describe("Phase 06 compact stepper on desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("one progress bar replaces the nine step buttons, and the heading names the step", async ({ page }) => {
    await openSampleSession(page);
    const stepper = page.getByRole("navigation", { name: "Progress through the guided flow" });
    await expect(stepper).toBeVisible();
    const bar = stepper.getByRole("progressbar", { name: "Step 2 of 9" });
    await expect(bar).toHaveAttribute("aria-valuenow", "2");
    await expect(bar).toHaveAttribute("aria-valuemax", "9");
    await expect(stepper.getByRole("button")).toHaveCount(0);
    await expect(stepper.getByRole("listitem")).toHaveCount(9);
    await expect(stepper.locator('[aria-current="step"]')).toHaveText("Graph");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Step 2 of 9: Graph");
    // The sidebar journey shows the current activity, grouped into five stages.
    const journey = page.getByRole("navigation", { name: "Your journey" });
    await expect(journey.getByTestId("current-activity")).toHaveText("Knowledge map");
    await expect(journey.getByRole("listitem")).toHaveCount(5);
    await expect(journey.locator('[aria-current="step"]')).toContainText("Knowledge map");
    await expect(journey.getByRole("listitem").first()).toContainText("(done)");
    // On desktop the sidebar is always visible and the Menu button is not shown.
    await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  test("the journey moves forward with the session state", async ({ page }) => {
    await openSampleSession(page);
    await startGradientDiagnostic(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Step 5 of 9: Solve");
    await expect(page.getByRole("progressbar", { name: "Step 5 of 9" })).toHaveAttribute("aria-valuenow", "5");
    await expect(page.getByTestId("current-activity")).toHaveText("Diagnose");
    const journey = page.getByRole("navigation", { name: "Your journey" });
    for (const done of ["Material", "Knowledge map", "Learn"]) {
      await expect(journey.getByRole("listitem").filter({ hasText: done })).toContainText("(done)");
    }
    await expect(journey.getByRole("listitem").filter({ hasText: "My progress" })).not.toContainText("(done)");
  });
});

for (const width of [320, 390]) {
  test.describe(`Phase 06 mobile navigation at ${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test("the Menu button opens and closes the navigation, Escape returns focus, links navigate", async ({ page }) => {
      await page.goto("/");
      const menu = page.getByRole("button", { name: "Menu" });
      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
      await menu.click();
      await expect(menu).toHaveAttribute("aria-expanded", "true");
      const nav = page.getByRole("navigation", { name: "Main" });
      await expect(nav).toBeVisible();
      await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
      await expectNoHorizontalScroll(page);
      await expectAxeClean(page);
      await nav.getByRole("link", { name: "Overview" }).focus();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await expect(menu).toBeFocused();
      await menu.click();
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Two-student demo" }).click();
      await expect(page).toHaveURL(/\/demo$/);
      // The menu closes after navigation.
      await expect(page.getByRole("button", { name: "Menu" })).toHaveAttribute("aria-expanded", "false");
    });

    test("the session page has no horizontal scroll, the step list collapses to the bar, and tap targets are 44 px", async ({ page }) => {
      await openSampleSession(page);
      await expectNoHorizontalScroll(page);
      await expect(page.getByRole("progressbar", { name: "Step 2 of 9" })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Step 2 of 9: Graph");
      await page.getByRole("button", { name: "Menu" }).click();
      await expect(page.getByRole("navigation", { name: "Your journey" }).getByTestId("current-activity")).toHaveText("Knowledge map");
      await expectNoHorizontalScroll(page);
      expect(await smallTapTargets(page)).toEqual([]);
    });
  });
}
