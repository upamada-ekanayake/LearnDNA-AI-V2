import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { answerProbes, openSampleSession } from "./helpers";
import { startGradientDiagnostic, submitStudentAAnswer } from "./flows";

// Phase 07: every percentage the learner sees for a diagnosis must sit next to wording that says it is an estimate.
const OUT = path.resolve(__dirname, "..", "..", "..", "docs", "screenshots", "phase07");
mkdirSync(OUT, { recursive: true });
const ESTIMATE_WORDING = /estimate|author-(set|estimated)|not (a )?(formal|measured|calibrated|a fact|a test score)|not a certainty/i;

interface Finding {
  page: string;
  text: string;
  nearby: boolean;
  scope: string;
}

async function percentagesWithContext(page: Page, label: string): Promise<Finding[]> {
  return page.evaluate(
    ({ label, wording }) => {
      const re = new RegExp(wording, "i");
      const out: Array<{ page: string; text: string; nearby: boolean; scope: string }> = [];
      const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
      const seen = new Set<Element>();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = (n.textContent ?? "").trim();
        if (!/\d+\s?%/.test(t)) continue;
        const el = n.parentElement;
        if (!el || seen.has(el)) continue;
        seen.add(el);
        // The nearest enclosing card, region or article: that is the scope a reader takes in at once.
        const scopeEl = el.closest("article, section, [role=region], li, table, figure") ?? el.parentElement ?? el;
        let box: Element | null = scopeEl;
        let near = false;
        for (let up = 0; up < 6 && box; up += 1) {
          if (re.test(box.textContent ?? "") || re.test(box.getAttribute("aria-label") ?? "")) {
            near = true;
            break;
          }
          box = box.parentElement;
        }
        out.push({ page: label, text: t.slice(0, 80), nearby: near, scope: scopeEl.tagName.toLowerCase() + (scopeEl.getAttribute("aria-label") ? `[${scopeEl.getAttribute("aria-label")}]` : "") });
      }
      return out;
    },
    { label, wording: ESTIMATE_WORDING.source },
  );
}

const all: Finding[] = [];
function record(findings: Finding[]) {
  all.push(...findings);
  const label = (findings[0]?.page ?? "none").replace(/[^a-z0-9]+/gi, "-");
  writeFileSync(path.join(OUT, `probability-display-audit-${label}.json`), JSON.stringify(findings, null, 2));
}

for (const family of ["Gradient descent", "Probability"]) {
  test(`demo comparison (${family}): every percentage has estimate wording in its card or region`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/demo");
    await page.getByRole("radio", { name: family }).check();
    await page.getByRole("button", { name: "Run both students" }).click();
    await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
    const found = await percentagesWithContext(page, `demo/${family}`);
    record(found);
    expect(found.length, "the comparison shows percentages").toBeGreaterThan(0);
    expect(found.filter((f) => !f.nearby), "percentages without estimate wording nearby").toEqual([]);
  });
}

test("guided flow: the conclusion, the evidence timeline and the progress page word every percentage as an estimate", async ({ page }) => {
  test.setTimeout(150_000);
  await openSampleSession(page);
  const diagnostic = await startGradientDiagnostic(page);
  await submitStudentAAnswer(diagnostic);
  await answerProbes(page);
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  await expect(conclusion.first()).toBeVisible();
  const found = await percentagesWithContext(page, "session/conclusion");
  record(found);
  expect(found.length).toBeGreaterThan(0);
  expect(found.filter((f) => !f.nearby), "percentages without estimate wording nearby").toEqual([]);
  // The conclusion never states a cause as a fact.
  const text = await page.locator("main").innerText();
  expect(text).toMatch(/estimate/i);
  expect(text).not.toMatch(/\b(definitely|certainly|proven|guaranteed|the root cause is)\b/i);
});

test("the literal phrase 'not calibrated' (or 'calibrated') is stated somewhere the learner sees the percentages", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Run both students" }).click();
  await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
  expect(await page.locator("main").innerText()).toMatch(/not (a |scientifically )?(calibrated|validated)( or validated)?|uncalibrated/i);
});

const NOTE = "Estimate from author-set priors. Not a calibrated or validated confidence.";
for (const family of ["Gradient descent", "Probability"]) {
  test(`demo (${family}): the calibration note is in both cards and in the table caption`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/demo");
    await page.getByRole("radio", { name: family }).check();
    await page.getByRole("button", { name: "Run both students" }).click();
    await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(2);
    for (const i of [0, 1]) {
      await expect(cards.nth(i)).toContainText("Most supported cause (an estimate). Not a certainty.");
      await expect(cards.nth(i)).toContainText(NOTE);
    }
    // The comparison table is collapsed on small screens, so read the caption from the DOM, not from what is painted.
    const caption = page.locator("table caption", { hasText: "Both students side by side." });
    await expect(caption).toHaveCount(1);
    expect(await caption.first().textContent()).toContain(NOTE);
  });
}
test("guided flow: the calibration note is next to the chart, the conclusion and the evidence timeline", async ({ page }) => {
  test.setTimeout(150_000);
  await openSampleSession(page);
  const diagnostic = await startGradientDiagnostic(page);
  await submitStudentAAnswer(diagnostic);
  await answerProbes(page);
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  await expect(conclusion.first()).toContainText(NOTE);
  const timeline = page.getByRole("region", { name: "How each answer changed the picture" });
  await expect(timeline).toContainText(NOTE);
  // Every percentage on the page, anywhere in main, has the exact note in its enclosing card or section.
  const bad = await page.evaluate((note) => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = (n.textContent ?? "").trim();
      if (!/\d+\s?%/.test(t)) continue;
      let box: Element | null = n.parentElement;
      let ok = false;
      for (let up = 0; up < 8 && box; up += 1) {
        if ((box.textContent ?? "").includes(note)) {
          ok = true;
          break;
        }
        box = box.parentElement;
      }
      if (!ok) out.push(t.slice(0, 60));
    }
    return out;
  }, NOTE);
  expect(bad, "percentages with no calibration note in an enclosing section").toEqual([]);
});