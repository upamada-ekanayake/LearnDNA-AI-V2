import type { DemoPersona, DemoStep } from "@/lib/api/types";
import { stateLabel } from "@/lib/labels";

export const BUTTON =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-4 py-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-60";

export const NEGATIVE_CONTROLS: Array<{ value: Exclude<DemoPersona, "A" | "B">; label: string }> = [
  { value: "A_retains", label: "Student A keeps the misconception after the lesson" },
  { value: "B_retains", label: "Student B keeps the misconception after the lesson" },
  { value: "DONT_KNOW", label: "Answers I don't know on a required step" },
  { value: "OMIT_FIELD", label: "Leaves a required field empty" },
  { value: "CONFLICT", label: "Reasoning conflicts with the fields" },
];

export const COMPARE_STATES = new Set([
  "CONCLUDED",
  "INCONCLUSIVE",
  "REMEDIATING",
  "PRACTICING",
  "TRANSFER",
  "PROFILE_UPDATED",
  "COMPLETE",
]);

export const ACTION_TEXT: Record<string, string> = {
  to_remediation: "Moved on to the lesson.",
  remediation_viewed: "Read the lesson.",
  practice_done: "Finished assisted practice.",
  finish: "Finished the session.",
};

export function describeStep(step: DemoStep): { text: string; state: string | null } {
  if ("action_taken" in step) {
    return { text: ACTION_TEXT[step.action_taken] ?? stateLabel(step.action_taken), state: step.state };
  }
  const p = step.proposed_response;
  const answer = p.dont_know ? "I don't know" : p.answer === null ? "no answer" : String(p.answer);
  const parts = [`Proposed answer: ${answer}.`, `Reasoning: ${p.reasoning || "none"}.`];
  const r = step.result;
  if (r) {
    const claims = r.claims.map((c) => `${c.name} = ${c.value}`).join(", ");
    parts.push(`Claims read: ${claims || "none"}.`, `Next: ${stateLabel(r.next.state)}.`);
  }
  return { text: parts.join(" "), state: step.result?.next.state ?? null };
}

/** What happened when a student was run to the end. */
export type RunOutcome =
  | { status: "complete" }
  | { status: "stopped" }
  | { status: "manual" }
  | { status: "error"; message: string };

/** The page drives a student column through this handle. */
export interface ColumnHandle {
  runToEnd: () => Promise<RunOutcome>;
  stop: () => void;
}

/** Order of states a demo student moves through. Used only to draw a progress bar, never to report a result. */
export const PIPELINE = [
  "ASSESSING",
  "HYPOTHESIZING",
  "PROBING",
  "CONCLUDED",
  "REMEDIATING",
  "PRACTICING",
  "TRANSFER",
  "PROFILE_UPDATED",
  "COMPLETE",
] as const;

export function pipelineIndex(state: string): number {
  const s = state === "INCONCLUSIVE" ? "CONCLUDED" : state;
  const i = (PIPELINE as readonly string[]).indexOf(s);
  return i < 0 ? 0 : i;
}