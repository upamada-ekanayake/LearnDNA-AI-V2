import { expect, test, type APIRequestContext } from "@playwright/test";

const API = "http://localhost:8765/api/v1";

interface Session {
  id: string;
  h: { "X-Session-Token": string };
}

async function sampleSession(request: APIRequestContext, sample = "gradient_descent"): Promise<Session> {
  const created = await request.post(`${API}/sessions`, { data: { llm_mode: "rules_only" } });
  expect(created.status()).toBe(201);
  const body = (await created.json()) as { session_id: string; token: string };
  const h = { "X-Session-Token": body.token } as const;
  const m = await request.post(`${API}/sessions/${body.session_id}/material`, { data: { sample }, headers: h });
  expect(m.status()).toBe(202);
  for (let i = 0; i < 40; i += 1) {
    const job = (await (await request.get(`${API}/sessions/${body.session_id}/jobs/${((await m.json()) as { job_id: string }).job_id}`, { headers: h })).json()) as { status: string };
    if (job.status === "done") break;
    await new Promise((r) => setTimeout(r, 150));
  }
  return { id: body.session_id, h };
}

test.describe("session isolation", () => {
  let a: Session;
  let b: Session;
  test.beforeAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    a = await sampleSession(request);
    b = await sampleSession(request);
    await request.dispose();
  });

  const denied = (status: number) => expect([401, 403, 404]).toContain(status);

  test("a token of session A cannot read the graph, a concept or the profile of session B", async ({ request }) => {
    for (const path of ["graph", "concepts/update_rule", "profile", "teaching", "diagnosis"]) {
      const res = await request.get(`${API}/sessions/${b.id}/${path}`, { headers: a.h });
      denied(res.status());
      expect(await res.text()).not.toContain("update_rule\"");
    }
  });

  test("a token of session A cannot submit teach-back to, or confirm a mapping in, session B", async ({ request }) => {
    const tb = await request.post(`${API}/sessions/${b.id}/teachback`, {
      data: { text: "Gradient descent subtracts the gradient scaled by the learning rate." },
      headers: a.h,
    });
    denied(tb.status());
    const confirm = await request.post(`${API}/sessions/${b.id}/concepts/update_rule/mapping/confirm`, {
      data: { catalog_id: "gradient_descent" },
      headers: a.h,
    });
    denied(confirm.status());
  });

  test("no token and a made-up token are rejected with 401", async ({ request }) => {
    for (const headers of [{} as Record<string, string>, { "X-Session-Token": "not-a-real-token" } as Record<string, string>]) {
      const g = await request.get(`${API}/sessions/${b.id}/graph`, { headers });
      expect(g.status()).toBe(401);
      const t = await request.post(`${API}/sessions/${b.id}/teachback`, { data: { text: "x".repeat(30) }, headers });
      expect(t.status()).toBe(401);
    }
  });

  test("a session's own token still works (control)", async ({ request }) => {
    const res = await request.get(`${API}/sessions/${b.id}/graph`, { headers: b.h });
    expect(res.status()).toBe(200);
  });
});

test.describe("mapping confirmation and teach-back input validation", () => {
  test("confirming a catalog id that is not a candidate is rejected and the mapping is unchanged", async ({ request }) => {
    const s = await sampleSession(request, "probability");
    const before = await (await request.get(`${API}/sessions/${s.id}/graph`, { headers: s.h })).json();
    for (const [concept, catalog] of [
      ["sample_space", "gradient_descent"], // unsupported concept, real catalog
      ["conditional_probability", "gradient_descent"], // supported concept, another family
      ["conditional_probability", "not_a_catalog"],
      ["no_such_concept", "probability"],
    ] as const) {
      const res = await request.post(`${API}/sessions/${s.id}/concepts/${concept}/mapping/confirm`, { data: { catalog_id: catalog }, headers: s.h });
      expect([404, 409, 422], `${concept} -> ${catalog}: ${res.status()}`).toContain(res.status());
    }
    for (const bad of ["../x", "", "A B", "x".repeat(200)]) {
      const res = await request.post(`${API}/sessions/${s.id}/concepts/conditional_probability/mapping/confirm`, { data: { catalog_id: bad }, headers: s.h });
      expect(res.status(), `catalog_id=${JSON.stringify(bad).slice(0, 20)}`).toBe(422);
    }
    const extra = await request.post(`${API}/sessions/${s.id}/concepts/conditional_probability/mapping/confirm`, {
      data: { catalog_id: "probability", status: "supported" },
      headers: s.h,
    });
    expect(extra.status()).toBe(422);
    const after = await (await request.get(`${API}/sessions/${s.id}/graph`, { headers: s.h })).json();
    expect(after).toEqual(before);
  });

  test("teach-back validates its input: length bounds, extra fields and missing text", async ({ request }) => {
    const s = await sampleSession(request);
    const post = (data: unknown) => request.post(`${API}/sessions/${s.id}/teachback`, { data, headers: s.h });
    expect((await post({ text: "short" })).status()).toBe(422);
    expect((await post({ text: "x".repeat(2001) })).status()).toBe(422);
    expect((await post({ text: "x".repeat(30), extra: 1 })).status()).toBe(422);
    expect((await post({})).status()).toBe(422);
    // A valid text is still refused before the lesson: teach-back is only open after remediation.
    const early = await post({ text: "Gradient descent subtracts the gradient and the learning rate scales each step." });
    expect(early.status()).toBe(409);
  });

  test("an oversized multipart upload is rejected with 413 before it is processed", async ({ request }) => {
    const created = await request.post(`${API}/sessions`, { data: { llm_mode: "rules_only" } });
    const body = (await created.json()) as { session_id: string; token: string };
    const big = Buffer.alloc(11 * 1024 * 1024, 0x20);
    const res = await request.post(`${API}/sessions/${body.session_id}/material`, {
      headers: { "X-Session-Token": body.token },
      multipart: { file: { name: "big.pdf", mimeType: "application/pdf", buffer: big } },
    });
    expect(res.status()).toBe(413);
  });
});

