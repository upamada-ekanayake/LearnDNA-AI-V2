import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API, expectAxeClean, expectNoHorizontalScroll } from "./phase06-helpers";

interface Summary {
  persona: string;
  first_answer: number | null;
  conclusion: { status: string; top_code: string | null; top_label: string | null; posterior: number } | null;
  remediation: { lesson_title: string } | null;
  transfer: { verdict: string } | null;
}

/** The two demo sessions the page created, read from this tab's sessionStorage (ids only are returned). */
async function demoSessions(page: Page): Promise<Array<{ id: string; token: string }>> {
  return page.evaluate(() => {
    const out: Array<{ id: string; token: string }> = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i) ?? "";
      if (k.startsWith("learndna:token:")) out.push({ id: k.slice("learndna:token:".length), token: sessionStorage.getItem(k) ?? "" });
    }
    return out;
  });
}

async function compareFromApi(request: APIRequestContext, a: { id: string; token: string }, b: { id: string; token: string }) {
  const res = await request.get(`${API}/demo/compare?a=${a.id}&b=${b.id}`, { headers: { "X-Session-Token-A": a.token, "X-Session-Token-B": b.token } });
  expect(res.status()).toBe(200);
  return (await res.json()) as { a: Summary; b: Summary };
}

for (const family of [
  { radio: "Gradient descent", value: "gradient_descent" },
  { radio: "Probability", value: "probability" },
]) {
  test(`'Run both students' for ${family.radio} runs the real workflow: same first answer, different causes and lessons`, async ({ page, request }) => {
    test.setTimeout(150_000);
    // Record every scripted step the page sends, to prove the result comes from running the workflow.
    const steps = new Map<string, number>();
    page.on("request", (r) => {
      const m = /\/demo\/sessions\/([^/]+)\/script-step$/.exec(r.url());
      if (m?.[1] && r.method() === "POST") steps.set(m[1], (steps.get(m[1]) ?? 0) + 1);
    });
    await page.goto("/demo");
    await page.getByRole("radio", { name: family.radio }).check();
    // Before running: no comparison, no results.
    await expect(page.getByRole("heading", { name: "Comparison" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Run progress" })).toHaveCount(0);
    await page.getByRole("button", { name: "Run both students" }).click();
    const progress = page.getByRole("region", { name: "Run progress" });
    await expect(progress).toBeVisible();
    await expect(progress).toContainText("Both students finished. The comparison is below.", { timeout: 120_000 });
    await expect(page.getByRole("button", { name: "Stop both students" })).toHaveCount(0);

    const sessions = await demoSessions(page);
    expect(sessions).toHaveLength(2);
    for (const s of sessions) expect(steps.get(s.id) ?? 0, "each student was driven through scripted steps").toBeGreaterThan(2);

    // The cards on screen show the API comparison for exactly these two sessions.
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(2);
    const labels = await cards.evaluateAll((els) => els.map((e) => e.querySelector("h4")?.textContent ?? ""));
    expect(labels[0]).toBe("Student A");
    expect(labels[1]).toMatch(/^Student B/);
    const pairs = [
      [sessions[0], sessions[1]],
      [sessions[1], sessions[0]],
    ] as const;
    // sessionStorage order is not guaranteed, so find the order whose personas are A then B.
    let data: { a: Summary; b: Summary } | null = null;
    for (const [x, y] of pairs) {
      const d = await compareFromApi(request, x as { id: string; token: string }, y as { id: string; token: string });
      if (d.a.persona === "A") data = d;
    }
    if (!data) throw new Error("no comparison with Student A first");
    expect(data.a.first_answer).not.toBeNull();
    expect(data.a.first_answer).toBe(data.b.first_answer);
    expect(data.a.conclusion?.status).toBe("most_supported");
    expect(data.b.conclusion?.status).toBe("most_supported");
    expect(data.a.conclusion?.top_code).not.toBe(data.b.conclusion?.top_code);
    expect(data.a.remediation?.lesson_title).toBeTruthy();
    expect(data.a.remediation?.lesson_title).not.toBe(data.b.remediation?.lesson_title);

    for (const [card, s] of [
      [cards.nth(0), data.a],
      [cards.nth(1), data.b],
    ] as const) {
      await expect(card).toContainText(String(s.first_answer));
      await expect(card).toContainText("Identical to the other student's answer");
      await expect(card).toContainText(`${Math.round((s.conclusion?.posterior ?? 0) * 100)}%`);
      await expect(card).toContainText(s.remediation?.lesson_title ?? "missing");
      await expect(card).toContainText("Most supported cause (an estimate). Not a certainty.");
      await expect(card).toContainText("Estimate from author-set priors. Not a calibrated or validated confidence.");
      await expect(card).toContainText("Verdict:");
    }
    const why = page.getByRole("region", { name: "Why the gaps differ" });
    await expect(why).toContainText("The system reached different most supported causes from their answers.");
    await expect(why).toContainText(`lesson: ${data.a.remediation?.lesson_title}`);
    await expect(why).toContainText(`lesson: ${data.b.remediation?.lesson_title}`);
    if (family.value === "gradient_descent") {
      await expect(page.getByRole("heading", { name: "Same wrong answer. Different learning gaps.", level: 3 })).toBeVisible();
      await expect(page.getByText(`Both students gave the same first answer: ${data.a.first_answer}. The correct answer is 4.6.`)).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { name: "Same first answer", level: 3 })).toBeVisible();
    }
    await expect(page.getByTestId("scripted-notice")).toBeVisible();
    await expectAxeClean(page);
  });
}

test("'Run both students' after Restart demo runs again on two new sessions and shows one fresh comparison", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/demo");
  await page.getByRole("button", { name: "Run both students" }).click();
  await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
  const first = (await demoSessions(page)).map((s) => s.id).sort();
  await page.getByRole("button", { name: "Restart demo" }).click();
  await expect(page.getByRole("region", { name: "Run progress" })).toHaveCount(0);
  await page.getByRole("button", { name: "Run both students" }).click();
  await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
  const all = (await demoSessions(page)).map((s) => s.id);
  expect(all.length).toBe(4);
  expect(all.filter((id) => !first.includes(id))).toHaveLength(2);
  await expect(page.getByRole("article")).toHaveCount(2);
});

for (const width of [320, 390]) {
  test.describe(`Phase 06 demo results at ${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });
    for (const radio of ["Gradient descent", "Probability"]) {
      test(`after 'Run both students' (${radio}) the page does not scroll sideways; only the comparison table scrolls`, async ({ page }) => {
        test.setTimeout(150_000);
        await page.goto("/demo");
        await page.getByRole("radio", { name: radio }).check();
        await page.getByRole("button", { name: "Run both students" }).click();
        await expect(page.getByRole("region", { name: "Run progress" })).toContainText("Both students finished.", { timeout: 120_000 });
        await expect(page.getByRole("article")).toHaveCount(2);
        await expectNoHorizontalScroll(page);
      });
    }
  });
}