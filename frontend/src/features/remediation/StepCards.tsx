import MathText from "@/components/MathText";
import { BADGE } from "@/components/ui";
import type { LessonStep } from "./lesson";

/** Numbered step cards for worked examples. The key step is marked in text, not only by colour. */
export default function StepCards({ steps, label }: { steps: LessonStep[]; label: string }) {
  return (
    <ol aria-label={label} className="m-0 list-none space-y-3 p-0">
      {steps.map((s, i) => (
        <li
          key={i}
          className={`flex gap-3 rounded-xl border-2 p-4 ${
            s.key ? "border-blue-800 bg-blue-50" : "border-slate-300 bg-white"
          }`}
        >
          <span className={BADGE} aria-hidden="true">
            {i + 1}
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            {s.key ? <p className="m-0 text-sm font-bold uppercase tracking-wide text-blue-900">Key step</p> : null}
            {s.formula ? (
              <code className="block break-words rounded-md bg-slate-900 px-3 py-2 font-mono text-base text-white">
                <MathText>{s.formula}</MathText>
              </code>
            ) : null}
            {s.why ? <p className="m-0 text-slate-800">
                <MathText>{s.why}</MathText>
              </p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
