/** Pure maths for the Gradient Descent Lab on f(x) = (x - c)^2. No React, no I/O. */

export type Direction = "subtract" | "add";

export interface LabParams {
  c: number;
  x0: number;
  lr: number;
  direction: Direction;
}

export interface LabStep {
  step: number;
  x: number;
  gradient: number;
  loss: number;
}

export const DEFAULTS: LabParams = { c: 3, x0: 5, lr: 0.1, direction: "subtract" };
export const LIMITS = {
  x0: { min: -2, max: 10, step: 0.1 },
  lr: { min: 0.01, max: 1.2, step: 0.01 },
  c: { min: -2, max: 10, step: 0.5 },
} as const;
export const PLOT_DOMAIN = { min: -4, max: 12 } as const;

/** Plot range around the minimum and the start, at least 6 wide, so the whole first steps are visible. */
export function plotDomain(c: number, x0: number): { min: number; max: number } {
  const half = Math.max(3, Math.abs(x0 - c) * 1.3);
  return { min: c - half, max: c + half };
}

/** About five round tick values inside the domain. */
export function ticks(d: { min: number; max: number }): number[] {
  const step = Math.max(1, Math.ceil((d.max - d.min) / 5));
  const out: number[] = [];
  for (let v = Math.ceil(d.min / step) * step; v <= d.max; v += step) out.push(v);
  return out;
}
export const CONVERGED_LOSS = 1e-3;

export const loss = (x: number, c: number): number => (x - c) ** 2;
export const gradient = (x: number, c: number): number => 2 * (x - c);

/** Next x for one update. Subtract is gradient descent; add moves uphill. */
export function nextX(x: number, c: number, lr: number, direction: Direction): number {
  const g = gradient(x, c);
  return direction === "subtract" ? x - lr * g : x + lr * g;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Steps 0..n, where step 0 is the starting point. */
export function simulate(params: LabParams, n: number): LabStep[] {
  const out: LabStep[] = [];
  let x = params.x0;
  for (let i = 0; i <= n; i += 1) {
    out.push({ step: i, x, gradient: gradient(x, params.c), loss: loss(x, params.c) });
    x = nextX(x, params.c, params.lr, params.direction);
  }
  return out;
}

/** Closed form for subtract steps: x_n = c + (x0 - c)(1 - 2 lr)^n. */
export function closedForm(x0: number, c: number, lr: number, n: number): number {
  return c + (x0 - c) * (1 - 2 * lr) ** n;
}

/** Each subtract step multiplies the distance from c by (1 - 2 lr). Above 1 in size, it grows. */
export function isOvershooting(lr: number): boolean {
  return Math.abs(1 - 2 * lr) > 1;
}

export type FeedbackKind = "start" | "converged" | "uphill" | "overshoot" | "downhill";

export interface Feedback {
  kind: FeedbackKind;
  text: string;
}

export const FEEDBACK_TEXT: Record<FeedbackKind, string> = {
  start: "Press Step to take the first update.",
  converged: "Converged",
  uphill: "Moving uphill: the update added the gradient",
  overshoot: "Overshooting: learning rate too large",
  downhill: "Moving downhill, toward the minimum",
};

export function feedbackFor(params: LabParams, current: LabStep): Feedback {
  const kind = ((): FeedbackKind => {
    if (current.step === 0) return current.loss < CONVERGED_LOSS ? "converged" : "start";
    if (current.loss < CONVERGED_LOSS) return "converged";
    if (params.direction === "add") return "uphill";
    if (isOvershooting(params.lr)) return "overshoot";
    return "downhill";
  })();
  return { kind, text: FEEDBACK_TEXT[kind] };
}

/** Points of the curve for the SVG plot. */
export function curvePoints(
  c: number,
  count = 64,
  domain: { min: number; max: number } = PLOT_DOMAIN,
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < count; i += 1) {
    const x = domain.min + ((domain.max - domain.min) * i) / (count - 1);
    pts.push({ x, y: loss(x, c) });
  }
  return pts;
}

export const fmt = (n: number, digits = 2): string => {
  if (!Number.isFinite(n)) return "too large";
  if (Math.abs(n) >= 1e6) return n.toExponential(2);
  return n.toFixed(digits);
};
