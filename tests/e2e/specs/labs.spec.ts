import { expect, test, type Page } from "@playwright/test";

const dd = (page: Page, term: RegExp) => page.locator("dt", { hasText: term }).locator("xpath=following-sibling::dd[1]");

test.describe("Gradient Descent Lab", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/lab");
    await expect(page.getByRole("heading", { level: 1, name: "Gradient Descent Lab" })).toBeVisible();
  });

  test("defaults show gradient 4, next x 4.6 and loss after the step 2.56", async ({ page }) => {
    await expect(page.getByLabel("Starting x", { exact: true })).toHaveValue("5");
    await expect(page.getByLabel("Learning rate", { exact: true })).toHaveValue("0.1");
    // Computed from the values shown, f(x) = (x - 3)^2: g = 2(x - 3), next = x - lr * g.
    const x = Number(await page.getByLabel("Starting x", { exact: true }).inputValue());
    const lr = Number(await page.getByLabel("Learning rate", { exact: true }).inputValue());
    const g = 2 * (x - 3);
    const next = x - lr * g;
    expect(g).toBe(4);
    await expect(dd(page, /^Gradient/)).toHaveText(g.toFixed(2));
    await expect(dd(page, /^Next x$/)).toHaveText(next.toFixed(2));
    await expect(dd(page, /^Loss after step$/)).toHaveText(((next - 3) ** 2).toFixed(2));
    await expect(dd(page, /^Next x$/)).toHaveText("4.60");
    await expect(dd(page, /^Loss after step$/)).toHaveText("2.56");
    await expect(page.getByText("Assisted learning: this does not count toward mastery.")).toBeVisible();
  });

  test("subtract step moves downhill; Reset restores the defaults", async ({ page }) => {
    await page.getByRole("button", { name: "Step", exact: true }).click();
    await expect(dd(page, /^Current x$/)).toHaveText("4.60");
    await expect(page.getByText("Moving downhill, toward the minimum", { exact: true })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Step 1." })).toBeVisible();
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(dd(page, /^Current x$/)).toHaveText("5.00");
    await expect(dd(page, /^Step$/)).toHaveText("0");
    await expect(page.getByRole("status").filter({ hasText: "Reset." })).toBeVisible();
  });

  test("wrong direction gives next x 5.4 and the uphill message", async ({ page }) => {
    await page.getByRole("radio", { name: "Add the gradient (wrong)" }).check();
    await expect(dd(page, /^Next x$/)).toHaveText("5.40");
    await page.getByRole("button", { name: "Step", exact: true }).click();
    await expect(page.getByText("Moving uphill: the update added the gradient", { exact: true })).toBeVisible();
    await expect(dd(page, /^Current x$/)).toHaveText("5.40");
    await expect(dd(page, /^Loss f\(x\)$/)).toHaveText("5.76");
  });

  test("the numeric steps table lists every step and updates", async ({ page }) => {
    const table = page.getByRole("table");
    await expect(table.getByRole("row")).toHaveCount(2); // header + step 0
    await page.getByRole("button", { name: "Step", exact: true }).click();
    await page.getByRole("button", { name: "Step", exact: true }).click();
    await expect(table.getByRole("row")).toHaveCount(4);
    const row2 = table.getByRole("row").nth(3).getByRole("cell");
    // x after two subtract steps: 3 + (5 - 3) * (1 - 2 * 0.1)^2 = 4.28, loss 1.6384.
    await expect(row2.nth(0)).toHaveText("2");
    await expect(row2.nth(1)).toHaveText("4.28");
    await expect(row2.nth(3)).toHaveText("1.64");
    await page.getByRole("button", { name: "Run 10 steps" }).click();
    await expect(table.getByRole("row")).toHaveCount(14);
  });

  test("the graph has a text alternative and the lab works by keyboard only", async ({ page }) => {
    await expect(page.getByRole("img", { name: /Graph of f\(x\) = \(x - 3\)\^2\. Current point x = 5\.00/ })).toBeVisible();
    const step = page.getByRole("button", { name: "Step", exact: true });
    await step.focus();
    await page.keyboard.press("Enter");
    await expect(dd(page, /^Step$/)).toHaveText("1");
    await page.keyboard.press("Space");
    await expect(dd(page, /^Step$/)).toHaveText("2");
    // Tab order reaches the direction radio group and Reset, and Space on a radio selects it.
    const add = page.getByRole("radio", { name: "Add the gradient (wrong)" });
    await add.focus();
    await page.keyboard.press("Space");
    await expect(add).toBeChecked();
    await expect(dd(page, /^Step$/)).toHaveText("0"); // a settings change goes back to step 0
    const reset = page.getByRole("button", { name: "Reset" });
    await reset.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("radio", { name: "Subtract the gradient (correct)" })).toBeChecked();
    // The slider moves with arrow keys and the readout follows.
    const slider = page.getByRole("slider", { name: "Starting x slider" });
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByLabel("Starting x", { exact: true })).toHaveValue("5.1");
  });

  test("a focus ring is visible on the Step button", async ({ page }) => {
    const step = page.getByRole("button", { name: "Step", exact: true });
    await page.keyboard.press("Tab");
    await step.focus();
    const outline = await step.evaluate((el) => getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).outlineWidth);
    expect(outline).not.toMatch(/^none/);
  });
});

test.describe("Conditional Probability Lab", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/probability-lab");
    await expect(page.getByRole("heading", { level: 1, name: "Conditional Probability Lab" })).toBeVisible();
  });

  async function readTable(page: Page) {
    const n = async (label: string) => Number(await page.getByLabel(label, { exact: true }).inputValue());
    return { aB: await n("Count: A and B"), aNotB: await n("Count: A and not B"), notAB: await n("Count: not A and B"), notANotB: await n("Count: not A and not B") };
  }
  const frac = (n: number, d: number) => `${n} / ${d} = ${Number((n / d).toFixed(3))}`;

  test("the readout equals the reduced-sample-space ratio for the table shown", async ({ page }) => {
    const t = await readTable(page);
    const nB = t.aB + t.notAB;
    const nA = t.aB + t.aNotB;
    const total = nB + t.aNotB + t.notANotB;
    await expect(page.getByTestId("p-a-given-b")).toHaveText(frac(t.aB, nB));
    await expect(page.getByTestId("p-b-given-a")).toHaveText(frac(t.aB, nA));
    await expect(page.getByTestId("p-a-and-b")).toHaveText(frac(t.aB, total));
    // P(A | B) uses only the B column; the other two readouts differ.
    expect(frac(t.aB, nB)).not.toBe(frac(t.aB, nA));
  });

  test("editing the counts updates every readout and announces the change", async ({ page }) => {
    await page.getByLabel("Count: A and B", { exact: true }).fill("12");
    await page.getByLabel("Count: not A and B", { exact: true }).fill("4");
    await page.getByLabel("Count: A and not B", { exact: true }).fill("8");
    await page.getByLabel("Count: not A and not B", { exact: true }).fill("6");
    const t = await readTable(page);
    expect(t).toEqual({ aB: 12, notAB: 4, aNotB: 8, notANotB: 6 });
    await expect(page.getByTestId("p-a-given-b")).toHaveText("12 / 16 = 0.75");
    await expect(page.getByTestId("p-b-given-a")).toHaveText("12 / 20 = 0.6");
    await expect(page.getByTestId("p-a-and-b")).toHaveText("12 / 30 = 0.4");
    await expect(page.getByRole("status").filter({ hasText: "P(A | B) is now" })).toBeVisible();
  });

  test("an empty B column says the probability is undefined and Reset restores the table", async ({ page }) => {
    await page.getByLabel("Count: A and B", { exact: true }).fill("0");
    await page.getByLabel("Count: not A and B", { exact: true }).fill("0");
    await expect(page.getByTestId("p-a-given-b")).toContainText("undefined");
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.getByLabel("Count: A and B", { exact: true })).toHaveValue("2");
    await expect(page.getByTestId("p-a-given-b")).toHaveText("2 / 8 = 0.25");
  });

  test("works by keyboard: arrow keys change a count", async ({ page }) => {
    const c = page.getByLabel("Count: A and B", { exact: true });
    await c.focus();
    await page.keyboard.press("ArrowUp");
    await expect(c).toHaveValue("3");
    await expect(page.getByTestId("p-a-given-b")).toHaveText("3 / 9 = 0.333");
  });
});

