import { describe, expect, it } from "vitest";
import { causeInfo, MASTERY_RULE_TEXT, subskillLabel } from "./labels";

describe("labels", () => {
  it("maps every internal cause code to a student-friendly label", () => {
    for (const code of ["DERIV_ERROR", "UPDATE_DIRECTION", "LR_MISUSE", "ARITHMETIC_SLIP", "OTHER"]) {
      const info = causeInfo(code);
      expect(info.label).not.toMatch(/[A-Z]_[A-Z]|^[A-Z]+$/);
      expect(info.plain.length).toBeGreaterThan(10);
    }
    expect(causeInfo("DERIV_ERROR").label).toBe("Derivative slip");
    expect(causeInfo("UPDATE_DIRECTION").label).toBe("Update direction");
  });

  it("falls back to the given label, then to a readable form, for unknown codes", () => {
    expect(causeInfo("NEW_CAUSE", "Something new").label).toBe("Something new");
    expect(causeInfo("NEW_CAUSE").label).toBe("New cause");
    expect(causeInfo(null).label).toBe("Not available yet");
  });

  it("knows the probability cause codes", () => {
    for (const code of ["CONDITIONAL_REVERSED", "WRONG_SAMPLE_SPACE", "INDEPENDENCE_EXCLUSIVE_CONFUSION"]) {
      expect(causeInfo(code).plain.length).toBeGreaterThan(10);
      expect(causeInfo(code).label).not.toMatch(/_/);
    }
    expect(causeInfo("WRONG_SAMPLE_SPACE").plain).toMatch(/denominator/);
  });
  it("labels sub-skills in plain words", () => {
    expect(subskillLabel("update_direction")).toBe("Update direction");
    expect(subskillLabel("unknown_thing")).toBe("Unknown thing");
  });

  it("states the real mastery rule", () => {
    expect(MASTERY_RULE_TEXT).toMatch(/at least 3 independent/);
    expect(MASTERY_RULE_TEXT).toMatch(/at least 2 correct/);
    expect(MASTERY_RULE_TEXT).toMatch(/80%/);
  });
});

describe("mastery markers", () => {
  it("uses a distinct, non-placeholder marker for each state", async () => {
    const { MASTERY } = await import("@/features/graph/mastery");
    const icons = Object.values(MASTERY).map((m) => m.icon);
    expect(new Set(icons).size).toBe(4);
    for (const icon of icons) expect(icon).not.toBe("?");
  });
});
describe("state and evidence labels", () => {
  it("never shows an internal state name", async () => {
    const { stateLabel } = await import("./labels");
    for (const s of ["CREATED", "GRAPH_READY", "ASSESSING", "PROBING", "CONCLUDED", "REMEDIATING", "PRACTICING", "TRANSFER", "PROFILE_UPDATED", "COMPLETE"]) {
      expect(stateLabel(s)).not.toMatch(/[A-Z]{3}/);
    }
    expect(stateLabel("COMPLETE")).toBe("Finished");
    expect(stateLabel("ASSESSING")).toBe("Answering the problem");
    expect(stateLabel("SOME_NEW_STATE")).toBe("Some new state");
  });
  it("calls fewer than 2 observations low evidence", async () => {
    const { evidenceLabel } = await import("./labels");
    expect(evidenceLabel(0)).toBe("low evidence");
    expect(evidenceLabel(1)).toBe("low evidence");
    expect(evidenceLabel(2)).toBe("enough evidence");
  });
});

