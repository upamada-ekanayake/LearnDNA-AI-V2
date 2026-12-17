import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { answerProbes } from "../specs/helpers";
import { answerGradientTransferCorrectly, remediateAndPractice, startGradientDiagnostic, submitStudentAAnswer } from "../specs/flows";
import { TARGET, TARGET_OPTION, openConcept, pasteAndOpen } from "./material";

// Phase 06: written to ignored scratch output so the archived Phase 05 evidence in docs/screenshots/phase05 is not overwritten.
const SHOTS = path.resolve(__dirname, "..", "test-results", "legacy-shots", "phase05-fake-ai");
mkdirSync(SHOTS, { recursive: true });

test.use({ viewport: { width: 1280, height: 3000 } });

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: true });
}

test("uploaded material screens: concept map, diagnosis, remediation and progress", async ({ page }) => {
  await pasteAndOpen(page);
  // The list shows the badge on every concept. The open panel shows the verified excerpt and its page.
  await openConcept(page, TARGET);
  await expect(page.getByRole("dialog").getByRole("region", { name: "Diagnosis support" }).getByText("Diagnosis available")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Page 1").first()).toBeVisible();
  await shot(page, "p5-01-upload-concept-map-mapped.png");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

  const diagnostic = await startGradientDiagnostic(page, TARGET_OPTION);
  await submitStudentAAnswer(diagnostic);
  await answerProbes(page);
  await expect(page.getByRole("region", { name: "What your answers suggest" }).getByText("Most supported cause")).toBeVisible();
  await shot(page, "p5-02-upload-diagnosis-conclusion.png");
  await remediateAndPractice(page, "skip");
  // remediateAndPractice moves through the lesson; capture the lesson before skipping next time.
  await answerGradientTransferCorrectly(page);
  await page.getByRole("button", { name: "See your progress" }).click();
  await expect(page.getByRole("heading", { name: "Your progress" })).toBeVisible();
  await shot(page, "p5-04-upload-progress.png");
});

test("uploaded material remediation screen", async ({ page }) => {
  await pasteAndOpen(page);
  const diagnostic = await startGradientDiagnostic(page, TARGET_OPTION);
  await submitStudentAAnswer(diagnostic);
  await answerProbes(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue to practice" })).toBeVisible();
  await shot(page, "p5-03-upload-remediation.png");
});

test("unsupported and ambiguous badges side by side", async ({ page }) => {
  await pasteAndOpen(page);
  await expect(page.getByRole("button", { name: /^Convergence/ })).toContainText("Source-based learning only");
  await expect(page.getByRole("button", { name: /^Stochastic gradient descent/ })).toContainText("Needs your confirmation");
  await expect(page.getByRole("button", { name: new RegExp(`^${TARGET}`) })).toContainText("Diagnosis available");
  await openConcept(page, "Stochastic gradient descent");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Confirm this is gradient descent" })).toBeVisible();
  await shot(page, "p5-05-unsupported-and-ambiguous-badges.png");
});


