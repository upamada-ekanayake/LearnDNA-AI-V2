"use client";

import { useEffect, useRef } from "react";
import { useReportStep } from "./AppHeader";
import Progress from "./kit/Progress";

export const STEPS = [
  "Material",
  "Graph",
  "About you",
  "Learn",
  "Solve",
  "Why?",
  "Fix it",
  "Independent check",
  "Progress",
] as const;

/** One plain sentence per step: what the learner should do here. */
const INSTRUCTIONS: Record<number, string> = {
  1: "Choose the material you want to learn from.",
  2: "Look at the concepts found in your material, then pick the one to work on.",
  3: "Tell us how well you think you know this concept.",
  4: "Read the short lesson, then continue.",
  5: "Solve the problem, show your steps and explain your thinking.",
  6: "Answer a few short questions so the app can see how you got your answer.",
  7: "Read what your answers suggest, then follow the lesson built for that cause.",
  8: "Try a new problem on your own to check the skill.",
  9: "See how your skills changed and what to practise next.",
};

interface StepHeaderProps {
  /** 1-based index into STEPS. */
  current: number;
}

export default function StepHeader({ current }: StepHeaderProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const name = STEPS[current - 1] ?? "";
  useReportStep(current);

  useEffect(() => {
    headingRef.current?.focus();
  }, [current]);

  return (
    <header className="space-y-3">
      <nav aria-label="Progress through the guided flow" className="space-y-1">
        <Progress value={current} max={STEPS.length} label={`Step ${current} of ${STEPS.length}`} />
        <ol className="m-0 flex list-none justify-between gap-1 p-0 text-xs sr-only md:not-sr-only">
          {STEPS.map((label, i) => {
            const n = i + 1;
            const isCurrent = n === current;
            return (
              <li
                key={label}
                {...(isCurrent ? { "aria-current": "step" as const } : {})}
                className={`min-w-0 flex-1 text-center leading-tight ${
                  isCurrent ? "font-bold text-brand-800" : n < current ? "text-slate-800" : "text-slate-600"
                }`}
              >
                {label}
                {n < current ? <span className="sr-only"> (done)</span> : null}
              </li>
            );
          })}
        </ol>
      </nav>
      <h1 ref={headingRef} tabIndex={-1} className="text-title text-slate-900 outline-offset-4">
        Step {current} of {STEPS.length}: {name}
      </h1>
      <p data-testid="step-instruction" className="text-base text-slate-700 sm:text-lg">
        {INSTRUCTIONS[current] ?? ""}
      </p>
    </header>
  );
}

