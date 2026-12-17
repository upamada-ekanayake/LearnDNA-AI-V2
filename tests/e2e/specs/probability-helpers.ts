import { expect, type Locator, type Page } from "@playwright/test";
import { chooseConfidence, round, submitAndWaitForReplacement } from "./helpers";

export const PROB_SAMPLE_BUTTON = "Use the built-in sample (probability)";

export interface Table {
  ab: number;
  naB: number;
  B: number;
  aNb: number;
  naNb: number;
  A: number;
  notA: number;
  N: number;
}

/** Reads the count table from the rendered problem text ("B | 15 | 15 | 30 not B | 5 | 15 | 20 Total | 20 | 30 | 50"). */
export function parseTable(text: string): Table {
  const flat = text.replace(/\s+/g, " ");
  const b = /(?:^| )(?<!not )B(?: \|)? (\d+)(?: \|)? (\d+)(?: \|)? (\d+)/.exec(flat);
  const nb = /not B(?: \|)? (\d+)(?: \|)? (\d+)(?: \|)? (\d+)/.exec(flat);
  const tot = /Total(?: \|)? (\d+)(?: \|)? (\d+)(?: \|)? (\d+)/.exec(flat);
  if (!b || !nb || !tot) throw new Error(`Could not read the count table from: ${flat}`);
  return {
    ab: Number(b[1]),
    naB: Number(b[2]),
    B: Number(b[3]),
    aNb: Number(nb[1]),
    naNb: Number(nb[2]),
    A: Number(tot[1]),
    notA: Number(tot[2]),
    N: Number(tot[3]),
  };
}

/** "mixed" gives one sample-space slip and one reversed slip, so the evidence points two ways. */
export type ProbeStyle = "reversed" | "sample_space" | "mixed" | "noise";
export const r3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Answer styles for the main problem P(A | B). */
export function mainAnswer(t: Table, style: "correct" | "reversed" | "sample_space"): { num: number; den: number; result: number } {
  // "sample_space" is the not-B total (aNb + naNb). With the sample table both wrong styles give the same number.
  const denominator = style === "correct" ? t.B : style === "reversed" ? t.A : t.aNb + t.naNb;
  return { num: t.ab, den: denominator, result: r3(t.ab / denominator) };
}

export async function fillProbabilityMain(
  form: Locator,
  a: { num: number; den: number; result: number },
  reasoning: string,
): Promise<void> {
  await form.getByLabel("Your answer", { exact: true }).fill(String(a.result));
  await form.getByLabel("Outcomes where both A and B happen", { exact: true }).fill(String(a.num));
  await form.getByLabel("Outcomes in the sample space you used", { exact: true }).fill(String(a.den));
  await form.getByLabel(/^Explain your thinking/).fill(reasoning);
  await chooseConfidence(form);
  await form.getByRole("button", { name: "Submit answer" }).click();
}

/** The answer a learner with the reversed-condition habit gives to a probe: only P(B | A) is answered with the swapped ratio. */
export function probabilityProbeAnswer(prompt: string, style: ProbeStyle): number {
  const flat = prompt.replace(/\s+/g, " ");
  // 997 is larger than any generated table total and than any probability, so it can never match a real
  // interpretation by chance (the old constant 7 sometimes equalled a reduced sample space, a 1-in-30 flake).
  if (style === "noise") return 997;
  if (/reduced sample space/.test(flat)) {
    const t = parseTable(flat);
    return style === "sample_space" || style === "mixed" ? t.aNb + t.naNb : t.B;
  }
  if (/Compute P\(B \| A\)/.test(flat)) {
    const t = parseTable(flat);
    return style === "reversed" || style === "mixed" ? r3(t.ab / t.B) : r3(t.ab / t.A);
  }
  if (/Compute P\(A\) \* P\(B\) - P\(A and B\)/.test(flat)) {
    const t = parseTable(flat);
    return r3((t.A / t.N) * (t.B / t.N) - t.ab / t.N);
  }
  const m = /Compute (\d+(?:\.\d+)?) \/ \((\d+(?:\.\d+)?) \+ (\d+(?:\.\d+)?)\)/.exec(flat);
  if (m) return r3(Number(m[1]) / (Number(m[2]) + Number(m[3])));
  throw new Error(`Unknown probability probe prompt: ${flat}`);
}

/** Answers every probe until the conclusion region shows. */
export async function answerProbabilityProbes(page: Page, style: ProbeStyle): Promise<void> {
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  const probeHeading = page.getByRole("heading", { name: /^Probe/ });
  let previous = "";
  for (let i = 0; i < 8; i += 1) {
    await expect
      .poll(
        async () => {
          if (await conclusion.first().isVisible()) return "conclusion";
          if ((await probeHeading.isVisible()) && (await page.getByRole("form").getByRole("button", { name: "Submit answer" }).count()) > 0) {
            if ((await page.getByRole("form").innerText()) !== previous) return "probe";
          }
          return "waiting";
        },
        { timeout: 20_000 },
      )
      .not.toBe("waiting");
    if (await conclusion.first().isVisible()) return;
    const form = page.getByRole("form");
    previous = await form.innerText();
    const answer = probabilityProbeAnswer(previous, style);
    await form.getByLabel("Your answer", { exact: true }).fill(String(round(answer)));
    await form.getByLabel(/^Explain your thinking/).fill("I worked it out step by step.");
    await chooseConfidence(form);
    await submitAndWaitForReplacement(form);
  }
}

/** Opens the probability sample, picks Conditional probability, rates it and starts the assessment. */
export async function startProbabilityDiagnostic(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("radio", { name: /Built-in only/ }).check();
  await page.getByRole("button", { name: PROB_SAMPLE_BUTTON }).click();
  await expect(page).toHaveURL(/\/session\//);
  await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
  await page.getByLabel("Concept to work on").selectOption({ label: "Conditional probability (diagnosis available)" });
  await page.getByRole("radio", { name: /Fairly confident/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const start = page.getByRole("button", { name: "Start assessment" });
  const lesson = page.getByRole("heading", { name: "Learn the idea" });
  await expect(start.or(lesson)).toBeVisible();
  if (await lesson.isVisible()) {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(start).toBeVisible();
  }
  await start.click();
  const diagnostic = page.getByRole("form", { name: "Diagnostic" });
  await expect(diagnostic).toBeVisible();
  return diagnostic;
}

/** Independent check for the probability template, answered correctly from the table shown. */
export async function answerProbabilityTransferCorrectly(page: Page): Promise<void> {
  const transfer = page.getByRole("form", { name: "Independent check" });
  await expect(transfer).toBeVisible();
  const t = parseTable(await transfer.innerText());
  await fillProbabilityMain(transfer, mainAnswer(t, "correct"), `The favourable count is ${t.ab} out of ${t.B}, so I divide ${t.ab} by ${t.B}.`);
  await expect(page.getByText("The skills were answered correctly on a new problem.").first()).toBeVisible();
}


