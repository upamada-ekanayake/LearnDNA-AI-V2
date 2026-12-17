import { expect, test, type APIRequestContext } from "@playwright/test";
import { runBoth } from "./helpers";

const API = "http://localhost:8765/api/v1";

interface Created {
  session_id: string;
  token: string;
  state: string;
}

async function createDemo(request: APIRequestContext, student: string, family: string): Promise<Created> {
  const res = await request.post(`${API}/demo/sessions`, { data: { student, family } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as Created;
}

async function runToEnd(request: APIRequestContext, s: Created): Promise<void> {
  for (let i = 0; i < 80; i += 1) {
    const res = await request.post(`${API}/demo/sessions/${s.session_id}/script-step`, {
      data: { submit: true },
      headers: { "X-Session-Token": s.token },
    });
    if (res.status() === 409) return;
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as { state?: string; result?: { next?: { state?: string } } };
    if ((body.state ?? body.result?.next?.state) === "COMPLETE") return;
  }
  throw new Error("demo did not finish in 80 steps");
}

async function compare(request: APIRequestContext, a: Created, b: Created) {
  const res = await request.get(`${API}/demo/compare?a=${a.session_id}&b=${b.session_id}`, {
    headers: { "X-Session-Token-A": a.token, "X-Session-Token-B": b.token },
  });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as {
    a: { first_answer: number; conclusion: { status: string; top_code?: string | null }; transfer: { verdict: string }; remediation: { lesson_title: string } | null };
    b: typeof compare extends never ? never : { first_answer: number; conclusion: { status: string; top_code?: string | null }; transfer: { verdict: string }; remediation: { lesson_title: string } | null };
  };
}

test("probability demo: two learners, the same wrong answer, two different causes and lessons", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/demo");
  await page.getByRole("radio", { name: "Probability" }).check();
  await expect(page.getByText("Negative controls are available for the gradient descent demo only.")).toBeVisible();
  await page.getByRole("button", { name: "Start demo" }).click();
  await expect(page.getByRole("region", { name: "Student A" })).toBeVisible();
  await runBoth(page);
  const table = page.getByRole("table").filter({ hasText: "Measure" });
  await expect(table).toBeVisible({ timeout: 30_000 });
  const first = table.getByRole("row", { name: /First answer/ });
  const answerA = await first.getByRole("cell").nth(0).innerText();
  const answerB = await first.getByRole("cell").nth(1).innerText();
  expect(answerA.trim()).toBe(answerB.trim());
  expect(Number(answerA)).toBeGreaterThan(0);
  const cause = table.getByRole("row", { name: /Most supported cause/ });
  const causeA = (await cause.getByRole("cell").nth(0).innerText()).trim();
  const causeB = (await cause.getByRole("cell").nth(1).innerText()).trim();
  expect(causeA).toContain("most supported cause");
  expect(causeB).toContain("most supported cause");
  expect(causeA.split(",")[0]).not.toBe(causeB.split(",")[0]);
  const lesson = table.getByRole("row", { name: /Remediation lesson/ });
  const lessonA = (await lesson.getByRole("cell").nth(0).innerText()).trim();
  const lessonB = (await lesson.getByRole("cell").nth(1).innerText()).trim();
  expect(lessonA).not.toBe("Not available yet");
  expect(lessonA).not.toBe(lessonB);
  const transfer = table.getByRole("row", { name: /Transfer per sub-skill/ });
  await expect(transfer.getByRole("cell").nth(0)).toContainText("Verdict:");
  await expect(transfer.getByRole("cell").nth(1)).toContainText("Verdict:");
});

test("probability demo API: same wrong first answer, different causes and lessons", async ({ request }) => {
  const a = await createDemo(request, "A", "probability");
  const b = await createDemo(request, "B", "probability");
  await Promise.all([runToEnd(request, a), runToEnd(request, b)]);
  const data = await compare(request, a, b);
  expect(data.a.first_answer).toBe(data.b.first_answer);
  expect(data.a.conclusion.status).toBe("most_supported");
  expect(data.b.conclusion.status).toBe("most_supported");
  expect(data.a.conclusion.top_code).not.toBe(data.b.conclusion.top_code);
  expect(data.a.remediation?.lesson_title).toBeTruthy();
  expect(data.a.remediation?.lesson_title).not.toBe(data.b.remediation?.lesson_title);
});

test("probability negative control: a learner who keeps the misconception is 'not yet shown'", async ({ request }) => {
  const a = await createDemo(request, "A_retains", "probability");
  const b = await createDemo(request, "B", "probability");
  await Promise.all([runToEnd(request, a), runToEnd(request, b)]);
  const data = await compare(request, a, b);
  expect(data.a.transfer.verdict).toBe("not_yet_shown");
  expect(data.b.transfer.verdict).not.toBe("not_yet_shown");
});

test("probability uncertain case: answers that give no usable evidence are never a 'most supported cause'", async ({ request }) => {
  const a = await createDemo(request, "DONT_KNOW", "probability");
  const b = await createDemo(request, "B", "probability");
  await Promise.all([runToEnd(request, a), runToEnd(request, b)]);
  const data = await compare(request, a, b);
  expect(data.a.conclusion.status).not.toBe("most_supported");
});
