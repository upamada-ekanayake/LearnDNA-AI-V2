import { expect, test } from "@playwright/test";
import { answerProbes, fillAndSubmit, openSampleSession, parseProblem, round } from "./helpers";

test("sample flow in built-in mode ends with the transfer verdict", async ({ page }) => {
  await openSampleSession(page);
  await expect(page.getByText("Built-in only mode. No text leaves this app.")).toBeVisible();

  // Baseline rating for the target concept.
  await expect(page.getByRole("heading", { name: "About you" })).toBeVisible();
  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // Either the lesson (beginner) or the start button appears.
  const start = page.getByRole("button", { name: "Start assessment" });
  const lesson = page.getByRole("heading", { name: "Learn the idea" });
  await expect(start.or(lesson)).toBeVisible();
  if (await lesson.isVisible()) {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(start).toBeVisible();
  }
  await start.click();

  // Student A answers 5.4 with a sign-flipped derivative.
  const diagnostic = page.getByRole("form", { name: "Diagnostic" });
  await expect(diagnostic).toBeVisible();
  const problem = parseProblem(await diagnostic.innerText());
  expect(problem).toEqual({ c: 3, x0: 5, lr: 0.1 });
  await fillAndSubmit(diagnostic, {
    answer: 5.4,
    derivative: -4,
    operation: "Subtract",
    reasoning: "The derivative is -4, so x_new = 5 - 0.1 * -4 = 5.4.",
  });

  await answerProbes(page);
  await expect(page.getByRole("region", { name: "What your answers suggest" }).getByText("Most supported cause")).toBeVisible();

  // Remediation, then skip practice.
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Fix it/ })).toBeVisible();
  await page.getByRole("button", { name: "Continue to practice" }).click();
  await page.getByRole("button", { name: "Skip practice" }).click();

  // Independent check with correct values for the shown prompt.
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

  await page.getByRole("button", { name: "See your progress" }).click();
  await expect(page.getByRole("heading", { name: "Your progress" })).toBeVisible();
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
});
