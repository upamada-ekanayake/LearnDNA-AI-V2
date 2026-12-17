"use client";
import Link from "next/link";
import Markdown from "@/components/Markdown";
import { FOCUS } from "@/components/ui";
import type { Teaching } from "@/lib/api/types";
import { BUTTON } from "@/features/graph/mastery";
import { parseSteps } from "@/features/remediation/lesson";
import StepCards from "@/features/remediation/StepCards";
import { catalogName } from "@/lib/mapping";

interface Props {
  teaching: Teaching;
  onContinue: () => void;
  busy?: boolean;
  error?: string | null;
  /** The session's catalog topic, when the API reports it. */
  catalogId?: string | null;
}

/** Gradient descent when the session says so; otherwise when the worked example has the gradient descent shape. */
function isGradientDescent(teaching: Teaching, catalogId?: string | null): boolean {
  if (catalogId) return catalogName(catalogId) === "gradient descent";
  const ex = teaching.worked_example;
  return Boolean(ex && typeof ex.c === "number" && typeof ex.lr === "number");
}

export default function TeachingView({ teaching, onContinue, busy = false, error = null, catalogId }: Props) {
  const ex = teaching.worked_example;
  const steps = ex ? parseSteps(ex.steps_md) : [];
  const gd = isGradientDescent(teaching, catalogId);
  return (
    <section aria-labelledby="teaching-heading" className="space-y-4">
      <h2 id="teaching-heading" className="text-xl font-semibold">
        Learn the idea
      </h2>
      <p className="inline-block rounded border-2 border-slate-700 px-2 py-1 text-sm font-semibold">
        Assisted learning — does not count toward mastery
      </p>
      <section aria-labelledby="explain-heading" className="space-y-2">
        <h3 id="explain-heading" className="font-semibold">
          Short explanation
        </h3>
        <Markdown>{teaching.explanation_md}</Markdown>
      </section>
      {ex ? (
        <section aria-labelledby="example-heading" className="space-y-2">
          <h3 id="example-heading" className="font-semibold">
            Worked example
          </h3>
          {gd ? (
            <p className="text-sm text-slate-800">
              c = {ex.c}, starting x = {ex.x0}, learning rate = {ex.lr}
            </p>
          ) : null}
          {steps.length > 0 ? <StepCards steps={steps} label="Worked example steps" /> : <Markdown>{ex.steps_md}</Markdown>}
        </section>
      ) : null}
      {gd ? (
        <p className="m-0 rounded-xl border-2 border-slate-300 bg-slate-50 p-3">
          Want to see the update move first?{" "}
          <Link href="/lab" target="_blank" rel="noopener" className={`inline-flex min-h-11 items-center font-semibold text-blue-800 underline ${FOCUS}`}>
            Try the lab<span className="sr-only"> (opens in a new tab)</span>
          </Link>
        </p>
      ) : null}
      {teaching.source_refs.length > 0 ? (
        <section aria-labelledby="refs-heading">
          <h3 id="refs-heading" className="font-semibold">
            From your material
          </h3>
          <ul className="space-y-2">
            {teaching.source_refs.map((r, i) => (
              <li key={i} className="border-l-4 border-slate-600 pl-3">
                <p>{r.quote}</p>
                {r.page != null ? <p className="text-sm text-slate-800">Page {r.page}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div aria-live="polite">{error ? <p role="alert">{error}</p> : null}</div>
      <button type="button" onClick={onContinue} disabled={busy} className={`${BUTTON} bg-blue-800 text-white`}>
        Continue
      </button>
    </section>
  );
}
