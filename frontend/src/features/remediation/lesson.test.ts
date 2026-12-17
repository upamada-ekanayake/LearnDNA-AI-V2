import { describe, expect, it } from "vitest";
import { parseLesson, parseSteps } from "./lesson";

const DERIV = [
  "To find the slope of f(x) = (x - c)^2, use the power rule.",
  "",
  "- Power rule: the derivative of u^2 is 2u.",
  "- Chain rule: multiply by the derivative of the inside.",
  "",
  "Example: for f(x) = (x - 1)^2 at x = 4, f'(4) = 2 * (4 - 1) = 6. Check the sign: 4 is right of 1, so a positive slope fits.",
  "",
  "A quick self-check: substitute your x into (x - c) first, then double it.",
].join("\n");

describe("parseLesson", () => {
  it("turns an Example paragraph into numbered steps with the formula on its own line", () => {
    const blocks = parseLesson(DERIV);
    const example = blocks.find((b) => b.kind === "example");
    expect(example).toBeDefined();
    if (example?.kind !== "example") return;
    expect(example.steps).toHaveLength(2);
    expect(example.steps[0]?.formula).toBe("f'(4) = 2 * (4 - 1) = 6");
    expect(example.steps[0]?.why).toBe("for f(x) = (x - 1)^2 at x = 4");
    expect(example.steps[1]?.formula).toBeNull();
    expect(example.steps[1]?.why).toMatch(/^Check the sign/);
  });

  it("marks the last step that has a formula as the key step", () => {
    const blocks = parseLesson(DERIV);
    const example = blocks.find((b) => b.kind === "example");
    if (example?.kind !== "example") throw new Error("no example");
    expect(example.steps.map((s) => s.key)).toEqual([true, false]);
  });

  it("keeps other paragraphs as markdown text and a lone formula line as a formula block", () => {
    const blocks = parseLesson("The update rule is:\n\nx_new = x_old - lr * gradient\n\nThe minus sign matters.");
    expect(blocks.map((b) => b.kind)).toEqual(["text", "formula", "text"]);
    const f = blocks[1];
    expect(f?.kind === "formula" && f.formula).toBe("x_new = x_old - lr * gradient");
  });

  it("reads a numbered list as steps", () => {
    const blocks = parseLesson("Walk through it:\n\n1. Write the function, for example f(x) = (x - 1)^2.\n2. Evaluate it at the current x.");
    const steps = blocks.find((b) => b.kind === "steps");
    if (steps?.kind !== "steps") throw new Error("no steps");
    expect(steps.steps).toHaveLength(2);
    expect(steps.steps[1]?.why).toBe("Evaluate it at the current x.");
  });

  it("falls back to plain text for free-form lessons", () => {
    const blocks = parseLesson("Move **against** the gradient.");
    expect(blocks).toEqual([{ kind: "text", md: "Move **against** the gradient." }]);
  });

  it("returns no blocks for empty input", () => {
    expect(parseLesson("  \n ")).toEqual([]);
  });
});

describe("parseSteps", () => {
  it("turns each line of a worked example into a step, list markers removed, last formula marked key", () => {
    const steps = parseSteps("1. Gradient: g = 2 * (5 - 3) = 4\n2. Step: x_new = 5 - 0.1 * 4 = 4.6\n\n- Loss goes down");
    expect(steps).toHaveLength(3);
    expect(steps[0]!.formula).toBe("g = 2 * (5 - 3) = 4");
    expect(steps[1]!.formula).toBe("x_new = 5 - 0.1 * 4 = 4.6");
    expect(steps[1]!.key).toBe(true);
    expect(steps[2]!.formula).toBeNull();
    expect(steps[2]!.why).toBe("Loss goes down");
  });
  it("returns no steps for empty text", () => {
    expect(parseSteps("  \n ")).toEqual([]);
  });
});
