import { expect, test, type Page } from "@playwright/test";
import { runGradientLoopToProgress } from "../specs/flows";
import {
  CONVERGENCE_QUOTE,
  OUTAGE_TEXT,
  STUDY_TEXT,
  TARGET,
  TARGET_OPTION,
  TARGET_QUOTE,
  chooseModelMode,
  openConcept,
  pasteAndOpen,
  uploadPdfAndOpen,
} from "./material";

async function expectMappedTarget(page: Page, pageNumber: number): Promise<void> {
  const dialog = await openConcept(page, TARGET);
  await expect(dialog.getByRole("region", { name: "Diagnosis support" }).getByText("Diagnosis available")).toBeVisible();
  const quotes = dialog.getByRole("region", { name: "Quotes from your material" });
  await expect(quotes.getByText(new RegExp(TARGET_QUOTE.replace(/[*]/g, "\\*")))).toBeVisible();
  await expect(quotes.getByText(`Page ${pageNumber}`).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("pasted gradient descent notes: the extracted concept is mapped and the full diagnosis workflow completes", async ({ page }) => {
  expect(STUDY_TEXT.length).toBeGreaterThanOrEqual(600);
  await pasteAndOpen(page);
  await expect(page.getByText("Reads your own PDF or text with an AI model.")).toHaveCount(0); // we are past the start page
  await expectMappedTarget(page, 1);
  await runGradientLoopToProgress(page, { conceptOption: TARGET_OPTION });
  await expect(page.getByText(/Your answers suggest: Update direction|Your answers suggest:/)).toBeVisible();
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
});

test("uploaded PDF: the same full workflow, with the source page of the excerpt", async ({ page, request }) => {
  test.setTimeout(150_000);
  const health = (await (await request.get("http://localhost:8765/api/v1/health")).json()) as { pdf_upload: string };
  test.skip(health.pdf_upload !== "enabled", `PDF text extraction is ${health.pdf_upload} on this machine (the PDF worker child process is not available)`);
  await uploadPdfAndOpen(page);
  await expectMappedTarget(page, 1);
  await runGradientLoopToProgress(page, { conceptOption: TARGET_OPTION });
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
});

test("an extracted concept without a built-in check is 'Source-based learning only' but its source detail is readable", async ({ page }) => {
  await pasteAndOpen(page);
  const row = page.getByRole("button", { name: /^Convergence/ });
  await expect(row).toContainText("Source-based learning only");
  const dialog = await openConcept(page, "Convergence");
  const support = dialog.getByRole("region", { name: "Diagnosis support" });
  await expect(support.getByText("Source-based learning only")).toBeVisible();
  await expect(support.getByRole("button")).toHaveCount(0); // nothing to confirm
  await expect(dialog.getByText("The parameter values stop changing noticeably as iterations grow.")).toBeVisible(); // definition
  await expect(dialog.getByRole("region", { name: "Quotes from your material" }).getByText(CONVERGENCE_QUOTE)).toBeVisible();
  await expect(dialog.getByText("Page 1").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  // Baseline: the concept is offered but diagnosis is unavailable, with an explanation instead of an assessment.
  await page.getByLabel("Concept to work on").selectOption({ label: "Convergence" });
  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("We can show you what your material says about this concept, but we cannot check your understanding of it yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start assessment" })).toHaveCount(0);
});

test("the PDF source page is kept for a concept on page 2", async ({ page, request }) => {
  const health = (await (await request.get("http://localhost:8765/api/v1/health")).json()) as { pdf_upload: string };
  test.skip(health.pdf_upload !== "enabled", `PDF text extraction is ${health.pdf_upload} on this machine`);
  await uploadPdfAndOpen(page);
  const dialog = await openConcept(page, "Convergence");
  await expect(dialog.getByRole("region", { name: "Quotes from your material" }).getByText(CONVERGENCE_QUOTE)).toBeVisible();
  await expect(dialog.getByText("Page 2").first()).toBeVisible();
});

test("an ambiguous variant needs confirmation, offers a button only for its candidate, and confirming enables diagnosis", async ({ page }) => {
  await pasteAndOpen(page);
  const name = "Stochastic gradient descent";
  await expect(page.getByRole("button", { name: new RegExp(`^${name}`) })).toContainText("Needs your confirmation");
  const dialog = await openConcept(page, name);
  const support = dialog.getByRole("region", { name: "Diagnosis support" });
  await expect(support.getByText("Needs your confirmation")).toBeVisible();
  const confirm = support.getByRole("button");
  await expect(confirm).toHaveCount(1);
  await expect(confirm).toHaveText("Confirm this is gradient descent");
  await confirm.click();
  await expect(support.getByText(/^Saved\./)).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  // The learner can now pick it and start the assessment.
  const select = page.getByLabel("Concept to work on");
  const options = await select.locator("option").allInnerTexts();
  expect(options.join("|")).toContain(name);
  await select.selectOption({ index: options.findIndex((o) => o.startsWith(name)) });
  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start assessment" })).toBeVisible();
});

test("an ambiguous variant cannot start an assessment before it is confirmed", async ({ page }) => {
  await pasteAndOpen(page);
  await page.getByLabel("Concept to work on").selectOption({ label: "Stochastic gradient descent" });
  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText(/could match more than one built-in topic/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start assessment" })).toHaveCount(0);
});

test("when the model cannot be reached the learner sees a friendly message and the sample still works", async ({ page }) => {
  await chooseModelMode(page);
  await page.getByLabel("Study material").fill(OUTAGE_TEXT);
  await page.getByRole("button", { name: "Use pasted text" }).click();
  await expect(page.getByText("The AI model could not be reached right now. You can use the built-in sample instead, or try again later.")).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("button", { name: "Use the built-in sample (gradient descent)" }).click();
  await expect(page).toHaveURL(/\/session\//);
  await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
});

