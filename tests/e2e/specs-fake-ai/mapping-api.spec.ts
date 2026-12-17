import { expect, test, type APIRequestContext } from "@playwright/test";
import { STUDY_TEXT } from "./material";

const API = "http://localhost:8765/api/v1";

interface Node {
  id: string;
  supported: boolean;
  mapping: { status: string; catalog_id: string | null; confirmed?: boolean; candidates: Array<{ catalog_id: string }>; evidence: Array<{ quote: string; page: number }> };
}

async function mappedSession(request: APIRequestContext) {
  const created = await request.post(`${API}/sessions`, { data: { llm_mode: "model" } });
  expect(created.status()).toBe(201);
  const s = (await created.json()) as { session_id: string; token: string };
  const h = { "X-Session-Token": s.token };
  const m = await request.post(`${API}/sessions/${s.session_id}/material`, { data: { text: STUDY_TEXT }, headers: h });
  expect(m.status()).toBe(202);
  const { job_id } = (await m.json()) as { job_id: string };
  for (let i = 0; i < 60; i += 1) {
    const job = (await (await request.get(`${API}/sessions/${s.session_id}/jobs/${job_id}`, { headers: h })).json()) as { status: string; error_code: string | null };
    if (job.status === "done") break;
    expect(job.status).not.toBe("failed");
    await new Promise((r) => setTimeout(r, 150));
  }
  const graph = (await (await request.get(`${API}/sessions/${s.session_id}/graph`, { headers: h })).json()) as { nodes: Node[] };
  return { id: s.session_id, h, nodes: Object.fromEntries(graph.nodes.map((n) => [n.id, n])) as Record<string, Node> };
}

test("extraction with the fake model maps only the gradient descent concept, with verbatim evidence", async ({ request }) => {
  const s = await mappedSession(request);
  expect(s.nodes["gradient-descent-parameter-update"]?.mapping.status).toBe("supported");
  expect(s.nodes["gradient-descent-parameter-update"]?.mapping.catalog_id).toBe("gradient_descent");
  const detail = (await (await request.get(`${API}/sessions/${s.id}/concepts/gradient-descent-parameter-update`, { headers: s.h })).json()) as { mapping: Node["mapping"] };
  expect(detail.mapping.evidence.length).toBeGreaterThan(0);
  for (const ev of detail.mapping.evidence) expect(STUDY_TEXT).toContain(ev.quote);
  for (const id of ["function", "derivative", "gradient", "learning-rate", "convergence", "gradient-boosting"]) {
    expect(s.nodes[id]?.mapping.status, id).toBe("unsupported");
    expect(s.nodes[id]?.supported, id).toBe(false);
  }
  expect(s.nodes["stochastic-gradient-descent"]?.mapping.status).toBe("ambiguous");
  expect(s.nodes["stochastic-gradient-descent"]?.supported).toBe(false);
});

test("an ambiguous concept accepts only its own candidate and then becomes supported", async ({ request }) => {
  const s = await mappedSession(request);
  const url = `${API}/sessions/${s.id}/concepts/stochastic-gradient-descent/mapping/confirm`;
  const detail = (await (await request.get(`${API}/sessions/${s.id}/concepts/stochastic-gradient-descent`, { headers: s.h })).json()) as { mapping: Node["mapping"] };
  const candidates = detail.mapping.candidates.map((c) => c.catalog_id);
  expect(candidates).toEqual(["gradient_descent"]);
  for (const bad of ["probability", "not_a_catalog", "../x"]) {
    const res = await request.post(url, { data: { catalog_id: bad }, headers: s.h });
    expect([409, 422], `${bad}: ${res.status()}`).toContain(res.status());
  }
  const unchanged = (await (await request.get(`${API}/sessions/${s.id}/graph`, { headers: s.h })).json()) as { nodes: Node[] };
  expect(unchanged.nodes.find((n) => n.id === "stochastic-gradient-descent")?.supported).toBe(false);
  // A concept with no candidate cannot be confirmed at all.
  const none = await request.post(`${API}/sessions/${s.id}/concepts/convergence/mapping/confirm`, { data: { catalog_id: "gradient_descent" }, headers: s.h });
  expect([409, 422]).toContain(none.status());
  const ok = await request.post(url, { data: { catalog_id: "gradient_descent" }, headers: s.h });
  expect(ok.status(), await ok.text()).toBe(200);
  const body = (await ok.json()) as { supported: boolean; mapping: { confirmed: boolean } };
  expect(body.supported).toBe(true);
  expect(body.mapping.confirmed).toBe(true);
});

test("a token of another session cannot confirm a mapping or read the concepts of an uploaded-material session", async ({ request }) => {
  const a = await mappedSession(request);
  const b = await mappedSession(request);
  const confirm = await request.post(`${API}/sessions/${b.id}/concepts/stochastic-gradient-descent/mapping/confirm`, {
    data: { catalog_id: "gradient_descent" },
    headers: a.h,
  });
  expect([401, 403, 404]).toContain(confirm.status());
  const concept = await request.get(`${API}/sessions/${b.id}/concepts/gradient-descent-parameter-update`, { headers: a.h });
  expect([401, 403, 404]).toContain(concept.status());
  const graph = await request.get(`${API}/sessions/${b.id}/graph`, { headers: a.h });
  expect([401, 403, 404]).toContain(graph.status());
});

