import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { answerProbes, fillAndSubmit, openSampleSession, parseProblem, round, runBoth } from "./helpers";

// Phase 06: earlier-phase screenshot specs write to ignored scratch output so they no longer overwrite the archived docs/screenshots evidence.
const DIR = path.resolve(__dirname, "..", "test-results", "legacy-shots", "phase04");

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(DIR, `${name}.png`), fullPage: true });
}

test("capture screenshots of the guided flow, demo and 320 px start page", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "01-start");
  // Material upload area: open the paste card when the page offers one, then capture it.
  const paste = page.getByRole("button", { name: /paste/i }).first();
  if (await paste.count()) {
    await paste.click().catch(() => undefined);
  }
  await shot(page, "11-material-upload");
  await page.goto("/");

  await openSampleSession(page);
  await shot(page, "02-graph-baseline");

  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const start = page.getByRole("button", { name: "Start assessment" });
  const lesson = page.getByRole("heading", { name: "Learn the idea" });
  await expect(start.or(lesson)).toBeVisible();
  if (await lesson.isVisible()) {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await start.click();
  const diagnostic = page.getByRole("form", { name: "Diagnostic" });
  await expect(diagnostic).toBeVisible();
  await shot(page, "03-solve");
  await fillAndSubmit(diagnostic, {
    answer: 5.4,
    derivative: -4,
    operation: "Subtract",
    reasoning: "The derivative is -4, so x_new = 5 - 0.1 * -4 = 5.4.",
  });

  const probe = page.getByRole("heading", { name: /^Probe/ });
  await expect(probe).toBeVisible();
  await answerProbes(page);
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  await expect(conclusion.getByText("Most supported cause")).toBeVisible();
  await shot(page, "04-probe-chart");
  await shot(page, "05-conclusion");

  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Fix it/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue to practice" })).toBeVisible();
  await shot(page, "06-remediation");
  await page.getByRole("button", { name: "Continue to practice" }).click();
  await page.getByRole("button", { name: "Skip practice" }).click();

  const transfer = page.getByRole("form", { name: "Independent check" });
  await expect(transfer).toBeVisible();
  await shot(page, "12-independent-assessment");
  const t = parseProblem(await transfer.innerText());
  const g = 2 * (t.x0 - t.c);
  await fillAndSubmit(transfer, {
    answer: round(t.x0 - t.lr * g),
    derivative: round(g),
    operation: "Subtract",
    reasoning: `The derivative is ${round(g)}, so x_new = ${t.x0} - ${t.lr} * ${round(g)}.`,
  });
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
  await shot(page, "07-transfer-result");
  await page.getByRole("button", { name: "See your progress" }).click();
  await expect(page.getByRole("heading", { name: "Your progress" })).toBeVisible();
  await shot(page, "08-progress");

  await page.goto("/demo");
  await page.getByRole("button", { name: "Start demo" }).click();
  await runBoth(page);
  await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });
  await shot(page, "09-demo-comparison");

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "10-start-320px");
  await page.goto("/demo");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "13-demo-320px");
  await openSampleSession(page);
  await shot(page, "14-session-320px");
});
