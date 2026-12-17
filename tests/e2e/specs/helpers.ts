import { expect, type Locator, type Page } from "@playwright/test";

export const SAMPLE_BUTTON = "Use the built-in sample (gradient descent)";

export async function openSampleSession(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("radio", { name: /Built-in only/ }).check();
  await page.getByRole("button", { name: SAMPLE_BUTTON }).click();
  await expect(page).toHaveURL(/\/session\//);
  await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
}

/** Numbers in a rendered item prompt: f(x) = (x - c)^2, x = x0, learning rate = lr. */
export function parseProblem(text: string): { c: number; x0: number; lr: number } {
  // A negative center c is shown as "(x + 2)", a positive or zero one as "(x - 3)".
  const m = /\(x ([-+]) (\d+(?:\.\d+)?)\)\^2,\s*x = (-?\d+(?:\.\d+)?),\s*learning rate = (\d+(?:\.\d+)?)/.exec(text);
  if (!m) throw new Error(`Could not read the problem parameters from: ${text}`);
  const c = m[1] === "+" ? -Number(m[2]) : Number(m[2]);
  return { c, x0: Number(m[3]), lr: Number(m[4]) };
}

export function round(n: number): number {
  return Number(n.toFixed(10));
}

export async function chooseConfidence(scope: Locator, label = "4 Fairly sure"): Promise<void> {
  // The radio is visually hidden (sr-only) inside its label, so click the visible label like a learner does and assert the radio state.
  const radio = scope.getByRole("radio", { name: label });
  await scope.locator("label").filter({ hasText: label }).click();
  await expect(radio).toBeChecked();
}

export interface StepAnswer {
  answer: number;
  derivative?: number;
  operation?: "Subtract" | "Add";
  reasoning: string;
}

/** Fills and submits the SolveForm inside `form`. Step fields are filled only when given. */
export async function fillAndSubmit(form: Locator, a: StepAnswer): Promise<void> {
  await form.getByLabel("Your answer", { exact: true }).fill(String(a.answer));
  if (a.derivative !== undefined) {
    await form.getByLabel("Gradient f'(x)", { exact: true }).fill(String(a.derivative));
    await form.getByRole("radio", { name: a.operation ?? "Subtract" }).check();
  }
  await form.getByLabel(/^Explain your thinking/).fill(a.reasoning);
  await chooseConfidence(form);
  await form.getByRole("button", { name: "Submit answer" }).click();
}

/** Submits a probe form and waits until that form element is gone (the next probe or the conclusion replaces it). */
export async function submitAndWaitForReplacement(form: Locator): Promise<void> {
  const handle = await form.elementHandle();
  await form.getByRole("button", { name: "Submit answer" }).click();
  await expect.poll(async () => handle?.evaluate((el) => el.isConnected) ?? false, { timeout: 20_000 }).toBe(false);
}
/**
 * Resolves when every running CSS animation has finished. Axe measures contrast on the frame it sees, so scanning
 * during a 180 ms pop-in (opacity 0 to 1) reports false contrast failures. This waits for the real end state, not a fixed time.
 */
export async function settleAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
  });
}
/** Runs both demo columns to the end and waits until both report Finished. */
export async function runBoth(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Run to the end for Student A" }).click();
  await page.getByRole("button", { name: "Run to the end for Student B" }).click();
  for (const name of ["Student A", "Student B"]) {
    await expect(page.getByRole("region", { name }).locator("strong")).toHaveText("Finished", { timeout: 60_000 });
  }
}

const NUM = "(-?\\d+(?:\\.\\d+)?)";

/** Answers a probe as Student A: correct everywhere except the derivative, where the sign is flipped. */
export function probeAnswer(prompt: string): number {
  const deriv = new RegExp(`\\(x ([-+]) (\\d+(?:\\.\\d+)?)\\)\\^2, what is f'\\(x\\) at x = ${NUM}`).exec(prompt);
  if (deriv) {
    const c = deriv[1] === "+" ? -Number(deriv[2]) : Number(deriv[2]);
    return round(-2 * (Number(deriv[3]) - c));
  }
  let m: RegExpExecArray | null;
  m = new RegExp(`At x = ${NUM} the gradient is ${NUM} and the learning rate is ${NUM}`).exec(prompt);
  if (m) return round(Number(m[1]) - Number(m[3]) * Number(m[2]));
  m = new RegExp(`gradient is ${NUM} and the learning rate is ${NUM}\\. How far`).exec(prompt);
  if (m) return round(Number(m[2]) * Math.abs(Number(m[1])));
  m = new RegExp(`Compute ${NUM} - ${NUM} \\* \\(${NUM}\\)`).exec(prompt);
  if (m) return round(Number(m[1]) - Number(m[2]) * Number(m[3]));
  throw new Error(`Unknown probe prompt: ${prompt}`);
}

export async function answerProbes(page: Page): Promise<void> {
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  const probeHeading = page.getByRole("heading", { name: /^Probe/ });
  let previous = "";
  for (let i = 0; i < 8; i += 1) {
    await expect
      .poll(
        async () => {
          if (await conclusion.first().isVisible()) return "conclusion";
          if ((await probeHeading.isVisible()) && (await page.getByRole("form").getByRole("button", { name: "Submit answer" }).count()) > 0) {
            const text = await page.getByRole("form").innerText();
            if (text !== previous) return "probe";
          }
          return "waiting";
        },
        { timeout: 20_000 },
      )
      .not.toBe("waiting");
    if (await conclusion.first().isVisible()) return;
    const form = page.getByRole("form");
    previous = await form.innerText();
    const answer = probeAnswer(previous);
    await form.getByLabel("Your answer", { exact: true }).fill(String(answer));
    await form.getByLabel(/^Explain your thinking/).fill("I worked it out step by step.");
    await chooseConfidence(form);
    await submitAndWaitForReplacement(form);
  }
}



