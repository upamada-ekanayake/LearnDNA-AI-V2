"use client";

import { useState } from "react";
import EstimateNote from "@/components/EstimateNote";
import type { Diagnosis } from "@/lib/api/types";
import { causeInfo } from "@/lib/labels";

export const pct = (p: number) => `${Math.round(p * 100)}%`;

export default function HypothesisChart({ diagnosis }: { diagnosis: Diagnosis }) {
  const history = diagnosis.posterior_history;
  const [stepIdx, setStepIdx] = useState<number | null>(null);
  const idx = stepIdx === null ? history.length - 1 : stepIdx;
  const current = history[idx];
  const rows = diagnosis.hypotheses.map((h) => ({
    code: h.code,
    label: causeInfo(h.code, h.label).label,
    value: current ? (current.posterior[h.code] ?? 0) : h.posterior,
  }));
  const summary = rows.map((r) => `${r.label} ${pct(r.value)}`).join(", ");

  return (
    <section aria-labelledby="chart-heading" className="space-y-3 rounded-lg border-2 border-slate-600 p-4">
      <h3 id="chart-heading" className="text-lg font-semibold">
        How likely each cause looks
      </h3>
      <div role="img" aria-label={`Estimated likelihood of each cause: ${summary}`} className="space-y-2">
        {rows.map((r) => (
          <div key={r.code} aria-hidden="true" className="space-y-1">
            <div className="text-sm">{r.label}</div>
            <div className="h-4 w-full rounded bg-slate-200">
              <div className="h-4 rounded bg-blue-800" style={{ width: pct(r.value) }} />
            </div>
          </div>
        ))}
      </div>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Estimated likelihood of each cause</caption>
        <thead>
          <tr>
            <th scope="col" className="py-1 pr-2">Cause</th>
            <th scope="col" className="py-1">Estimate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.code}>
              <th scope="row" className="py-1 pr-2 font-normal">{r.label}</th>
              <td className="py-1">{pct(r.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {history.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={idx <= 0}
            onClick={() => setStepIdx(idx - 1)}
            className="min-h-11 min-w-11 rounded-md border-2 border-slate-700 px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-60"
          >
            Earlier step
          </button>
          <p aria-live="polite">
            Step {idx + 1} of {history.length}
            {current ? `: ${current.evidence}` : ""}
          </p>
          <button
            type="button"
            disabled={idx >= history.length - 1}
            onClick={() => setStepIdx(idx + 1)}
            className="min-h-11 min-w-11 rounded-md border-2 border-slate-700 px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-60"
          >
            Later step
          </button>
        </div>
      ) : null}
      <EstimateNote />
      {diagnosis.author_estimated_note ? <p className="text-sm text-slate-800">{diagnosis.author_estimated_note}</p> : null}
    </section>
  );
}
