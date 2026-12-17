import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearToken, getToken, setToken, tokenKey } from "@/lib/session-store";
import { ApiError, confirmMapping, getJob, getSession, pollJob } from "./client";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("api client", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends X-Session-Token from the session store", async () => {
    setToken("s1", "tok-abc");
    fetchMock.mockResolvedValue(json(200, { state: "GRAPH_READY", target_concept_id: null, llm_mode: "rules_only", model_calls_used: 0 }));
    await getSession("s1");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/api/v1/sessions/s1");
    expect((init.headers as Record<string, string>)["X-Session-Token"]).toBe("tok-abc");
    expect(url).not.toContain("tok-abc");
  });

  it("confirmMapping returns the mapping from the {concept_id, supported, mapping} reply", async () => {
    setToken("s1", "tok");
    const mapping = { status: "ambiguous", catalog_id: "gradient_descent", confidence: 0.5, candidates: [], evidence: [], reasons: [], confirmed: true };
    fetchMock.mockResolvedValue(json(200, { concept_id: "q", supported: true, mapping }));
    const out = await confirmMapping("s1", "q", "gradient_descent");
    expect(out).toEqual(mapping);
  });  it("parses the error body into an ApiError", async () => {
    setToken("s1", "tok");
    fetchMock.mockResolvedValue(
      json(503, { error: { code: "model_unavailable", message: "Model down", retryable: true, fallback: "rules_only" } }),
    );
    const err = await getSession("s1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    const apiErr = err as ApiError;
    expect(apiErr.code).toBe("model_unavailable");
    expect(apiErr.message).toBe("Model down");
    expect(apiErr.retryable).toBe(true);
    expect(apiErr.fallback).toBe("rules_only");
  });

  it("clears the stored token on 401 and throws unauthorized", async () => {
    setToken("s1", "tok");
    fetchMock.mockResolvedValue(
      json(401, { error: { code: "unauthorized", message: "Bad token", retryable: false, fallback: null } }),
    );
    const err = await getSession("s1").catch((e: unknown) => e);
    expect((err as ApiError).code).toBe("unauthorized");
    expect(getToken("s1")).toBeNull();
  });

  it("pollJob backs off and resolves when the job is done", async () => {
    setToken("s1", "tok");
    fetchMock
      .mockResolvedValueOnce(json(200, { status: "running", stage: "reading", progress: 0.1, fallback_used: false }))
      .mockResolvedValueOnce(json(200, { status: "done", progress: 1, fallback_used: true }));
    const job = await pollJob("s1", "j1", { initialDelayMs: 1, maxDelayMs: 2 });
    expect(job.status).toBe("done");
    expect(job.fallback_used).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("pollJob stops when the signal is aborted", async () => {
    setToken("s1", "tok");
    fetchMock.mockResolvedValue(json(200, { status: "running", fallback_used: false }));
    const ctrl = new AbortController();
    const p = pollJob("s1", "j1", { signal: ctrl.signal, initialDelayMs: 50 });
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });

  it("getJob reads the job path", async () => {
    setToken("s1", "tok");
    fetchMock.mockResolvedValue(json(200, { status: "done", fallback_used: false }));
    await getJob("s1", "j9");
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("/sessions/s1/jobs/j9");
  });
});

describe("session store", () => {
  beforeEach(() => sessionStorage.clear());

  it("uses the per-session key in sessionStorage and never touches localStorage", () => {
    setToken("abc", "secret");
    expect(tokenKey("abc")).toBe("learndna:token:abc");
    expect(sessionStorage.getItem("learndna:token:abc")).toBe("secret");
    expect(localStorage.length).toBe(0);
    clearToken("abc");
    expect(getToken("abc")).toBeNull();
  });
});
