import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setToken } from "@/lib/session-store";
import { getSession, submitPdf } from "./client";
import { onUnauthorized } from "./unauthorized";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("unauthorized notifications", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("tells subscribers which session was rejected when a call gets 401", async () => {
    setToken("s1", "tok");
    fetchMock.mockResolvedValue(json(401, { error: { code: "unauthorized", message: "Missing, invalid or expired session token." } }));
    const seen: string[] = [];
    const off = onUnauthorized((id) => seen.push(id));
    await getSession("s1").catch(() => undefined);
    off();
    expect(seen).toEqual(["s1"]);
  });

  it("also tells subscribers about a 401 on the PDF upload", async () => {
    setToken("s2", "tok");
    fetchMock.mockResolvedValue(json(401, {}));
    const seen: string[] = [];
    const off = onUnauthorized((id) => seen.push(id));
    await submitPdf("s2", new File(["x"], "a.pdf", { type: "application/pdf" })).catch(() => undefined);
    off();
    expect(seen).toEqual(["s2"]);
  });

  it("stops notifying after unsubscribe", async () => {
    setToken("s1", "tok");
    fetchMock.mockResolvedValue(json(401, {}));
    const seen: string[] = [];
    onUnauthorized((id) => seen.push(id))();
    await getSession("s1").catch(() => undefined);
    expect(seen).toEqual([]);
  });
});
