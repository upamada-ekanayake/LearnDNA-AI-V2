/** Reads a lesson (Markdown from the catalog or an AI draft) into blocks the UI can draw as cards.
 *  Anything it does not recognise stays as Markdown text, so free-form lessons still render. */
export interface LessonStep {
  /** A formula for this step, shown on its own line. */
  formula: string | null;
  /** A short why-line. */
  why: string;
  /** The step that reaches the result. */
  key: boolean;
}

export type LessonBlock =
  | { kind: "text"; md: string }
  | { kind: "formula"; formula: string }
  | { kind: "example"; steps: LessonStep[] }
  | { kind: "steps"; steps: LessonStep[] };

const MATH = /[\w'.()]+(?:\s*[-+*/^=]\s*[\w'.()]+)+/g;
const WHOLE_MATH = /^[\w'.()]+(?:\s*[-+*/^=]\s*[\w'.()]+)+$/;
const MIN_COVER = 0.6;

function formulaOf(clause: string): string | null {
  const text = clause.trim().replace(/[.;]$/, "");
  let best: string | null = null;
  for (const m of text.matchAll(MATH)) {
    if (m[0].includes("=") && (best === null || m[0].length > best.length)) best = m[0];
  }
  return best !== null && best.length / text.length >= MIN_COVER ? best : null;
}

function stepFromSentence(sentence: string): Omit<LessonStep, "key"> {
  const clauses = sentence.split(/,\s+|:\s+/);
  const idx = clauses.findIndex((c) => formulaOf(c) !== null);
  if (idx === -1) return { formula: null, why: sentence.trim() };
  const formula = formulaOf(clauses[idx] as string);
  const why = clauses
    .filter((_, i) => i !== idx)
    .join(", ")
    .replace(/[.;]$/, "")
    .trim();
  return { formula, why };
}

function withKey(raw: Array<Omit<LessonStep, "key">>): LessonStep[] {
  let last = -1;
  raw.forEach((s, i) => {
    if (s.formula) last = i;
  });
  return raw.map((s, i) => ({ ...s, key: i === last }));
}

export function parseLesson(md: string): LessonBlock[] {
  const blocks: LessonBlock[] = [];
  for (const para of md.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    const lines = para.split("\n").map((l) => l.trim());
    if (/^Example:\s*/i.test(para)) {
      const body = para.replace(/^Example:\s*/i, "").replace(/\s*\n\s*/g, " ");
      const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
      blocks.push({ kind: "example", steps: withKey(sentences.map(stepFromSentence)) });
    } else if (lines.every((l) => /^\d+\.\s+/.test(l))) {
      blocks.push({ kind: "steps", steps: withKey(lines.map((l) => stepFromSentence(l.replace(/^\d+\.\s+/, "")))) });
    } else if (lines.length === 1 && WHOLE_MATH.test(para.replace(/\.$/, "")) && para.includes("=")) {
      blocks.push({ kind: "formula", formula: para.replace(/\.$/, "") });
    } else {
      blocks.push({ kind: "text", md: para });
    }
  }
  return blocks;
}

/** One step per non-empty line, for worked examples written as a list. */
export function parseSteps(md: string): LessonStep[] {
  const lines = md
    .split("\n")
    .map((l) => l.trim().replace(/^(?:\d+[.)]|[-*])\s+/, ""))
    .filter(Boolean);
  return withKey(lines.map(stepFromSentence));
}
