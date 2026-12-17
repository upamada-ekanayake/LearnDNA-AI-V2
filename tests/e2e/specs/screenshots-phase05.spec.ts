import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { openSampleSession, answerProbes, chooseConfidence, runBoth } from "./helpers";
import { remediateAndPractice, runGradientLoopToProgress } from "./flows";
import {
  answerProbabilityProbes,
  answerProbabilityTransferCorrectly,
  fillProbabilityMain,
  mainAnswer,
  parseTable,
  startProbabilityDiagnostic,
} from "./probability-helpers";

// Phase 06: written to ignored scratch output so the archived Phase 05 evidence in docs/screenshots/phase05 is not overwritten.
export const SHOTS = path.resolve(__dirname, "..", "test-results", "legacy-shots", "phase05");
mkdirSync(SHOTS, { recursive: true });

test.use({ viewport: { width: 1280, height: 3000 } });

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: true });
}

test("probability sample: solve, conclusion and remediation screens", async ({ page }) => {
  const diagnostic = await startProbabilityDiagnostic(page);
  const t = parseTable(await diagnostic.innerText());
  const wrong = mainAnswer(t, "reversed");
  await diagnostic.getByLabel("Your answer", { exact: true }).fill(String(wrong.result));
  await diagnostic.getByLabel("Outcomes where both A and B happen", { exact: true }).fill(String(wrong.num));
  await diagnostic.getByLabel("Outcomes in the sample space you used", { exact: true }).fill(String(wrong.den));
  await diagnostic.getByLabel(/^Explain your thinking/).fill(`The favourable count is ${wrong.num} out of ${wrong.den}, so P(A | B) = ${wrong.result}.`);
  await chooseConfidence(diagnostic);
  await shot(page, "p5-06-probability-sample-solve.png");
  await diagnostic.getByRole("button", { name: "Submit answer" }).click();
  await answerProbabilityProbes(page, "reversed");
  await expect(page.getByRole("region", { name: "What your answers suggest" }).getByText("Most supported cause")).toBeVisible();
  await shot(page, "p5-07-probability-conclusion.png");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue to practice" })).toBeVisible();
  await shot(page, "p5-08-probability-remediation.png");
});

test("probability demo comparison with two learners and the same wrong answer", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/demo");
  await page.getByRole("radio", { name: "Probability" }).check();
  await page.getByRole("button", { name: "Start demo" }).click();
  await runBoth(page);
  await expect(page.getByRole("table").filter({ hasText: "Measure" })).toBeVisible({ timeout: 30_000 });
  await shot(page, "p5-09-probability-demo-comparison.png");
});

test("probability uncertain case screen", async ({ page }) => {
  const diagnostic = await startProbabilityDiagnostic(page);
  const t = parseTable(await diagnostic.innerText());
  const wrong = mainAnswer(t, "reversed");
  await fillProbabilityMain(diagnostic, wrong, `The favourable count is ${wrong.num} out of ${wrong.den}.`);
  await answerProbabilityProbes(page, "noise");
  await expect(page.getByText(/Inconclusive:/)).toBeVisible();
  await shot(page, "p5-10-probability-uncertain-inconclusive.png");
});

test("gradient descent lab screens", async ({ page }) => {
  await page.goto("/lab");
  await expect(page.getByRole("heading", { level: 1, name: "Gradient Descent Lab" })).toBeVisible();
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await shot(page, "p5-11-gradient-lab-desktop.png");
  await page.getByRole("button", { name: "Reset" }).click();
  await page.getByRole("radio", { name: "Add the gradient (wrong)" }).check();
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await expect(page.getByText("Moving uphill: the update added the gradient", { exact: true })).toBeVisible();
  await shot(page, "p5-12-gradient-lab-wrong-direction.png");
});

test("gradient descent lab at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/lab");
  await expect(page.getByRole("heading", { level: 1, name: "Gradient Descent Lab" })).toBeVisible();
  await page.getByRole("button", { name: "Step", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await shot(page, "p5-13-gradient-lab-mobile-320.png");
});

test("conditional probability lab screen", async ({ page }) => {
  await page.goto("/probability-lab");
  await expect(page.getByRole("heading", { level: 1, name: "Conditional Probability Lab" })).toBeVisible();
  await page.getByLabel("Count: A and B", { exact: true }).fill("12");
  await expect(page.getByTestId("p-a-given-b")).toHaveText("12 / 18 = 0.667");
  await shot(page, "p5-14-probability-lab.png");
});

test("teach-back feedback, uncertain feedback and progress with teach-back", async ({ page }) => {
  await openSampleSession(page);
  await runGradientLoopToProgress(page);
  const card = page.getByRole("region", { name: "Teach it back (optional)" });
  const box = card.getByLabel("Explain it in your own words");
  await box.fill(
    "Gradient descent subtracts the gradient from x, because the gradient is the slope and points uphill. " +
      "I also think I add the gradient sometimes, so x_new = x_old + lr * gradient. The learning rate scales each step.",
  );
  await card.getByRole("button", { name: "Submit explanation" }).click();
  await expect(page.getByRole("region", { name: "Teach-back feedback" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What you got right" })).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await shot(page, "p5-15-teachback-feedback.png");
  await box.fill("asdf qwer zxcv lorem ipsum dolor sit amet blah blah blah");
  await card.getByRole("button", { name: "Submit explanation" }).click();
  await expect(page.getByText("We are not sure about this result")).toBeVisible();
  await shot(page, "p5-16-teachback-uncertain.png");
  await box.fill("Gradient descent subtracts the gradient. The learning rate scales each step, and we repeat until x converges to the minimum.");
  await card.getByRole("button", { name: "Submit explanation" }).click();
  await expect(page.getByRole("heading", { name: "What you got right" })).toBeVisible();
  await shot(page, "p5-17-progress-with-teachback.png");
});

// Keep unused imports referenced so the helpers stay available for later screenshots.
void [answerProbes, remediateAndPractice, answerProbabilityTransferCorrectly];


