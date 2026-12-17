/**
 * Opt-in fallback check: the backend runs in model mode but its provider is unreachable
 * (for example LLM_BASE_URL=http://127.0.0.1:9/v1). Run with LEARNDNA_PROVIDER_DOWN=1.
 * The app must explain the problem, offer the built-in sample, and finish the learning flow
 * in built-in mode without server errors.
 */
import { expect, test } from "@playwright/test";
import { answerProbes, fillAndSubmit, SAMPLE_BUTTON } from "../specs/helpers";

test.skip(process.env.LEARNDNA_PROVIDER_DOWN !== "1", "set LEARNDNA_PROVIDER_DOWN=1 with an unreachable provider");

const MATERIAL =
  "Gradient descent moves a parameter against the gradient of a loss. The learning rate scales every step. " +
  "The derivative of f(x) = (x - 3)^2 is 2(x - 3). At x = 5 the gradient is 4. One update computes " +
  "x_new = x - learning_rate * gradient. With a learning rate of 0.1 the new value is 4.6. Convergence means " +
  "the updates become very small near a minimum because the gradient is close to zero.";

test("AI mode with the provider down explains the problem and falls back to built-in content", async ({ page }) => {
  test.setTimeout(240_000);
  const serverErrors: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/api/v1/") && r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`);
  });
  await page.goto("/");
  await page.getByRole("radio", { name: /Use AI model/ }).check();
  await page.getByLabel("Study material").fill(MATERIAL);
  await page.getByRole("button", { name: "Use pasted text" }).click();
  // The specific explanation, not the "Built-in only" mode card that is always on the page.
  await expect(page.getByRole("alert").filter({ hasText: /AI model could not be reached/i })).toBeVisible({ timeout: 120_000 });
  await page.screenshot({ path: "../../docs/screenshots/live-03-provider-down-fallback.png", fullPage: true });
  await expect(page.getByRole("button", { name: SAMPLE_BUTTON })).toBeVisible();
  await page.getByRole("button", { name: SAMPLE_BUTTON }).click();
  await expect(page.getByText(/Step 2 of 9/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const start = page.getByRole("button", { name: "Start assessment" });
  const lesson = page.getByRole("heading", { name: "Learn the idea" });
  await expect(start.or(lesson)).toBeVisible();
  if (await lesson.isVisible()) await page.getByRole("button", { name: "Continue", exact: true }).click();
  await start.click();
  const diagnostic = page.getByRole("form", { name: "Diagnostic" });
  await fillAndSubmit(diagnostic, {
    answer: 5.4,
    derivative: -4,
    operation: "Subtract",
    reasoning: "The derivative is -4, so x_new = 5 - 0.1 * -4 = 5.4.",
  });
  await answerProbes(page);
  await expect(page.getByRole("region", { name: "What your answers suggest" }).getByText("Most supported cause")).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Fix it/ })).toBeVisible({ timeout: 60_000 });
  expect(serverErrors, `unexpected 5xx responses: ${serverErrors.join(", ")}`).toEqual([]);
});
