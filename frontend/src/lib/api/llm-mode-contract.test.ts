import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The backend accepts exactly these llm_mode values (backend/app/api/sessions.py: Literal[...]).
// A mismatch makes "Use AI model" fail with "Invalid request: body.llm_mode" (found by the live browser test).
describe("llm_mode contract with the backend", () => {
  it("only sends values the backend accepts", () => {
    const backend = readFileSync(
      path.resolve(__dirname, "../../../../backend/app/api/sessions.py"),
      "utf-8",
    );
    const accepted = /llm_mode: Optional\[Literal\[([^\]]+)\]\]/.exec(backend)?.[1] ?? "";
    const values = accepted.split(",").map((v) => v.trim().replace(/["']/g, ""));
    const types = readFileSync(path.resolve(__dirname, "types.ts"), "utf-8");
    const sent = /export type LlmMode = ([^;]+);/.exec(types)?.[1] ?? "";
    const frontend = sent.split("|").map((v) => v.trim().replace(/["']/g, ""));
    expect(values.length).toBeGreaterThan(0);
    expect([...frontend].sort()).toEqual([...values].sort());
  });
});
