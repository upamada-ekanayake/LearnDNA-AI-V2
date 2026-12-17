import { expect, test } from "@playwright/test";
import { remediateAndPractice } from "./flows";
import {
  answerProbabilityProbes,
  answerProbabilityTransferCorrectly,
  fillProbabilityMain,
  mainAnswer,
  parseTable,
  startProbabilityDiagnostic,
} from "./probability-helpers";

test("probability sample: reversed-condition answer is diagnosed, remediated and verified on a new problem", async ({ page }) => {
  const diagnostic = await startProbabilityDiagnostic(page);
  // The numbers come from the rendered table, not from constants.
  const t = parseTable(await diagnostic.innerText());
  const wrong = mainAnswer(t, "reversed");
  const right = mainAnswer(t, "correct");
  expect(wrong.result).not.toBe(right.result);
  await fillProbabilityMain(diagnostic, wrong, `The favourable count is ${wrong.num} out of ${wrong.den}, so P(A | B) = ${wrong.result}.`);
  await answerProbabilityProbes(page, "reversed");
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  await expect(conclusion.getByText("Most supported cause")).toBeVisible();
  await expect(conclusion.getByText(/Most supported cause: Reversed conditional probability/)).toBeVisible();
  await expect(conclusion.getByText(/not a formal assessment/)).toBeVisible();
  await remediateAndPractice(page, "skip");
  await answerProbabilityTransferCorrectly(page);
  await page.getByRole("button", { name: "See your progress" }).click();
  await expect(page.getByRole("heading", { name: "Your progress" })).toBeVisible();
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
  await expect(page.getByText(/Your answers suggest: Reversed conditional probability/)).toBeVisible();
});


test("probability sample: probes answered with unrelated numbers give an inconclusive reading, never a most supported cause", async ({ page }) => {
  const diagnostic = await startProbabilityDiagnostic(page);
  const t = parseTable(await diagnostic.innerText());
  const wrong = mainAnswer(t, "reversed");
  await fillProbabilityMain(diagnostic, wrong, `The favourable count is ${wrong.num} out of ${wrong.den}.`);
  await answerProbabilityProbes(page, "noise");
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  await expect(conclusion).toBeVisible();
  await expect(conclusion.getByText(/Inconclusive:/)).toBeVisible();
  await expect(conclusion.getByText("Most supported cause")).toHaveCount(0);
});


