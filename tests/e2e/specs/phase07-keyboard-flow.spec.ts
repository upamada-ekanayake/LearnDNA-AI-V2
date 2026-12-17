import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseProblem, probeAnswer, round, SAMPLE_BUTTON } from "./helpers";

// Phase 07: the whole guided gradient descent flow driven only by keyboard events (no mouse click, no fill()).
const OUT = path.resolve(__dirname, "..", "..", "..", "docs", "screenshots", "phase07");
mkdirSync(OUT, { recursive: true });
const focusLost: string[] = [];

async function press(page: Page, target: Locator, key: "Enter" | "Space"): Promise<void> {
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press(key);
}
async function typeInto(page: Page, field: Locator, text: string): Promise<void> {
  await field.focus();
  await expect(field).toBeFocused();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(text);
}
async function submitByKeyboard(page: Page, form: Locator, a: { answer: number; derivative?: number; operation?: "Subtract" | "Add"; reasoning: string }) {
  await typeInto(page, form.getByLabel("Your answer", { exact: true }), String(a.answer));
  if (a.derivative !== undefined) {
    await typeInto(page, form.getByLabel("Gradient f'(x)", { exact: true }), String(a.derivative));
    await press(page, form.getByRole("radio", { name: a.operation ?? "Subtract" }), "Space");
  }
  await typeInto(page, form.getByLabel(/^Explain your thinking/), a.reasoning);
  await press(page, form.getByRole("radio", { name: "4 Fairly sure" }), "Space");
  await expect(form.getByRole("radio", { name: "4 Fairly sure" })).toBeChecked();
  await press(page, form.getByRole("button", { name: "Submit answer" }), "Enter");
}
async function noteFocus(page: Page, where: string): Promise<void> {
  await page.waitForTimeout(250);
  const onBody = await page.evaluate(() => document.activeElement === document.body || document.activeElement === document.documentElement);
  if (onBody) focusLost.push(where);
}

test("the complete guided flow works with the keyboard alone and focus never falls to the page body after a step change", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await press(page, page.getByRole("button", { name: SAMPLE_BUTTON }), "Enter");
  await expect(page.getByRole("heading", { name: "About you" })).toBeVisible();
  await noteFocus(page, "after opening the sample");
  await press(page, page.getByRole("radio", { name: /Fairly confident/ }), "Space");
  await expect(page.getByRole("radio", { name: /Fairly confident/ })).toBeChecked();
  await page.waitForTimeout(500);
  await press(page, page.getByRole("button", { name: "Continue", exact: true }), "Enter");
  const start = page.getByRole("button", { name: "Start assessment" });
  const lesson = page.getByRole("heading", { name: "Learn the idea" });
  await expect(start.or(lesson)).toBeVisible();
  if (await lesson.isVisible()) {
    await press(page, page.getByRole("button", { name: "Continue", exact: true }), "Enter");
    await expect(start).toBeVisible();
  }
  await noteFocus(page, "before Start assessment");
  await press(page, start, "Enter");
  const diagnostic = page.getByRole("form", { name: "Diagnostic" });
  await expect(diagnostic).toBeVisible();
  await noteFocus(page, "diagnostic form shown");
  expect(parseProblem(await diagnostic.innerText())).toEqual({ c: 3, x0: 5, lr: 0.1 });
  await submitByKeyboard(page, diagnostic, { answer: 5.4, derivative: -4, operation: "Subtract", reasoning: "The derivative is -4, so x_new = 5 - 0.1 * -4 = 5.4." });
  // Probes until the conclusion.
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  // Wait until the diagnostic form is gone, then answer each probe once its prompt has rendered.
  const diagHandle = await diagnostic.elementHandle();
  await expect.poll(async () => diagHandle?.evaluate((el) => el.isConnected) ?? false, { timeout: 20_000 }).toBe(false);
  const parsable = (text: string): boolean => {
    try {
      probeAnswer(text);
      return true;
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 8; i += 1) {
    await expect
      .poll(async () => ((await conclusion.first().isVisible()) ? "c" : (await page.getByRole("form").count()) === 1 && parsable(await page.getByRole("form").innerText()) ? "p" : "w"), { timeout: 20_000 })
      .not.toBe("w");
    if (await conclusion.first().isVisible()) break;
    const form = page.getByRole("form");
    const text = await form.innerText();
    const handle = await form.elementHandle();
    await submitByKeyboard(page, form, { answer: probeAnswer(text), reasoning: "I worked it out step by step." });
    await expect.poll(async () => handle?.evaluate((el) => el.isConnected) ?? false, { timeout: 20_000 }).toBe(false);
  }
  await expect(conclusion.first()).toBeVisible();
  await noteFocus(page, "conclusion shown");
  await press(page, page.getByRole("button", { name: "Continue", exact: true }), "Enter");
  await expect(page.getByRole("heading", { name: "Fix it", exact: false }).first()).toBeVisible();
  await press(page, page.getByRole("button", { name: "Continue to practice" }), "Enter");
  await expect(page.getByRole("heading", { name: "Assisted practice" })).toBeVisible();
  await press(page, page.getByRole("button", { name: "Skip practice" }), "Enter");
  const transfer = page.getByRole("form", { name: "Independent check" });
  await expect(transfer).toBeVisible();
  await noteFocus(page, "independent check shown");
  const t = parseProblem(await transfer.innerText());
  const g = 2 * (t.x0 - t.c);
  await submitByKeyboard(page, transfer, { answer: round(t.x0 - t.lr * g), derivative: round(g), operation: "Subtract", reasoning: `The derivative is ${round(g)}, so x_new = ${t.x0} - ${t.lr} * ${round(g)}.` });
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
  await press(page, page.getByRole("button", { name: "See your progress" }), "Enter");
  await expect(page.getByRole("heading", { name: "Your progress" })).toBeVisible();
  await noteFocus(page, "progress shown");
  writeFileSync(path.join(OUT, "keyboard-flow-focus-lost.json"), JSON.stringify({ focusOnBodyAt: focusLost }, null, 2));
  expect.soft(focusLost, "points where keyboard focus fell back to the page body").toEqual([]);
});
