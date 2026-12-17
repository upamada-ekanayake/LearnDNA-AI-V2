import { describe, expect, it } from "vitest";
import { clampCount, conditional, DEFAULT_TABLE, fraction } from "./probability";

describe("conditional probability table", () => {
  it("computes P(A | B) over the B column only, and the reversed and whole-table values for contrast", () => {
    const r = conditional(DEFAULT_TABLE);
    expect(r.nB).toBe(8);
    expect(r.nA).toBe(5);
    expect(r.total).toBe(20);
    expect(r.pAgivenB).toBeCloseTo(0.25, 12);
    expect(r.pBgivenA).toBeCloseTo(0.4, 12);
    expect(r.pAandB).toBeCloseTo(0.1, 12);
  });

  it("matches P(A and B) / P(B) for many tables", () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * 40);
    };
    for (let i = 0; i < 200; i += 1) {
      const t = { aB: rnd(), notAB: rnd(), aNotB: rnd(), notANotB: rnd() };
      const r = conditional(t);
      const total = t.aB + t.notAB + t.aNotB + t.notANotB;
      if (r.pAgivenB === null) {
        expect(t.aB + t.notAB).toBe(0);
        continue;
      }
      expect(r.pAgivenB).toBeCloseTo(t.aB / total / ((t.aB + t.notAB) / total), 12);
    }
  });

  it("returns null when a denominator is zero", () => {
    const r = conditional({ aB: 0, notAB: 0, aNotB: 0, notANotB: 0 });
    expect(r.pAgivenB).toBeNull();
    expect(r.pBgivenA).toBeNull();
    expect(r.pAandB).toBeNull();
  });

  it("clamps counts to whole numbers from 0 to 99", () => {
    expect(clampCount(-3)).toBe(0);
    expect(clampCount(150)).toBe(99);
    expect(clampCount(2.7)).toBe(3);
    expect(clampCount(Number.NaN)).toBe(0);
  });

  it("formats a fraction with its decimal", () => {
    expect(fraction(2, 8)).toBe("2 / 8 = 0.25");
    expect(fraction(1, 0)).toBe("1 / 0 is undefined");
  });
});
