import { expect, test, type APIRequestContext } from "@playwright/test";

// Phase 07 defect P7-3: concurrent POST /items/next in the TRANSFER state may create two transfer items.
// The server only accepts an answer to the newest item, so the item already shown to the learner is rejected
// with 409 "This is not the current item." This reproduces it through the public API.
const API = "http://localhost:8765/api/v1";

async function toTransfer(request: APIRequestContext): Promise<{ id: string; h: Record<string, string> }> {
  const created = await request.post(`${API}/demo/sessions`, { data: { student: "A", family: "gradient_descent" } });
  expect(created.status()).toBe(201);
  const d = (await created.json()) as { session_id: string; token: string };
  const h = { "X-Session-Token": d.token };
  for (let i = 0; i < 60; i += 1) {
    const s = (await (await request.get(`${API}/sessions/${d.session_id}`, { headers: h })).json()) as { state: string };
    if (s.state === "TRANSFER") return { id: d.session_id, h };
    const step = await request.post(`${API}/demo/sessions/${d.session_id}/script-step`, { data: { submit: true }, headers: h });
    expect(step.status(), await step.text()).toBe(200);
  }
  throw new Error("the demo session never reached TRANSFER");
}

test("two simultaneous requests for the independent check return the same item, and that item can be answered", async ({ request }) => {
  const mismatches: string[] = [];
  for (let round = 0; round < 10; round += 1) {
    const s = await toTransfer(request);
    const [r1, r2, r3] = await Promise.all([0, 1, 2].map(() => request.post(`${API}/sessions/${s.id}/items/next`, { data: {}, headers: s.h })));
    const ids = await Promise.all([r1, r2, r3].map(async (r) => ((await r.json()) as { item_id?: string; id?: string }).item_id ?? ((await r.json()) as { id?: string }).id));
    if (new Set(ids).size > 1) mismatches.push(`round ${round}: ${ids.join(", ")}`);
    // The item a learner would see (the first response) must be answerable.
    const shown = ids[0] as string;
    const answer = await request.post(`${API}/sessions/${s.id}/responses`, {
      data: { item_id: shown, answer: 1, reasoning: "I worked this out step by step.", confidence: 3 },
      headers: s.h,
    });
    if (answer.status() !== 200) mismatches.push(`round ${round}: answering the shown item gave ${answer.status()} ${(await answer.text()).slice(0, 80)}`);
  }
  expect(mismatches, "independent-check items must not be duplicated by concurrent requests").toEqual([]);
});
