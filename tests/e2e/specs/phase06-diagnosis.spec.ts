import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { answerProbes, openSampleSession } from "./helpers";
import { startGradientDiagnostic, submitStudentAAnswer } from "./flows";
import { answerProbabilityProbes, fillProbabilityMain, mainAnswer, parseTable, startProbabilityDiagnostic } from "./probability-helpers";
import { apiGet, expectAxeClean } from "./phase06-helpers";

interface Diagnosis {
  status: string;
  top_code: string | null;
  top_posterior: number;
  probes_asked: number;
  hypotheses: Array<{ code: string; label: string; posterior: number }>;
  posterior_history: Array<{ step: number; evidence: string; posterior: Record<string, number> }>;
}

const pts = (p: number) => Math.round(p * 100);
/** The page says "1 point" and "2 points" (singular for exactly one). */
const unit = (delta: number) => (Math.abs(delta) === 1 ? "point" : "points");

/** Checks the evidence timeline against the diagnosis the API returns for this session. Nothing on screen may be invented. */
async function checkTimeline(page: Page, request: APIRequestContext): Promise<Diagnosis> {
  const d = await apiGet<Diagnosis>(request, page, "/diagnosis");
  const timeline = page.getByRole("region", { name: "How each answer changed the picture" });
  await expect(timeline).toBeVisible();
  expect(d.posterior_history.length, "at least the starting estimate and one update").toBeGreaterThanOrEqual(2);
  const steps = timeline.getByRole("list", { name: "How each answer moved the estimate" }).getByRole("listitem");
  await expect(steps).toHaveCount(d.posterior_history.length);
  for (const [i, h] of d.posterior_history.entries()) {
    const item = steps.nth(i);
    await expect(item).toContainText(`Step ${h.step}: ${h.evidence}`);
    if (i === 0) await expect(item).toContainText("Starting estimate");
    const prev = d.posterior_history[i - 1];
    for (const code of Object.keys(h.posterior)) {
      const now = pts(h.posterior[code] ?? 0);
      await expect(item).toContainText(`${now}%`);
      if (prev) {
        const delta = now - pts(prev.posterior[code] ?? 0);
        const words = delta > 0 ? `up ${delta} ${unit(delta)}` : delta < 0 ? `down ${-delta} ${unit(delta)}` : "no change";
        await expect(item).toContainText(words);
      }
    }
  }
  // The "Biggest shift" sentence names the largest real movement.
  let best = { delta: 0, evidence: "" };
  d.posterior_history.forEach((h, i) => {
    const prev = d.posterior_history[i - 1];
    if (!prev) return;
    for (const code of Object.keys(h.posterior)) {
      const delta = pts(h.posterior[code] ?? 0) - pts(prev.posterior[code] ?? 0);
      if (Math.abs(delta) > Math.abs(best.delta)) best = { delta, evidence: h.evidence };
    }
  });
  if (best.delta !== 0) {
    const words = best.delta > 0 ? `up ${best.delta} ${unit(best.delta)}` : `down ${-best.delta} ${unit(best.delta)}`;
    await expect(timeline.getByText(/^Biggest shift: /)).toContainText(`${words} at ${best.evidence}`);
  }
  // The conclusion headline uses the same numbers.
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  if (d.status === "most_supported" || d.top_code) {
    await expect(conclusion).toContainText(`(${pts(d.top_posterior)}%, based on ${d.probes_asked} probe`);
  }
  // The detailed distributions stay collapsed until asked for.
  const details = page.locator("details", { hasText: "Detailed distributions and calculations" });
  await expect(details).not.toHaveAttribute("open", "");
  return d;
}

test("gradient descent: the evidence timeline shows every update from the API, then the lesson offers the lab", async ({ page, request }) => {
  test.setTimeout(120_000);
  await openSampleSession(page);
  const diagnostic = await startGradientDiagnostic(page);
  await submitStudentAAnswer(diagnostic);
  await answerProbes(page);
  const d = await checkTimeline(page, request);
  expect(d.status).toBe("most_supported");
  await expectAxeClean(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fix it: a short lesson" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Step 7 of 9: Fix it");
  const lab = page.getByRole("group", { name: "Lab: assisted practice" });
  // The gradient lab is offered only for the derivative and update-direction causes.
  if (["UPDATE_DIRECTION", "DERIV_ERROR"].includes(d.top_code ?? "")) {
    await expect(lab).toContainText("Assisted practice, does not count as mastery");
    const toggle = lab.getByRole("button", { name: "Try it yourself in the lab" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(lab.getByRole("heading", { level: 3, name: "Gradient Descent Lab" })).toBeVisible();
    const own = lab.getByRole("link", { name: /Open the lab on its own page/ });
    await expect(own).toHaveAttribute("href", "/lab");
    await expect(own).toHaveAttribute("target", "_blank");
    await expectAxeClean(page);
  } else {
    await expect(lab).toHaveCount(0);
  }
});

test("probability: the evidence timeline shows every update from the API, then the lesson offers the probability lab", async ({ page, request }) => {
  test.setTimeout(120_000);
  const diagnostic = await startProbabilityDiagnostic(page);
  const t = parseTable(await diagnostic.innerText());
  const wrong = mainAnswer(t, "reversed");
  await fillProbabilityMain(diagnostic, wrong, `The favourable count is ${wrong.num} out of ${wrong.den}, so P(A | B) = ${wrong.result}.`);
  await answerProbabilityProbes(page, "reversed");
  const d = await checkTimeline(page, request);
  expect(d.top_code).toBe("CONDITIONAL_REVERSED");
  await expectAxeClean(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fix it: a short lesson" })).toBeVisible();
  const lab = page.getByRole("group", { name: "Lab: assisted practice" });
  const toggle = lab.getByRole("button", { name: "Try it yourself in the probability lab" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(lab.getByRole("heading", { level: 3, name: "Conditional Probability Lab" })).toBeVisible();
  await expect(lab.getByRole("img", { name: /^Sample space of \d+ outcomes/ })).toBeVisible();
  await expect(lab.getByRole("link", { name: /Open the lab on its own page/ })).toHaveAttribute("href", "/probability-lab");
});

test("an inconclusive probability reading shows two causes, the timeline, and never a single most supported cause", async ({ page, request }) => {
  test.setTimeout(120_000);
  const diagnostic = await startProbabilityDiagnostic(page);
  const t = parseTable(await diagnostic.innerText());
  const wrong = mainAnswer(t, "reversed");
  await fillProbabilityMain(diagnostic, wrong, `The favourable count is ${wrong.num} out of ${wrong.den}, so P(A | B) = ${wrong.result}.`);
  await answerProbabilityProbes(page, "noise");
  const d = await apiGet<Diagnosis>(request, page, "/diagnosis");
  expect(d.status).not.toBe("most_supported");
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  await expect(conclusion).toContainText("Not yet clear");
  await expect(conclusion).not.toContainText("Most supported cause:");
  await expect(page.getByRole("region", { name: "How each answer changed the picture" })).toBeVisible();
});
