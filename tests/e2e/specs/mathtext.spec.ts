import { expect, test, type Page } from "@playwright/test";
import { openSampleSession } from "./helpers";
import { startGradientDiagnostic, submitStudentAAnswer } from "./flows";
import { answerProbes } from "./helpers";

// No raw dollar-delimited or backslash LaTeX markup may reach the reader.
const RAW_MATH = /\$|\\\(|\\\)|\\\[|\\\]|\\frac|\\cdot|\\text|\\left|\\right|\\sum/;

async function expectNoRawMath(page: Page): Promise<void> {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(RAW_MATH);
}

test("the lab formula is shown as notation and announced through its plain-text alternative", async ({ page }) => {
  await page.goto("/lab");
  const formula = page.locator("section p", { has: page.locator("sup") }).first();
  await expect(formula).toBeVisible();
  // Visible copy is hidden from assistive technology, the visually hidden copy is the plain text.
  await expect(formula.locator("span[aria-hidden='true']").first()).toContainText("f(x)");
  await expect(formula.locator("sup")).toHaveText("2");
  await expect(formula.locator("span.sr-only")).toHaveText("f(x) = (x - 3)^2");
  await expectNoRawMath(page);
});

test("the conditional probability lab keeps P(A | B) readable and free of raw markup", async ({ page }) => {
  await page.goto("/probability-lab");
  await expect(page.getByText("P(A | B) = P(A and B) / P(B)").first()).toBeAttached();
  await expectNoRawMath(page);
});

test("the beginner lesson contains no raw LaTeX", async ({ page }) => {
  await openSampleSession(page);
  // Rating 1 (never seen it) shows the teaching view before the assessment.
  await page.getByRole("radio", { name: /Never seen it/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Learn the idea" })).toBeVisible();
  await expectNoRawMath(page);
  const alt = page.locator("main span.sr-only");
  for (const el of await alt.all()) expect(await el.innerText()).not.toMatch(RAW_MATH);
});

test("the remediation lesson formulas have a visually hidden plain-text alternative", async ({ page }) => {
  await openSampleSession(page);
  const diagnostic = await startGradientDiagnostic(page);
  await submitStudentAAnswer(diagnostic);
  await answerProbes(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue to practice" })).toBeVisible();
  await expectNoRawMath(page);
  const formatted = page.locator("main span:has(> span[aria-hidden='true'] + span.sr-only)");
  expect(await formatted.count()).toBeGreaterThan(0);
  for (const el of await formatted.all()) {
    const plain = (await el.locator("> span.sr-only").innerText()).trim();
    expect(plain.length).toBeGreaterThan(0);
    expect(plain).not.toMatch(RAW_MATH);
  }
  // Superscripts and subscripts only appear inside the aria-hidden copy.
  const exposed = await page.locator("main sup:not([aria-hidden='true'] *), main sub:not([aria-hidden='true'] *)").count();
  expect(exposed).toBe(0);
});

