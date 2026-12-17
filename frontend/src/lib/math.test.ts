import { describe, expect, it } from "vitest";
import { displayText, formatMath, isFormatted } from "./math";

const show = (s: string) => displayText(formatMath(s));

describe("formatMath", () => {
  it("turns x^2 and (x - 3)^2 into superscripts", () => {
    expect(formatMath("x^2")).toEqual([
      { kind: "text", text: "x" },
      { kind: "sup", text: "2" },
    ]);
    const t = formatMath("f(x) = (x - 3)^2");
    expect(t.some((k) => k.kind === "sup" && k.text === "2")).toBe(true);
    expect(displayText(t)).toBe("f(x) = (x \u2212 3)2");
  });

  it("turns x_new and x_0 into subscripts but leaves snake_case words alone", () => {
    expect(formatMath("x_new = x_0")).toEqual([
      { kind: "text", text: "x" },
      { kind: "sub", text: "new" },
      { kind: "text", text: " = x" },
      { kind: "sub", text: "0" },
    ]);
    expect(formatMath("update_direction")).toEqual([{ kind: "text", text: "update_direction" }]);
  });

  it("keeps the probability fraction inline with a thin slash", () => {
    expect(show("P(A | B) = P(A and B) / P(B)")).toBe("P(A | B) = P(A and B)\u2009/\u2009P(B)");
  });

  it("does not guess other fractions", () => {
    expect(show("a / b")).toBe("a / b");
    expect(show("12 / 4")).toBe("12 / 4");
  });

  it("adds a prime, a middle dot, a minus sign and a root sign", () => {
    expect(show("f'(x) = 2(x - 3)")).toBe("f\u2032(x) = 2(x \u2212 3)");
    expect(show("2 * x and 2*x")).toBe("2 \u00b7 x and 2\u00b7x");
    expect(show("sqrt(16)")).toBe("\u221a(16)");
    expect(show("well-known x-3")).toBe("well-known x-3");
  });

  it("is idempotent on its visible text", () => {
    for (const s of ["x_new = x - 0.1 * g", "f'(x) = 2(x - 3)", "(x - 3)^2", "P(A|B) = P(A) / P(B)", "plain"]) {
      const once = show(s);
      expect(show(once)).toBe(once);
    }
  });

  it("never changes digits", () => {
    const digits = (s: string) => s.replace(/\D/g, "");
    for (const s of ["x_0 = 5, lr = 0.1, 2.56", "(x - 3)^2 = 4", "5 - 0.1 * 4 = 4.6", "sqrt(16) / 4"]) {
      expect(digits(show(s))).toBe(digits(s));
    }
  });

  it("keeps markup as plain text", () => {
    const t = formatMath("<script>alert(1)</script> x^2");
    expect(displayText(t)).toContain("<script>alert(1)</script>");
    expect(t.every((k) => k.kind !== "text" || typeof k.text === "string")).toBe(true);
  });

  it("reports whether anything changed", () => {
    expect(isFormatted("hello world", formatMath("hello world"))).toBe(false);
    expect(isFormatted("x^2", formatMath("x^2"))).toBe(true);
  });
});
