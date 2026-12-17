import { expect, test, type Page } from "@playwright/test";
import { answerProbes } from "./helpers";
import { openSampleSession } from "./helpers";
import { readAfterMastery, remediateAndPractice, runGradientLoopToProgress, startGradientDiagnostic, submitStudentAAnswer } from "./flows";
import {
  answerProbabilityProbes,
  answerProbabilityTransferCorrectly,
  fillProbabilityMain,
  mainAnswer,
  parseTable,
  startProbabilityDiagnostic,
} from "./probability-helpers";

const CORRECT =
  "Gradient descent subtracts the gradient from x, because the gradient is the slope and points uphill. " +
  "The learning rate scales the size of each step, and we repeat the update until x converges near the minimum.";
const ADDS_GRADIENT =
  "To update x, I add the gradient to x each time, so x_new = x_old + lr * gradient. The learning rate scales the step.";
const GIBBERISH = "asdf qwer zxcv lorem ipsum dolor sit amet blah blah blah blah";

async function toGradientProgress(page: Page): Promise<void> {
  await openSampleSession(page);
  await runGradientLoopToProgress(page);
}

const card = (page: Page) => page.getByRole("region", { name: "Teach it back (optional)" });
async function submit(page: Page, text: string): Promise<void> {
  await card(page).getByLabel("Explain it in your own words").fill(text);
  await card(page).getByRole("button", { name: "Submit explanation" }).click();
}
const feedback = (page: Page) => page.getByRole("region", { name: "Teach-back feedback" });

test("teach-back after practice: a correct explanation is praised but never counted as mastery", async ({ page }) => {
  await openSampleSession(page);
  const diagnostic = await startGradientDiagnostic(page);
  await submitStudentAAnswer(diagnostic);
  await answerProbes(page);
  await remediateAndPractice(page, "complete");
  await expect(card(page)).toBeVisible();
  await expect(card(page).getByText("Teach-back is a practice activity. It does not count toward your mastery score.")).toBeVisible();
  await submit(page, CORRECT);
  await expect(feedback(page)).toBeVisible();
  await expect(feedback(page).getByRole("heading", { name: "What you got right" })).toBeVisible();
  await expect(feedback(page).getByText(/Checked with built-in rules\./)).toBeVisible();
  await expect(feedback(page).getByText(/Estimated coverage of the key ideas: \d+%/)).toBeVisible();
  await expect(feedback(page)).toHaveAttribute("data-uncertain", "false");
  await expect(page.getByText(/mastered|mastery achieved|you have mastered|diagnosed/i)).toHaveCount(0);
  // The page can continue to the independent check afterwards.
  await expect(page.getByRole("button", { name: "Continue to the independent check" })).toBeEnabled();
});

test("teach-back on the progress page: a correct explanation gets 'What you got right'", async ({ page }) => {
  await toGradientProgress(page);
  await submit(page, CORRECT);
  await expect(feedback(page).getByRole("heading", { name: "What you got right" })).toBeVisible();
  await expect(feedback(page).getByText(/You wrote:/).first()).toBeVisible();
  await expect(feedback(page).getByRole("heading", { name: "Things that may still be mixed up" })).toHaveCount(0);
});

test("teach-back: an explanation that adds the gradient shows 'Things that may still be mixed up'", async ({ page }) => {
  await toGradientProgress(page);
  await submit(page, ADDS_GRADIENT);
  await expect(feedback(page).getByRole("heading", { name: "Things that may still be mixed up" })).toBeVisible();
  await expect(feedback(page).getByText(/moves the point uphill/)).toBeVisible();
  await expect(feedback(page).getByText(/You wrote:/).first()).toBeVisible();
});

test("teach-back: a too-short text shows validation and sends nothing", async ({ page }) => {
  await toGradientProgress(page);
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/teachback")) posts += 1;
  });
  await submit(page, "too short");
  const box = card(page).getByLabel("Explain it in your own words");
  await expect(card(page).getByText("Write at least 20 characters so there is something to check.")).toBeVisible();
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await expect(feedback(page)).toHaveCount(0);
  expect(posts).toBe(0);
});

test("teach-back: gibberish gets 'We are not sure about this result' and no claim of mastery", async ({ page }) => {
  await toGradientProgress(page);
  await submit(page, GIBBERISH);
  await expect(feedback(page).getByText("We are not sure about this result")).toBeVisible();
  await expect(feedback(page)).toHaveAttribute("data-uncertain", "true");
  await expect(feedback(page).getByRole("heading", { name: "What you got right" })).toHaveCount(0);
});

test("teach-back leaves the mastery number on the progress page unchanged", async ({ page }) => {
  await toGradientProgress(page);
  const before = await readAfterMastery(page);
  await submit(page, CORRECT);
  await expect(feedback(page)).toBeVisible();
  await submit(page, ADDS_GRADIENT);
  await expect(feedback(page).getByRole("heading", { name: "Things that may still be mixed up" })).toBeVisible();
  expect(await readAfterMastery(page)).toBe(before);
  // A fresh load of the same page (server side state) shows the same number.
  await page.reload();
  await expect(page.getByRole("heading", { name: /Your progress|Session summary/ })).toBeVisible();
  expect(await readAfterMastery(page)).toBe(before);
});

test("teach-back for probability: treating P(A | B) and P(B | A) as the same is flagged", async ({ page }) => {
  const diagnostic = await startProbabilityDiagnostic(page);
  const t = parseTable(await diagnostic.innerText());
  const wrong = mainAnswer(t, "reversed");
  await fillProbabilityMain(diagnostic, wrong, `The favourable count is ${wrong.num} out of ${wrong.den}.`);
  await answerProbabilityProbes(page, "reversed");
  await remediateAndPractice(page, "skip");
  await answerProbabilityTransferCorrectly(page);
  await page.getByRole("button", { name: "See your progress" }).click();
  await submit(page, "I think P(A | B) is the same as P(B | A), so you can divide in either order.");
  await expect(feedback(page).getByRole("heading", { name: "Things that may still be mixed up" })).toBeVisible();
  await expect(feedback(page).getByText(/treats P\(A \| B\) and P\(B \| A\) as the same/)).toBeVisible();
});
