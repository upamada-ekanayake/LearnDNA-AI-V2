import EstimateNote from "@/components/EstimateNote";
import type { Diagnosis } from "@/lib/api/types";
import { causeInfo } from "@/lib/labels";

const points = (p: number) => Math.round(p * 100);
const plural = (n: number) => `${n} ${n === 1 ? "point" : "points"}`;

function movement(delta: number): { text: string; arrow: string } {
  if (delta > 0) return { text: `up ${plural(delta)}`, arrow: "\u25B2" };
  if (delta < 0) return { text: `down ${plural(-delta)}`, arrow: "\u25BC" };
  return { text: "no change", arrow: "\u25CF" };
}

/**
 * Visual evidence timeline. Every number is read from `posterior_history`; nothing is invented.
 * Each step shows the estimate for each cause as a bar, and how far it moved from the step before.
 */
export default function EvidenceTimeline({ diagnosis }: { diagnosis: Diagnosis }) {
  const history = diagnosis.posterior_history;
  const causes = [...diagnosis.hypotheses]
    .sort((a, b) => b.posterior - a.posterior)
    .map((h) => ({ code: h.code, label: causeInfo(h.code, h.label).label }));

  let biggest: { label: string; delta: number; evidence: string } | null = null;
  history.forEach((step, i) => {
    const prev = history[i - 1];
    if (!prev) return;
    for (const c of causes) {
      const delta = points(step.posterior[c.code] ?? 0) - points(prev.posterior[c.code] ?? 0);
      if (delta !== 0 && (biggest === null || Math.abs(delta) > Math.abs(biggest.delta))) {
        biggest = { label: c.label, delta, evidence: step.evidence };
      }
    }
  });
  const big = biggest as { label: string; delta: number; evidence: string } | null;

  return (
    <section aria-labelledby="timeline-heading" className="space-y-3">
      <h3 id="timeline-heading" className="m-0 text-lg font-semibold">
        How each answer changed the picture
      </h3>
      {history.length === 0 ? (
        <p className="m-0 rounded-lg bg-slate-50 p-3 text-slate-800">
          No answers have updated the estimate yet. Answer the follow-up questions and this timeline fills in.
        </p>
      ) : (
        <>
          {big ? (
            <p className="m-0 text-slate-800">
              Biggest shift: {big.label}, {movement(big.delta).text} at {big.evidence}.
            </p>
          ) : null}
          <ol aria-label="How each answer moved the estimate" className="m-0 list-none space-y-3 p-0">
            {history.map((step, i) => {
              const prev = history[i - 1];
              return (
                <li key={step.step} className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
                  <p className="m-0 font-semibold text-slate-900">
                    Step {step.step}: {step.evidence}
                    {!prev ? <span className="ml-2 text-sm font-normal text-slate-700">Starting estimate</span> : null}
                  </p>
                  <div className="mt-2 space-y-2">
                    {causes.map((c) => {
                      const now = points(step.posterior[c.code] ?? 0);
                      const m = prev ? movement(now - points(prev.posterior[c.code] ?? 0)) : null;
                      return (
                        <div key={c.code} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
                          <span className="text-sm text-slate-900">{c.label}</span>
                          <span className="order-last col-span-2 h-3 overflow-hidden rounded-full bg-slate-200 sm:order-none sm:col-span-1" aria-hidden="true">
                            <span className="block h-3 rounded-full bg-brand-700 transition-[width] duration-300" style={{ width: `${now}%` }} />
                          </span>
                          <span className="text-right text-sm font-medium text-slate-900">
                            {now}%
                            {m ? (
                              <span className="ml-2 font-normal text-slate-700">
                                <span aria-hidden="true">{m.arrow} </span>
                                {m.text}
                              </span>
                            ) : null}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
      <EstimateNote />
      {diagnosis.author_estimated_note ? <p className="m-0 text-sm text-slate-800">{diagnosis.author_estimated_note}</p> : null}
    </section>
  );
}
