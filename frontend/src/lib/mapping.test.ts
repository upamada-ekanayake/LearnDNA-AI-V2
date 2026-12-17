import { describe, expect, it } from "vitest";
import type { GraphNode } from "@/lib/api/types";
import { catalogName, mappingBadge, groupForSelect, mappingInfo, mappingStatus, UNSUPPORTED_BASELINE_TEXT } from "./mapping";

const node = (id: string, patch: Partial<GraphNode> = {}): GraphNode => ({
  id,
  name: id,
  definition: "",
  sourced: true,
  layer: 0,
  x: 0,
  y: 0,
  mastery_state: "not_assessed",
  mastery: null,
  observations: 0,
  confidence_mean: null,
  self_rating: null,
  supported: false,
  ...patch,
});

describe("mapping", () => {
  it("uses the mapping status and falls back to the supported flag", () => {
    expect(mappingStatus(node("a", { mapping: { status: "ambiguous", catalog_id: null, confidence: 0.5 } }))).toBe("ambiguous");
    expect(mappingStatus(node("b", { supported: true }))).toBe("supported");
    expect(mappingStatus(node("c"))).toBe("unsupported");
  });

  it("has a badge and a one-line reason for each status", () => {
    expect(mappingInfo("supported").badge).toBe("Diagnosis available");
    expect(mappingInfo("ambiguous").badge).toBe("Needs your confirmation");
    expect(mappingInfo("unsupported").badge).toBe("Source-based learning only");
    for (const s of ["supported", "ambiguous", "unsupported"] as const) expect(mappingInfo(s).reason.length).toBeGreaterThan(10);
  });

  it("does not throw for a missing or unknown status", () => {
    expect(() => mappingInfo(undefined).badge).not.toThrow();
    expect(mappingInfo(undefined).badge).toBe("Source-based learning only");
    expect(mappingInfo("bogus" as never).badge).toBe("Source-based learning only");
  });
  it("shows Diagnosis available for an ambiguous mapping the learner confirmed", () => {
    expect(mappingBadge({ status: "ambiguous", confirmed: true })).toBe("Diagnosis available");
    expect(mappingBadge({ status: "ambiguous", confirmed: false })).toBe("Needs your confirmation");
    expect(mappingBadge({ status: "supported" })).toBe("Diagnosis available");
    expect(mappingBadge(undefined)).toBe("Source-based learning only");
  });
  it("names catalog topics in plain words", () => {
    expect(catalogName("gradient_descent")).toBe("gradient descent");
    expect(catalogName("conditional_probability")).toBe("conditional probability");
    expect(catalogName("probability")).toBe("conditional probability");
    expect(catalogName("other_topic")).toBe("other topic");
  });

  it("puts supported concepts first and groups the rest", () => {
    const groups = groupForSelect([
      node("u"),
      node("s2", { supported: true, name: "B" }),
      node("a", { mapping: { status: "ambiguous", catalog_id: null, confidence: 0.4 } }),
      node("s1", { supported: true, name: "A" }),
    ]);
    expect(groups.map((g) => g.status)).toEqual(["supported", "ambiguous", "unsupported"]);
    expect(groups[0]!.nodes.map((n) => n.id)).toEqual(["s2", "s1"]);
  });

  it("omits empty groups", () => {
    expect(groupForSelect([node("u")]).map((g) => g.status)).toEqual(["unsupported"]);
  });

  it("states the unsupported limitation without claiming a check", () => {
    expect(UNSUPPORTED_BASELINE_TEXT).toBe(
      "We can show you what your material says about this concept, but we cannot check your understanding of it yet.",
    );
  });
});
