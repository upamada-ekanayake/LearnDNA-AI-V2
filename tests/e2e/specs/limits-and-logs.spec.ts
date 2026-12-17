import { expect, test } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import os from "node:os";
import path from "node:path";

// A second backend with the PRODUCTION limits (120 requests and 10 new sessions per minute per IP), on port 8791,
// started from the same launcher. Its stdout and stderr are captured so the logs can be searched for learner text.
// It runs with rules-only mode, no model key and a working directory without a .env file.
const PORT = 8791; // not 8766: that port is used by manual live-AI backends, and a foreign server would make the log capture meaningless
const API = `http://127.0.0.1:${PORT}/api/v1`;
const root = path.resolve(__dirname, "..", "..", "..");
const python = path.join(root, "backend", ".venv-clean", "Scripts", "python.exe");

test.describe.configure({ mode: "serial" });

let child: ChildProcess | undefined;
let logs = "";

test.beforeAll(async () => {
  test.setTimeout(60_000);
  child = spawn(python, [path.join(root, "tests", "e2e", "serve_backend.py")], {
    cwd: path.join(root, "tests", "e2e"),
    env: {
      ...process.env,
      E2E_DEFAULT_LIMITS: "1",
      E2E_PORT: String(PORT),
      LLM_MODE: "rules_only",
      ALLOWED_ORIGINS: "http://localhost:3000",
      DATABASE_PATH: path.join(os.tmpdir(), "learndna-e2e-limits.sqlite3"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (d: Buffer) => (logs += d.toString()));
  child.stderr?.on("data", (d: Buffer) => (logs += d.toString()));
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${API}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("the limits backend did not start");
});

test.afterAll(() => {
  child?.kill();
});

test("teach-back text and learner answers never appear in the server logs", async ({ request }) => {
  const marker = "ZQXMARKER7431";
  // A scripted learner (the demo persona) submits real answers with written reasoning, then reaches the lesson.
  const demo = await request.post(`${API}/demo/sessions`, { data: { student: "A" } });
  expect(demo.status()).toBe(201);
  const d = (await demo.json()) as { session_id: string; token: string };
  let reasoning = "";
  for (let i = 0; i < 80; i += 1) {
    const step = await request.post(`${API}/demo/sessions/${d.session_id}/script-step`, { data: { submit: true }, headers: { "X-Session-Token": d.token } });
    if (step.status() === 409) break;
    const body = (await step.json()) as { proposed_response?: { reasoning?: string }; state?: string; result?: { next?: { state?: string } } };
    if (body.proposed_response?.reasoning && !reasoning) reasoning = body.proposed_response.reasoning;
    if ((body.state ?? body.result?.next?.state) === "COMPLETE") break;
  }
  expect(reasoning.length).toBeGreaterThan(10);
  const ok = await request.post(`${API}/sessions/${d.session_id}/teachback`, {
    data: { text: `Gradient descent subtracts the gradient ${marker} scaled by the learning rate.` },
    headers: { "X-Session-Token": d.token },
  });
  expect(ok.status(), await ok.text()).toBe(200);
  const invalid = await request.post(`${API}/sessions/${d.session_id}/teachback`, { data: { text: `short ${marker}` }, headers: { "X-Session-Token": d.token } });
  expect(invalid.status()).toBe(422);
  expect(await invalid.text()).not.toContain(marker); // validation errors do not echo the text back
  expect(logs).toContain("Uvicorn running"); // the capture works
  expect(logs).not.toContain(marker);
  expect(logs).not.toContain(reasoning);
});
test("a burst of requests is answered with 429 and Retry-After", async ({ request }) => {
  const statuses: number[] = [];
  let retryAfter: string | undefined;
  for (let i = 0; i < 140; i += 1) {
    const res = await request.get(`${API}/health`);
    statuses.push(res.status());
    if (res.status() === 429) retryAfter = res.headers()["retry-after"];
  }
  expect(statuses.filter((x) => x === 429).length).toBeGreaterThan(0);
  expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
  expect(retryAfter).toBeTruthy();
});

test("the session creation limit alone returns 429 on the 11th new session in a minute", async () => {
  // A second server instance avoids sharing the per-IP window with the burst test above.
  const second = spawn(python, [path.join(root, "tests", "e2e", "serve_backend.py")], {
    cwd: path.join(root, "tests", "e2e"),
    env: {
      ...process.env,
      E2E_DEFAULT_LIMITS: "1",
      E2E_PORT: String(PORT + 1),
      LLM_MODE: "rules_only",
      ALLOWED_ORIGINS: "http://localhost:3000",
      DATABASE_PATH: path.join(os.tmpdir(), "learndna-e2e-limits2.sqlite3"),
    },
    stdio: "ignore",
  });
  try {
    const base = `http://127.0.0.1:${PORT + 1}/api/v1`;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await fetch(`${base}/health`)).ok) break;
      } catch {
        // wait
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    const codes: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const res = await fetch(`${base}/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ llm_mode: "rules_only" }),
      });
      codes.push(res.status);
    }
    expect(codes.slice(0, 10).every((c) => c === 201)).toBe(true);
    expect(codes.slice(10).every((c) => c === 429)).toBe(true);
  } finally {
    second.kill();
  }
});


