import { expect, test, type Page } from "@playwright/test";
import { expectAxeClean, expectNoHorizontalScroll } from "./phase06-helpers";

async function counts(page: Page) {
  const n = async (label: string) => Number(await page.getByLabel(label, { exact: true }).inputValue());
  return { aB: await n("Count: A and B"), notAB: await n("Count: not A and B"), aNotB: await n("Count: A and not B"), notANotB: await n("Count: not A and not B") };
}

/** Clicks the visible pill of a visually hidden radio, the way a pointer user does, and checks the radio state. */
async function pick(page: Page, name: string) {
  const group = page.getByRole("radiogroup", { name: "Highlight on the sample space" });
  const radio = group.getByRole("radio", { name, exact: true });
  await group.locator("label").filter({ hasText: new RegExp(`^${name}$`) }).click();
  await expect(radio).toBeChecked();
}

test.describe("Phase 06 probability lab: sample-space picture", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/probability-lab");
    await expect(page.getByRole("heading", { level: 1, name: "Conditional Probability Lab" })).toBeVisible();
  });

  test("the picture has a text alternative with the real total, and every cell count is drawn", async ({ page }) => {
    const t = await counts(page);
    const total = t.aB + t.notAB + t.aNotB + t.notANotB;
    const img = page.getByRole("img", { name: new RegExp(`^Sample space of ${total} outcomes\\. .*The table below gives every count\\.$`) });
    await expect(img).toBeVisible();
    for (const [label, n] of [["A and B", t.aB], ["not A and B", t.notAB], ["A and not B", t.aNotB], ["not A and not B", t.notANotB]] as const) {
      await expect(img.locator("text").filter({ hasText: new RegExp(`^${label}: ${n}$`) })).toHaveCount(1);
    }
    await expect(page.getByTestId("mode-explainer")).toHaveText(`All ${total} outcomes are shown. Pick an event to light up its part of the picture.`);
  });

  test("each highlight mode explains itself with the numbers from the table and lights the right cells", async ({ page }) => {
    const t = await counts(page);
    const total = t.aB + t.notAB + t.aNotB + t.notANotB;
    const nB = t.aB + t.notAB;
    const nA = t.aB + t.aNotB;
    const explainer = page.getByTestId("mode-explainer");
    const img = page.getByRole("img", { name: /^Sample space of/ });
    const litCells = () => img.locator("rect:not([stroke-dasharray])").count();
    await pick(page, "Event A");
    await expect(explainer).toHaveText(`Event A covers ${nA} of the ${total} outcomes: the top row of both columns.`);
    expect(await litCells()).toBe(2);
    await pick(page, "Event B");
    await expect(explainer).toHaveText(`Event B covers ${nB} of the ${total} outcomes: the whole left column.`);
    expect(await litCells()).toBe(2);
    await pick(page, "A and B");
    await expect(explainer).toContainText(`P(A and B) = ${t.aB} / ${total} = ${Number((t.aB / total).toFixed(3))}`);
    await expect(img.locator("text").filter({ hasText: `denominator: all ${total}` })).toHaveCount(1);
    expect(await litCells()).toBe(1);
    await pick(page, "A given B");
    await expect(explainer).toContainText(`P(A | B) = ${t.aB} / ${nB} = ${Number((t.aB / nB).toFixed(3))}`);
    await expect(explainer).toContainText(`The other ${total - nB} outcomes are left out.`);
    await expect(img.locator("text").filter({ hasText: `denominator: ${nB}` })).toHaveCount(1);
    expect(await litCells()).toBe(2);
    await expectAxeClean(page);
  });

  test("changing a count redraws the picture and the explainer for the current mode", async ({ page }) => {
    await pick(page, "A given B");
    await page.getByLabel("Count: A and B", { exact: true }).fill("12");
    await page.getByLabel("Count: not A and B", { exact: true }).fill("4");
    await expect(page.getByTestId("mode-explainer")).toContainText("P(A | B) = 12 / 16 = 0.75");
    const img = page.getByRole("img", { name: /^Sample space of/ });
    await expect(img.locator("text").filter({ hasText: /^A and B: 12$/ })).toHaveCount(1);
    await expect(img.locator("text").filter({ hasText: "denominator: 16" })).toHaveCount(1);
    // Joint and conditional side by side use different denominators.
    const side = page.getByRole("group", { name: "Joint versus conditional" });
    await expect(side).toContainText("P(A | B): out of the 16 outcomes in B");
    await expect(side).toContainText("12 / 16 = 0.75");
  });

  test("an empty B column says P(A | B) is undefined in the explainer", async ({ page }) => {
    await pick(page, "A given B");
    await page.getByLabel("Count: A and B", { exact: true }).fill("0");
    await page.getByLabel("Count: not A and B", { exact: true }).fill("0");
    await expect(page.getByTestId("mode-explainer")).toHaveText("B has no outcomes, so P(A | B) is undefined. Add a count to the B column.");
  });

  test("the highlight modes work by keyboard with arrow keys inside the radio group", async ({ page }) => {
    const group = page.getByRole("radiogroup", { name: "Highlight on the sample space" });
    await group.getByRole("radio", { name: "All outcomes" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(group.getByRole("radio", { name: "Event A" })).toBeChecked();
    await expect(group.getByRole("radio", { name: "Event A" })).toBeFocused();
    // The focus ring is drawn on the visible pill next to the hidden radio.
    const outline = await group
      .getByRole("radio", { name: "Event A" })
      .evaluate((el) => getComputedStyle(el.nextElementSibling as Element).outlineStyle);
    expect(outline).not.toBe("none");
    await expect(page.getByTestId("mode-explainer")).toContainText("Event A covers");
  });
});

for (const width of [320, 390]) {
  test.describe(`Phase 06 labs at ${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });
    for (const path of ["/lab", "/probability-lab"]) {
      test(`${path} has no horizontal page scroll and the main controls stay usable`, async ({ page }) => {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoHorizontalScroll(page);
        await expect(page.getByRole("button", { name: "Reset" })).toBeVisible();
        const reset = await page.getByRole("button", { name: "Reset" }).boundingBox();
        expect(reset?.height ?? 0).toBeGreaterThanOrEqual(44);
      });
    }
  });
}
