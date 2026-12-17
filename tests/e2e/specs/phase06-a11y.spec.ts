import { expect, test, type Page } from "@playwright/test";
import { openSampleSession } from "./helpers";
import { startGradientDiagnostic } from "./flows";
import { startProbabilityDiagnostic } from "./probability-helpers";
import { expectAxeClean, expectNoHorizontalScroll } from "./phase06-helpers";

async function focusIsVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return false;
    const visible = (e: Element) => {
      const s = getComputedStyle(e);
      return (s.outlineStyle !== "none" && s.outlineWidth !== "0px") || s.boxShadow !== "none";
    };
    // Hidden radios draw their ring on the next sibling (the visible pill), styled with peer-focus-visible.
    return visible(el) || (el.nextElementSibling ? visible(el.nextElementSibling) : false) || (el.closest("label") ? visible(el.closest("label") as Element) : false);
  });
}

/** Tabs until `target` has focus, checking that each stop shows a focus indicator. */
async function tabTo(page: Page, name: string, role: "button" | "link" | "radio" | "tab" = "button", max = 40): Promise<void> {
  const target = page.getByRole(role, { name, exact: true }).first();
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press("Tab");
    expect(await focusIsVisible(page), `focus ring at tab stop ${i + 1}`).toBe(true);
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Could not reach ${role} "${name}" with Tab in ${max} presses`);
}

test.describe("Phase 06 axe checks", () => {
  test("home page, desktop and 320 px", async ({ page }) => {
    await page.goto("/");
    await expectAxeClean(page);
    await page.setViewportSize({ width: 320, height: 800 });
    await expectAxeClean(page);
    await expectNoHorizontalScroll(page);
  });

  test("learn step (lesson for a beginner)", async ({ page }) => {
    await openSampleSession(page);
    await page.getByRole("radio", { name: /Never seen it/ }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Learn the idea" })).toBeVisible();
    await expectAxeClean(page);
  });

  test("solve step, gradient descent and probability", async ({ page }) => {
    await openSampleSession(page);
    await startGradientDiagnostic(page);
    await expectAxeClean(page);
    // Submitting an empty form shows the errors; they must be accessible too.
    await page.getByRole("form", { name: "Diagnostic" }).getByRole("button", { name: "Submit answer" }).click();
    await expect(page.getByText("Choose how sure you are.")).toBeVisible();
    await expectAxeClean(page);
    await startProbabilityDiagnostic(page);
    await expectAxeClean(page);
  });

  test("demo page before running", async ({ page }) => {
    await page.goto("/demo");
    await expectAxeClean(page);
    await page.getByRole("radio", { name: "Probability" }).check();
    await expectAxeClean(page);
  });
});

test.describe("Phase 06 keyboard-only use", () => {
  test("home: Start learning by keyboard moves to the mode choice, and the mode radios work with arrows", async ({ page }) => {
    await page.goto("/");
    await tabTo(page, "Start learning", "link");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#start$/);
    const builtIn = page.getByRole("radio", { name: /Built-in only/ });
    await builtIn.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("radio", { name: /Use AI model/ })).toBeChecked();
    await page.keyboard.press("ArrowUp");
    await expect(builtIn).toBeChecked();
  });

  test("solve form: the confidence choice and submit work by keyboard alone", async ({ page }) => {
    await openSampleSession(page);
    const form = await startGradientDiagnostic(page);
    await form.getByLabel("Your answer", { exact: true }).focus();
    await page.keyboard.type("5.4");
    await form.getByLabel("Gradient f'(x)", { exact: true }).fill("-4");
    await form.getByRole("radio", { name: "Subtract" }).focus();
    await page.keyboard.press("Space");
    await form.getByLabel(/^Explain your thinking/).fill("The derivative is -4, so x_new = 5 - 0.1 * -4 = 5.4.");
    const first = form.getByRole("radio", { name: "1 Guessing" });
    await first.focus();
    await page.keyboard.press("Space");
    await expect(first).toBeChecked();
    expect(await focusIsVisible(page)).toBe(true);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(form.getByRole("radio", { name: "4 Fairly sure" })).toBeChecked();
    await form.getByRole("button", { name: "Submit answer" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: /^Probe/ })).toBeVisible({ timeout: 20_000 });
  });

  test("session settings: open, confirm and cancel by keyboard alone", async ({ page }) => {
    await openSampleSession(page);
    const opener = page.getByRole("button", { name: "Session settings" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Session settings" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Delete session" })).toBeFocused();
    expect(await focusIsVisible(page)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("button", { name: "Yes, delete" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("button", { name: "Delete session" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  });

  test("demo: choose the topic and run both students by keyboard alone", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/demo");
    const gd = page.getByRole("radio", { name: "Gradient descent" });
    await gd.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Probability" })).toBeChecked();
    await tabTo(page, "Run both students");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
  });
});
