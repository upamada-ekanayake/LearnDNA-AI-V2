import { expect, test } from "@playwright/test";
import { openSampleSession } from "./helpers";
import { runGradientLoopToProgress } from "./flows";
import { API, apiGet, expectAxeClean, sessionIdOf } from "./phase06-helpers";

interface Profile {
  concepts: Array<{ concept_id: string; name: string; mastery: number | null; observations: number; correct: number; self_rating: number | null; mastery_state: string }>;
  snapshots: Array<{ concept_id: string; kind: string; mastery: number | null; observations: number }>;
  transfer: { verdict: string; subskill_scores: Record<string, string> } | null;
  diagnosis: { status: string; top_code: string | null } | null;
}

const pct = (m: number) => `${Math.round(m * 100)}%`;

test("the Learning DNA dashboard shows the API's profile: self-rating, estimate and independent result per concept", async ({ page, request }) => {
  test.setTimeout(120_000);
  await openSampleSession(page);
  await runGradientLoopToProgress(page);
  const profile = await apiGet<Profile>(request, page, "/profile");
  await expect(page.getByRole("heading", { name: "Your Learning DNA" })).toBeVisible();
  const list = page.getByRole("list", { name: "Learning DNA skill profile" });
  await expect(list.getByRole("listitem").filter({ has: page.locator("p.text-lg") })).toHaveCount(profile.concepts.filter((c) => c.mastery_state !== "not_assessed").length);
  for (const c of profile.concepts) {
    const card = list.getByRole("listitem").filter({ has: page.getByText(c.name, { exact: true }) });
    await expect(card).toHaveCount(1);
    if (c.mastery_state === "not_assessed") {
      // Concepts without evidence are one compact line, never a made-up score.
      await expect(card).toContainText("Not assessed yet");
      continue;
    }
    await expect(card).toContainText(c.mastery == null ? "Not assessed yet" : pct(c.mastery));
    await expect(card).toContainText(`${c.observations} ${c.observations === 1 ? "observation" : "observations"}, ${c.correct} correct`);
    if (c.self_rating == null) await expect(card).toContainText("No self-rating");
    else await expect(card).toContainText(`(${c.self_rating} of 5)`);
    await expect(card).toContainText("Your own rating. It is not evidence.");
    const after = profile.snapshots.find((s) => s.concept_id === c.concept_id && s.kind === "after_transfer");
    if (!after) await expect(card).toContainText("Not independently checked yet");
  }
  // The table agrees with the cards.
  const table = page.getByRole("table", { name: "All concepts" });
  await expect(table.getByRole("row")).toHaveCount(profile.concepts.filter((c) => c.mastery_state !== "not_assessed").length + 1);
  // The gap section uses the server's diagnosis, phrased as an estimate.
  const gap = page.getByRole("region", { name: "Identified gap" });
  if (profile.diagnosis?.status === "most_supported") await expect(gap).toContainText("This is an estimate, not a fact.");
  await expect(page.getByRole("region", { name: "Recommended next action" })).toContainText(
    profile.transfer?.verdict === "shown" ? "You showed these skills on a new problem." : "Try another round",
  );
  await expectAxeClean(page);
});

test("with no assessed skills the Learning DNA dashboard says so plainly and invents nothing", async ({ page, request }) => {
  test.setTimeout(120_000);
  await openSampleSession(page);
  await runGradientLoopToProgress(page);
  const id = sessionIdOf(page);
  // Serve the real profile for this session with no concepts, as for a learner who assessed nothing.
  await page.route(`${API}/sessions/${id}/profile`, async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as Profile;
    await route.fulfill({ response: res, json: { ...body, concepts: [], snapshots: [], transfer: null, diagnosis: null } });
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your Learning DNA" })).toBeVisible();
  await expect(page.getByText("No skills have been assessed yet. Choose a concept and answer a problem, and your skill profile will appear here.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Learning DNA skill profile" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Identified gap" })).toContainText("No diagnosis was recorded in this session.");
  await expect(page.getByText("No before and after comparison is available yet.")).toBeVisible();
  // No percentage appears except the fixed rule text that defines "Secure" (mastery of 80% or more).
  const text = (await page.getByRole("main").innerText()).replace("mastery of 80% or more", "");
  expect(text).not.toMatch(/\d+%/);
  await expectAxeClean(page);
  // The unmodified API still has real data, so the empty state above came only from the empty profile.
  const real = await apiGet<Profile>(request, page, "/profile");
  expect(real.concepts.length).toBeGreaterThan(0);
});
