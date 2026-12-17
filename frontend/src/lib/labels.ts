/** One place for student-facing wording of internal codes. */

export interface CauseInfo {
  label: string;
  /** One plain sentence about what the cause means. */
  plain: string;
}

const CAUSES: Record<string, CauseInfo> = {
  DERIV_ERROR: {
    label: "Derivative slip",
    plain: "The slope was worked out wrongly, for example with the wrong sign.",
  },
  UPDATE_DIRECTION: {
    label: "Update direction",
    plain: "The gradient was added instead of subtracted, so the step went uphill.",
  },
  LR_MISUSE: {
    label: "Learning rate use",
    plain: "The learning rate was left out or applied the wrong way when scaling the step.",
  },
  CONDITIONAL_REVERSED: {
    label: "Reversed conditional probability",
    plain: "You may have computed P(B | A) instead of P(A | B).",
  },
  WRONG_SAMPLE_SPACE: {
    label: "Wrong sample space",
    plain: "The denominator should only count outcomes where B happens.",
  },
  INDEPENDENCE_EXCLUSIVE_CONFUSION: {
    label: "Independent vs mutually exclusive",
    plain: "Independent and mutually exclusive events mixed up.",
  },
  ARITHMETIC_SLIP: {
    label: "Arithmetic slip",
    plain: "The idea was right, but a multiplication or subtraction went wrong.",
  },
  OTHER: {
    label: "Something else",
    plain: "A cause that the built-in list does not cover.",
  },
};

const readable = (s: string) => {
  const t = s.replace(/_/g, " ").toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function causeInfo(code: string | null | undefined, fallbackLabel?: string | null): CauseInfo {
  if (!code) return { label: fallbackLabel ?? "Not available yet", plain: "" };
  const known = CAUSES[code];
  if (known) return known;
  return { label: fallbackLabel ?? readable(code), plain: "" };
}

const SUBSKILLS: Record<string, string> = {
  derivative: "Derivative",
  update_direction: "Update direction",
  arithmetic: "Arithmetic",
  numerator: "Numerator",
  denominator: "Denominator",
  sample_space: "Sample space",
  conditional_direction: "Conditional direction",
};

export function subskillLabel(key: string): string {
  return SUBSKILLS[key] ?? readable(key);
}

/** Matches the backend mastery rule (bkt.py): secure needs enough independent evidence and high mastery. */
export const MASTERY_RULE_TEXT =
  "Secure means at least 3 independent observations, at least 2 correct, and mastery of 80% or more.";

export const LOW_EVIDENCE_TEXT = "Low evidence means fewer than 2 observations.";

export function isKnownCause(code: string | null | undefined): boolean {
  return Boolean(code && CAUSES[code]);
}

const STATES: Record<string, string> = {
  CREATED: "Getting started",
  MATERIAL_READY: "Material ready",
  GRAPH_READY: "Choosing a concept",
  PROFILED: "Ready to learn",
  TEACHING: "Reading the lesson",
  ASSESSING: "Answering the problem",
  HYPOTHESIZING: "Answering follow-up questions",
  PROBING: "Answering follow-up questions",
  CONCLUDED: "Reading your result",
  INCONCLUSIVE: "Reading your result",
  REMEDIATING: "Reading the fix-it lesson",
  PRACTICING: "Practising",
  TRANSFER: "Independent check",
  PROFILE_UPDATED: "Checking progress",
  COMPLETE: "Finished",
  FINISHED: "Finished",
};
/** The one place internal session state names become student-facing text. */
export function stateLabel(state: string | null | undefined): string {
  if (!state) return "Not started";
  return STATES[state] ?? readable(state);
}

/** Evidence wording that follows the backend rule (bkt.py): low evidence means fewer than 2 observations. */
export function evidenceLabel(observations: number): string {
  return observations < 2 ? "low evidence" : "enough evidence";
}
export const BEFORE_EXPLAINER =
  "Before is your own rating of how well you knew this, converted to an estimate. It is not an independent check.";

