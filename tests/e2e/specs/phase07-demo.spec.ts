import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { answerProbabilityProbes, fillProbabilityMain, mainAnswer, parseTable, startProbabilityDiagnostic } from "./probability-helpers";
import { remediateAndPractice } from "./flows";

// Phase 07: the two-student demo exercised through real browser interactions and the real API (no mocked diagnosis).
const API = "http://localhost:8765/api/v1";

interface Tok {
  id: string;
  token: string;
}
interface Summary {
  persona: string;
  first_answer: number | null;
  probes: Array<{ prompt: string; answer: number | null; outcome_class: string }>;
  conclusion: { status: string; top_code: string | null; top_label: string | null; posterior: number } | null;
  remediation: { lesson_title: string } | null;
  transfer: { verdict: string; subskill_scores: Record<string, string> } | null;
}
type Family = "gradient_descent" | "probability";

async function tokensInTab(page: Page): Promise<Tok[]> {
  return page.evaluate(() => {
    const out: Array<{ id: string; token: string }> = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i) ?? "";
      if (k.startsWith("learndna:token:")) out.push({ id: k.slice("learndna:token:".length), token: sessionStorage.getItem(k) ?? "" });
    }
    return out;
  });
}
async function summaryOf(request: APIRequestContext, t: Tok): Promise<Summary> {
  // compare accepts the same session on both sides, which gives one summary for a single token.
  const res = await request.get(`${API}/demo/compare?a=${t.id}&b=${t.id}`, { headers: { "X-Session-Token-A": t.token, "X-Session-Token-B": t.token } });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { a: Summary }).a;
}
async function createAndRun(request: APIRequestContext, student: string, family: Family): Promise<Summary> {
  const created = await request.post(`${API}/demo/sessions`, { data: { student, family } });
  expect(created.status(), await created.text()).toBe(201);
  const s = (await created.json()) as { session_id: string; token: string };
  for (let i = 0; i < 80; i += 1) {
    const step = await request.post(`${API}/demo/sessions/${s.session_id}/script-step`, { data: { submit: true }, headers: { "X-Session-Token": s.token } });
    if (step.status() === 409) break;
    expect(step.status(), await step.text()).toBe(200);
  }
  return summaryOf(request, { id: s.session_id, token: s.token });
}

for (const family of [
  { radio: "Gradient descent", value: "gradient_descent" as Family },
  { radio: "Probability", value: "probability" as Family },
]) {
  test(`manual stepping (${family.radio}): each student is advanced one click at a time and the table matches the API`, async ({ page, request }) => {
    test.setTimeout(240_000);
    const stepsSent = new Map<string, number>();
    page.on("request", (r) => {
      const m = /\/demo\/sessions\/([^/]+)\/script-step$/.exec(r.url());
      if (m?.[1] && r.method() === "POST") stepsSent.set(m[1], (stepsSent.get(m[1]) ?? 0) + 1);
    });
    await page.goto("/demo");
    await page.getByRole("radio", { name: family.radio }).check();
    await page.getByRole("button", { name: "Start demo" }).click();
    for (const student of ["Student A", "Student B"]) {
      const region = page.getByRole("region", { name: student });
      await expect(region).toBeVisible();
      let clicks = 0;
      while (!(await region.locator("strong").filter({ hasText: "Finished" }).count()) && clicks < 40) {
        const next = region.getByRole("button", { name: `Run next step for ${student}` });
        await next.click();
        clicks += 1;
        // The button is disabled while the step runs. Wait for it to come back or for the column to finish.
        await expect.poll(async () => (await region.locator("strong").filter({ hasText: "Finished" }).count()) > 0 || (await next.isEnabled()), { timeout: 20_000 }).toBe(true);
      }
      expect(clicks, `${student} needed several separate steps`).toBeGreaterThan(3);
    }
    const table = page.getByRole("table").filter({ hasText: "First answer" });
    await expect(table).toBeVisible({ timeout: 30_000 });
    // The table first renders when one student finishes and refreshes when both have; wait for the final state.
    const transferRow = table.getByRole("row", { name: /Transfer per sub-skill/ });
    for (const col of [0, 1]) await expect(transferRow.getByRole("cell").nth(col)).toContainText("Verdict:", { timeout: 20_000 });
    const cell = async (row: RegExp, col: number) => (await table.getByRole("row", { name: row }).getByRole("cell").nth(col).innerText()).trim();
    const firstA = await cell(/First answer/, 0);
    expect(firstA).toBe(await cell(/First answer/, 1));
    expect(await cell(/Most supported cause/, 0)).not.toBe(await cell(/Most supported cause/, 1));
    expect(await cell(/Remediation lesson/, 0)).not.toBe(await cell(/Remediation lesson/, 1));
    expect(await cell(/Remediation lesson/, 0)).not.toBe("Not available yet");
    for (const col of [0, 1]) expect(await cell(/Transfer per sub-skill/, col)).toContain("Verdict:");
    // The visible table is what the server computed for exactly these two sessions.
    const tokens = await tokensInTab(page);
    expect(tokens).toHaveLength(2);
    const summaries = await Promise.all(tokens.map((t) => summaryOf(request, t)));
    const a = summaries.find((s) => s.persona === "A");
    const b = summaries.find((s) => s.persona === "B");
    expect(a && b).toBeTruthy();
    expect(String(a?.first_answer)).toBe(firstA);
    expect(a?.first_answer).toBe(b?.first_answer);
    expect(a?.conclusion?.top_code).not.toBe(b?.conclusion?.top_code);
    expect(a?.remediation?.lesson_title).not.toBe(b?.remediation?.lesson_title);
    expect(await cell(/Remediation lesson/, 0)).toContain(a?.remediation?.lesson_title ?? "missing");
    expect(await cell(/Remediation lesson/, 1)).toContain(b?.remediation?.lesson_title ?? "missing");
    for (const t of tokens) expect(stepsSent.get(t.id) ?? 0, "every step was sent by a click").toBeGreaterThan(3);
  });
}

test.describe("outcomes are derived from answers, not hardcoded", () => {
  test("the gradient descent personas differ per sub-skill and the transfer scores follow the answers", async ({ request }) => {
    const [a, b, aKeeps, bKeeps] = await Promise.all(["A", "B", "A_retains", "B_retains"].map((p) => createAndRun(request, p, "gradient_descent")));
    expect(a?.first_answer).toBe(5.4);
    expect(b?.first_answer).toBe(5.4);
    expect(a?.conclusion?.top_code).not.toBe(b?.conclusion?.top_code);
    expect(a?.transfer?.verdict).toBe("shown");
    expect(b?.transfer?.verdict).toBe("shown");
    // The learner who keeps the misconception is wrong on exactly the skill the lesson targeted, right on the others.
    expect(aKeeps?.transfer?.verdict).toBe("not_yet_shown");
    expect(bKeeps?.transfer?.verdict).toBe("not_yet_shown");
    const wrongOf = (s: Summary | undefined) => Object.entries(s?.transfer?.subskill_scores ?? {}).filter(([, v]) => v === "incorrect").map(([k]) => k);
    expect(wrongOf(aKeeps)).toEqual(["derivative"]);
    expect(wrongOf(bKeeps)).toEqual(["update_direction"]);
    expect(Object.values(aKeeps?.transfer?.subskill_scores ?? {}).filter((v) => v === "correct").length).toBe(2);
    // A retaining learner got the same diagnosis as the one who learned, so the verdict comes from the transfer answers only.
    expect(aKeeps?.conclusion?.top_code).toBe(a?.conclusion?.top_code);
  });

  test("the probability personas: retaining learners are not marked as shown, sub-skills are scored independently", async ({ request }) => {
    const [a, b, aKeeps, bKeeps, dontKnow] = await Promise.all(["A", "B", "A_retains", "B_retains", "DONT_KNOW"].map((p) => createAndRun(request, p, "probability")));
    expect(a?.first_answer).toBe(b?.first_answer);
    expect(a?.conclusion?.top_code).not.toBe(b?.conclusion?.top_code);
    expect(a?.transfer?.verdict).toBe("shown");
    expect(b?.transfer?.verdict).toBe("shown");
    expect(aKeeps?.transfer?.verdict).toBe("not_yet_shown");
    expect(bKeeps?.transfer?.verdict).toBe("not_yet_shown");
    const scores = (s: Summary | undefined) => s?.transfer?.subskill_scores ?? {};
    expect(scores(aKeeps).arithmetic).toBe("correct");
    expect(scores(aKeeps).sample_space).toBe("incorrect");
    expect(scores(bKeeps).arithmetic).toBe("correct");
    expect(scores(bKeeps).sample_space).toBe("incorrect");
    expect(scores(bKeeps).conditioning_direction).not.toBe("incorrect"); // the reversal was not the habit retained here
    // A learner who answers "I don't know" is never given a cause or a verdict.
    expect(dontKnow?.conclusion?.status).not.toBe("most_supported");
    expect(dontKnow?.transfer?.verdict).not.toBe("shown");
  });

  for (const family of ["gradient_descent", "probability"] as Family[]) {
    test(`${family}: different sessions get different follow-up problems, and the stored answers are computed from each problem`, async ({ request }) => {
      const runs = await Promise.all([1, 2, 3, 4].map(() => createAndRun(request, "A", family)));
      const prompts = new Set(runs.flatMap((r) => r.probes.map((p) => p.prompt)));
      expect(prompts.size, "probe problems are generated per session").toBeGreaterThan(runs[0]?.probes.length ?? 0);
      if (family === "probability") {
        // Student A answers the reduced-sample-space probe with the B-row total of that session's own table.
        for (const r of runs) {
          const p = r.probes.find((x) => /reduced sample space/.test(x.prompt));
          if (!p) continue;
          const t = parseTable(p.prompt);
          expect(p.answer).toBe(t.B);
          expect(p.outcome_class).toBe("correct");
        }
        const [b] = await Promise.all([createAndRun(request, "B", family)]);
        const pb = b.probes.find((x) => /reduced sample space/.test(x.prompt));
        if (pb) {
          const t = parseTable(pb.prompt);
          expect(pb.answer).toBe(t.aNb + t.naNb);
          expect(pb.outcome_class).not.toBe("correct");
        }
      }
    });
  }
});

test("unscripted: the same wrong first answer gets different most supported causes from different probe answers", async ({ browser }) => {
  test.setTimeout(240_000);
  const causeFor = async (style: "reversed" | "sample_space"): Promise<string> => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const diagnostic = await startProbabilityDiagnostic(page);
    const t = parseTable(await diagnostic.innerText());
    const wrong = mainAnswer(t, "reversed");
    await fillProbabilityMain(diagnostic, wrong, `The favourable count is ${wrong.num} out of ${wrong.den}, so P(A | B) = ${wrong.result}.`);
    await answerProbabilityProbes(page, style);
    const conclusion = page.getByRole("region", { name: "What your answers suggest" });
    const text = await conclusion.getByText(/Most supported cause:/).first().innerText();
    await remediateAndPractice(page, "skip");
    const heading = (await page.getByRole("heading", { level: 2 }).allInnerTexts()).join("|");
    await ctx.close();
    return `${text}@@${heading}`;
  };
  const [reversed, spaced] = [await causeFor("reversed"), await causeFor("sample_space")];
  expect(reversed.split("@@")[0]).not.toBe(spaced.split("@@")[0]);
  expect(reversed.split("@@")[0]).toMatch(/Most supported cause: /);
  expect(spaced.split("@@")[0]).toMatch(/Most supported cause: /);
});
