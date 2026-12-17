import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openSampleSession, settleAnimations } from "./helpers";
import { runGradientLoopToProgress } from "./flows";

const TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

async function expectNoViolations(page: Page): Promise<void> {
  await settleAnimations(page);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const report = violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(report, JSON.stringify(report, null, 2)).toEqual([]);
}

test("Gradient Descent Lab has no axe violations, also after stepping in the wrong direction", async ({ page }) => {
  await page.goto("/lab");
  await expect(page.getByRole("heading", { level: 1, name: "Gradient Descent Lab" })).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole("radio", { name: "Add the gradient (wrong)" }).check();
  await page.getByRole("button", { name: "Run 10 steps" }).click();
  await expect(page.getByText("Moving uphill: the update added the gradient", { exact: true })).toBeVisible();
  await expectNoViolations(page);
});

test("Conditional Probability Lab has no axe violations", async ({ page }) => {
  await page.goto("/probability-lab");
  await expect(page.getByRole("heading", { level: 1, name: "Conditional Probability Lab" })).toBeVisible();
  await expectNoViolations(page);
});

test("mapping badges: the concept list and the open concept panel have no axe violations", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: /Built-in only/ }).check();
  await page.getByRole("button", { name: "Use the built-in sample (probability)" }).click();
  await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
  await page.getByRole("tab", { name: "List" }).click();
  await expect(page.getByText("Diagnosis available", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Source-based learning only", { exact: true }).first()).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole("button", { name: /^Conditional probability/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("region", { name: "Diagnosis support" })).toBeVisible();
  await expectNoViolations(page);
});

test("teach-back card with feedback has no axe violations", async ({ page }) => {
  await openSampleSession(page);
  await runGradientLoopToProgress(page);
  const card = page.getByRole("region", { name: "Teach it back (optional)" });
  await expectNoViolations(page); // empty card, short-text error state follows
  await card.getByLabel("Explain it in your own words").fill("short");
  await card.getByRole("button", { name: "Submit explanation" }).click();
  await expect(card.getByText(/Write at least 20 characters/)).toBeVisible();
  await expectNoViolations(page);
  await card
    .getByLabel("Explain it in your own words")
    .fill("To update x I add the gradient, so x_new = x_old + lr * gradient. The learning rate scales the step.");
  await card.getByRole("button", { name: "Submit explanation" }).click();
  await expect(page.getByRole("region", { name: "Teach-back feedback" })).toBeVisible();
  await expectNoViolations(page);
});

test("teach-back uncertain state has no axe violations", async ({ page }) => {
  await openSampleSession(page);
  await runGradientLoopToProgress(page);
  const card = page.getByRole("region", { name: "Teach it back (optional)" });
  await card.getByLabel("Explain it in your own words").fill("asdf qwer zxcv lorem ipsum dolor sit amet blah blah blah");
  await card.getByRole("button", { name: "Submit explanation" }).click();
  await expect(page.getByText("We are not sure about this result")).toBeVisible();
  await expectNoViolations(page);
});
