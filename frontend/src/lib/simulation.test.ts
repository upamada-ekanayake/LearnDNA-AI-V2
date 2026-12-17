import { describe, expect, it } from "vitest";
import {
  clamp,
  closedForm,
  curvePoints,
  DEFAULTS,
  feedbackFor,
  fmt,
  gradient,
  isOvershooting,
  plotDomain,
  ticks,
  loss,
  nextX,
  simulate,
} from "./simulation";

describe("gradient descent maths (demo numbers)", () => {
  it("c=3, x0=5, lr=0.1 gives gradient 4, next x 4.6, loss after 2.56", () => {
    expect(gradient(5, 3)).toBe(4);
    expect(loss(5, 3)).toBe(4);
    const next = nextX(5, 3, 0.1, "subtract");
    expect(next).toBeCloseTo(4.6, 10);
    expect(loss(next, 3)).toBeCloseTo(2.56, 10);
  });

  it("adding the gradient moves to 5.4 and uphill", () => {
    const next = nextX(5, 3, 0.1, "add");
    expect(next).toBeCloseTo(5.4, 10);
    expect(loss(next, 3)).toBeGreaterThan(loss(5, 3));
  });

  it("simulate starts at step 0 with the starting point", () => {
    const s = simulate(DEFAULTS, 2);
    expect(s).toHaveLength(3);
    expect(s[0]).toEqual({ step: 0, x: 5, gradient: 4, loss: 4 });
    expect(s[1]?.x).toBeCloseTo(4.6, 10);
    expect(s[2]?.step).toBe(2);
  });

  it("matches x_n = c + (x0 - c)(1 - 2 lr)^n for many random parameters", () => {
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let i = 0; i < 200; i += 1) {
      const c = -2 + rnd() * 12;
      const x0 = -2 + rnd() * 12;
      const lr = 0.01 + rnd() * 1.19;
      const n = Math.floor(rnd() * 25);
      const steps = simulate({ c, x0, lr, direction: "subtract" }, n);
      const expected = closedForm(x0, c, lr, n);
      expect(steps[n]?.x).toBeCloseTo(expected, 6);
    }
  });

  it("subtracting converges for lr below 1 and diverges above 1", () => {
    const good = simulate({ ...DEFAULTS, lr: 0.4 }, 30);
    expect(good[30]?.loss).toBeLessThan(1e-6);
    expect(isOvershooting(0.4)).toBe(false);
    const bad = simulate({ ...DEFAULTS, lr: 1.1 }, 30);
    expect(isOvershooting(1.1)).toBe(true);
    expect(bad[30]!.loss).toBeGreaterThan(bad[0]!.loss);
    expect(isOvershooting(1)).toBe(false);
  });

  it("adding the gradient always increases the loss away from the minimum", () => {
    const s = simulate({ ...DEFAULTS, direction: "add" }, 10);
    for (let i = 1; i < s.length; i += 1) expect(s[i]!.loss).toBeGreaterThan(s[i - 1]!.loss);
  });
});

describe("feedback", () => {
  it("covers start, downhill, uphill, overshoot and converged", () => {
    const run = (p: Partial<typeof DEFAULTS>, n: number) => {
      const params = { ...DEFAULTS, ...p };
      return feedbackFor(params, simulate(params, n)[n]!);
    };
    expect(run({}, 0).kind).toBe("start");
    expect(run({}, 1).text).toBe("Moving downhill, toward the minimum");
    expect(run({ direction: "add" }, 1).text).toBe("Moving uphill: the update added the gradient");
    expect(run({ lr: 1.1 }, 1).text).toBe("Overshooting: learning rate too large");
    expect(run({ lr: 0.5 }, 2).text).toBe("Converged");
  });
});

describe("helpers", () => {
  it("clamps and formats", () => {
    expect(clamp(11, -2, 10)).toBe(10);
    expect(clamp(Number.NaN, -2, 10)).toBe(-2);
    expect(fmt(4.6)).toBe("4.60");
    expect(fmt(Infinity)).toBe("too large");
  });
  it("fits the plot around the minimum and the start", () => {
    expect(plotDomain(3, 5)).toEqual({ min: 0, max: 6 });
    const d = plotDomain(3, 10);
    expect(d.min).toBeLessThan(3 - 7);
    expect(d.max).toBeGreaterThan(10);
    const tk = ticks({ min: 0, max: 6 });
    expect(tk[0]).toBe(0);
    expect(tk.every((v) => v >= 0 && v <= 6)).toBe(true);
  });
  it("builds a curve through the minimum", () => {
    const pts = curvePoints(3, 17, { min: -1, max: 7 });
    expect(pts).toHaveLength(17);
    expect(pts[8]).toEqual({ x: 3, y: 0 });
  });
});
