/** Pure maths for the conditional probability 2x2 table. Counts are whole numbers of outcomes. */

export interface CountTable {
  /** A and B */
  aB: number;
  /** not A and B */
  notAB: number;
  /** A and not B */
  aNotB: number;
  /** not A and not B */
  notANotB: number;
}

export const DEFAULT_TABLE: CountTable = { aB: 2, notAB: 6, aNotB: 3, notANotB: 9 };
export const MAX_COUNT = 99;

export interface ConditionalResult {
  total: number;
  nA: number;
  nB: number;
  pAgivenB: number | null;
  pBgivenA: number | null;
  pAandB: number | null;
}

const ratio = (n: number, d: number): number | null => (d === 0 ? null : n / d);

export function conditional(t: CountTable): ConditionalResult {
  const nB = t.aB + t.notAB;
  const nA = t.aB + t.aNotB;
  const total = nB + t.aNotB + t.notANotB;
  return {
    total,
    nA,
    nB,
    pAgivenB: ratio(t.aB, nB),
    pBgivenA: ratio(t.aB, nA),
    pAandB: ratio(t.aB, total),
  };
}

export function clampCount(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(MAX_COUNT, Math.max(0, Math.round(v)));
}

export function fraction(n: number, d: number): string {
  if (d === 0) return `${n} / ${d} is undefined`;
  return `${n} / ${d} = ${Number((n / d).toFixed(3))}`;
}
