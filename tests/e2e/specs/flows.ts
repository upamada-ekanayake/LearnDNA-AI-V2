import { expect, type Locator, type Page } from "@playwright/test";
import { answerProbes, chooseConfidence, fillAndSubmit, parseProblem, round } from "./helpers";

/** From the "About you" step: pick the concept (when a label is given), rate it, go through the lesson and start. */
export async function startGradientDiagnostic(page: Page, conceptOption?: string): Promise<Locator> {
  await expect(page.getByRole("heading", { name: "About you" })).toBeVisible();
  if (conceptOption) await page.getByLabel("Concept to work on").selectOption({ label: conceptOption });
  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const start = page.getByRole("button", { name: "Start assessment" });
  const lesson = page.getByRole("heading", { name: "Learn the idea" });
  await expect(start.or(lesson)).toBeVisible();
  if (await lesson.isVisible()) {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(start).toBeVisible();
  }
  await start.click();
  const diagnostic = page.getByRole("form", { name: "Diagnostic" });
  await expect(diagnostic).toBeVisible();
  return diagnostic;
}

/** Student A: derivative -4 with the wrong sign, subtract, new x 5.4. */
export async function submitStudentAAnswer(diagnostic: Locator): Promise<void> {
  const problem = parseProblem(await diagnostic.innerText());
  expect(problem).toEqual({ c: 3, x0: 5, lr: 0.1 });
  await fillAndSubmit(diagnostic, {
    answer: 5.4,
    derivative: -4,
    operation: "Subtract",
    reasoning: "The derivative is -4, so x_new = 5 - 0.1 * -4 = 5.4.",
  });
}

/** After probes: conclusion, remediation, then either skip the practice or work through it. */
export async function remediateAndPractice(page: Page, mode: "skip" | "complete"): Promise<void> {
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fix it", exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Continue to practice" }).click();
  await expect(page.getByRole("heading", { name: "Assisted practice" })).toBeVisible();
  if (mode === "skip") {
    await page.getByRole("button", { name: "Skip practice" }).click();
    return;
  }
  await completePractice(page);
}

/** Answers practice items (any number is fine, practice is not scored) until the server reports practice complete. */
export async function completePractice(page: Page): Promise<void> {
  const done = page.getByText("Practice complete");
  for (let i = 0; i < 8; i += 1) {
    const form = page.getByRole("form");
    await expect(done.or(form)).toBeVisible({ timeout: 20_000 });
    if (await done.isVisible()) return;
    await form.getByLabel("Your answer", { exact: true }).fill("1");
    await form.getByLabel(/^Explain your thinking/).fill("I am just trying the practice problem.");
    await chooseConfidence(form, "3 Somewhat sure");
    await form.getByRole("button", { name: "Submit answer" }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await expect(done).toBeVisible();
}

/** Independent check for the gradient descent template, answered correctly. */
export async function answerGradientTransferCorrectly(page: Page): Promise<void> {
  const transfer = page.getByRole("form", { name: "Independent check" });
  await expect(transfer).toBeVisible();
  const t = parseProblem(await transfer.innerText());
  const g = 2 * (t.x0 - t.c);
  const x1 = round(t.x0 - t.lr * g);
  await fillAndSubmit(transfer, {
    answer: x1,
    derivative: round(g),
    operation: "Subtract",
    reasoning: `The derivative is ${round(g)}, so x_new = ${t.x0} - ${t.lr} * ${round(g)}.`,
  });
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
}

/** Full gradient descent loop from the baseline step to the progress page. */
export async function runGradientLoopToProgress(
  page: Page,
  opts: { conceptOption?: string; practice?: "skip" | "complete" } = {},
): Promise<void> {
  const diagnostic = await startGradientDiagnostic(page, opts.conceptOption);
  await submitStudentAAnswer(diagnostic);
  await answerProbes(page);
  await expect(page.getByRole("region", { name: "What your answers suggest" }).getByText("Most supported cause")).toBeVisible();
  await remediateAndPractice(page, opts.practice ?? "skip");
  if (opts.practice === "complete") await page.getByRole("button", { name: "Continue to the independent check" }).click();
  await answerGradientTransferCorrectly(page);
  await page.getByRole("button", { name: "See your progress" }).click();
  await expect(page.getByRole("heading", { name: "Your progress" })).toBeVisible();
}

/** The "after the independent check" mastery percentage on the progress page. */
export async function readAfterMastery(page: Page): Promise<number> {
  const card = page.locator("h4", { hasText: "After the independent check" }).locator("xpath=..");
  const text = await card.first().innerText();
  const m = /(\d+)%/.exec(text);
  if (!m) throw new Error(`No mastery percentage in: ${text}`);
  return Number(m[1]);
}
