export interface KeyFact {
  label: string;
  value: string;
}

const PATTERN = /(f\(x\)\s*=\s*\(x\s*-\s*-?\d+(?:\.\d+)?\)\^2),\s*x\s*=\s*(-?\d+(?:\.\d+)?),\s*learning rate\s*=\s*(\d+(?:\.\d+)?)/;

/** Pulls the numbers out of a gradient-descent prompt so they can sit in a compact list. Empty when the prompt differs. */
export function keyFacts(promptMd: string): KeyFact[] {
  const m = PATTERN.exec(promptMd);
  if (!m) return [];
  return [
    { label: "Function", value: m[1] as string },
    { label: "Starting x", value: m[2] as string },
    { label: "Learning rate", value: m[3] as string },
  ];
}