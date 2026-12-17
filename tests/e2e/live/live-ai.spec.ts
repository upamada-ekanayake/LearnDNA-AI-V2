/**
 * Opt-in live-AI browser smoke test. Not part of the default suite.
 *
 * Needs the backend running in model mode (LLM_MODE=model with a working provider in
 * backend/.env) on port 8765 and the built frontend on port 3000. Run it with:
 *   cd tests\e2e ; npx.cmd playwright test -c playwright.live.config.ts
 *
 * It uses the real browser and the real provider, and proves provider calls happened by reading
 * `model_calls_used` from the session API (the count of reserved provider calls). It never
 * prints or reads the API key.
 */
import { expect, test, type Page } from "@playwright/test";
import { answerProbes, fillAndSubmit, openSampleSession, parseProblem, round, SAMPLE_BUTTON } from "../specs/helpers";

const API = "http://localhost:8765/api/v1";

const MATERIAL =
  "Gradient descent is an iterative optimisation method. It repeatedly moves a parameter in the " +
  "direction opposite to the gradient of a loss function, so the loss decreases. The gradient is the " +
  "vector of derivatives that tells us how fast the loss changes. The learning rate is a small positive " +
  "number that scales each step. For f(x) = (x - 3)^2 the derivative is 2(x - 3). At x = 5 the gradient is 4. " +
  "One update computes x_new = x - learning_rate * gradient, so with a learning rate of 0.1 the new value is 4.6. " +
  "Convergence means the updates become very small because the gradient is close to zero near a minimum.";

async function sessionInfo(page: Page): Promise<{ id: string; token: string }> {
  return page.evaluate(() => {
    const id = location.pathname.split("/").pop() ?? "";
    return { id, token: sessionStorage.getItem(`learndna:token:${id}`) ?? "" };
  });
}

async function modelCallsUsed(page: Page): Promise<number> {
  const { id, token } = await sessionInfo(page);
  const response = await page.request.get(`${API}/sessions/${id}`, { headers: { "X-Session-Token": token } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).model_calls_used as number;
}

test.beforeAll(async ({ request }) => {
  const health = await request.get(`${API}/provider/status`);
  expect(health.ok()).toBeTruthy();
  const status = await health.json();
  test.skip(status.mode !== "model" || !status.configured, "backend is not running in live model mode");
});

test("pasted text is read by the live model and becomes a source-grounded concept map", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.getByRole("radio", { name: /Use AI model/ }).check();
  await page.getByLabel("Study material").fill(MATERIAL);
  await page.getByRole("button", { name: "Use pasted text" }).click();
  await expect(page.getByText(/Step 2 of 9/)).toBeVisible({ timeout: 120_000 });
  const rows = await page.getByText("Not assessed yet").count();
  expect(rows).toBeGreaterThanOrEqual(4);
  expect(await modelCallsUsed(page)).toBeGreaterThanOrEqual(1);
  await page.screenshot({ path: "../../docs/screenshots/live-01-ai-concept-map.png", fullPage: true });
});

test("the sample flow in AI mode parses reasoning and writes the lesson with real provider calls", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await page.getByRole("radio", { name: /Use AI model/ }).check();
  await page.getByRole("button", { name: SAMPLE_BUTTON }).click();
  await expect(page.getByText(/Step 2 of 9/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const start = page.getByRole("button", { name: "Start assessment" });
  const lesson = page.getByRole("heading", { name: "Learn the idea" });
  await expect(start.or(lesson)).toBeVisible();
  if (await lesson.isVisible()) await page.getByRole("button", { name: "Continue", exact: true }).click();
  await start.click();
  const callsBefore = await modelCallsUsed(page);
  const diagnostic = page.getByRole("form", { name: "Diagnostic" });
  await expect(diagnostic).toBeVisible();
  // Reasoning only (no step fields): the live model has to read it.
  await fillAndSubmit(diagnostic, {
    answer: 5.4,
    reasoning: "I took the slope as minus four, and then I subtracted it from x with the learning rate 0.1.",
  });
  await expect(page.getByRole("heading", { name: /^Probe/ })).toBeVisible({ timeout: 60_000 });
  const callsAfterReasoning = await modelCallsUsed(page);
  expect(callsAfterReasoning).toBeGreaterThan(callsBefore);
  await answerProbes(page);
  await expect(page.getByRole("region", { name: "What your answers suggest" }).getByText("Most supported cause")).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Fix it/ })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/AI-generated/i).first()).toBeVisible();
  expect(await modelCallsUsed(page)).toBeGreaterThan(callsAfterReasoning);
  await page.screenshot({ path: "../../docs/screenshots/live-02-ai-remediation.png", fullPage: true });
  await page.getByRole("button", { name: "Continue to practice" }).click();
  await page.getByRole("button", { name: "Skip practice" }).click();
  const transfer = page.getByRole("form", { name: "Independent check" });
  await expect(transfer).toBeVisible();
  const t = parseProblem(await transfer.innerText());
  const g = 2 * (t.x0 - t.c);
  await fillAndSubmit(transfer, {
    answer: round(t.x0 - t.lr * g),
    derivative: round(g),
    operation: "Subtract",
    reasoning: `The derivative is ${round(g)}, so x_new = ${t.x0} - ${t.lr} * ${round(g)}.`,
  });
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
});

test("the sample flow still works when the page is opened with the AI provider choice off", async ({ page }) => {
  await openSampleSession(page);
  await expect(page.getByText(/Step 2 of 9/)).toBeVisible();
});
