"use client";

import { useState } from "react";
import { advance, disputeDiagnosis } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { Diagnosis } from "@/lib/api/types";
import EstimateNote from "@/components/EstimateNote";
import Badge from "@/components/kit/Badge";
import { BUTTON } from "@/features/graph/mastery";
import { causeInfo } from "@/lib/labels";
import { pct } from "./HypothesisChart";

export const ESTIMATE_NOTE = "This is an estimate from a short interaction, not a formal assessment.";
export const DISPUTE_EXPLANATION =
  "Your disagreement is recorded. It does not change the percentages. We may ask up to 2 more questions, and only your answers to those can change the result.";

interface Props {
  sessionId: string;
  diagnosis: Diagnosis;
  onChanged: () => void;
}

export default function ConclusionView({ sessionId, diagnosis, onChanged }: Props) {
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const [first, second] = diagnosis.hypotheses;
  const top = diagnosis.hypotheses.find((h) => h.code === diagnosis.top_code) ?? first;

  async function dispute() {
    setBusy(true);
    setError(null);
    try {
      await disputeDiagnosis(sessionId, note.trim() || undefined);
      setStatus("Your disagreement was recorded.");
      setShowNote(false);
      onChanged();
    } catch (err) {
      setError(messageOf(err, "Could not record your disagreement. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function next() {
    setBusy(true);
    setError(null);
    try {
      await advance(sessionId, "to_remediation");
      onChanged();
    } catch (err) {
      setError(messageOf(err, "Could not continue. Try again."));
      setBusy(false);
    }
  }

  const inconclusive = diagnosis.status === "inconclusive" && first && second;
  const alternatives = diagnosis.hypotheses.filter((h) =>
    inconclusive ? h.code !== first?.code && h.code !== second?.code : h.code !== top?.code,
  );
  const evidenceOwners = inconclusive ? [first, second] : top ? [top] : [];
  const hasEvidence = evidenceOwners.some((h) => h && h.evidence.length > 0);
  const topInfo = top ? causeInfo(top.code, top.label) : null;
  return (
    <section aria-labelledby="conclusion-heading" className="space-y-5 rounded-2xl border border-brand-200 bg-white p-4 shadow-raised sm:p-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="conclusion-heading" className="m-0 text-lg font-semibold">
            What your answers suggest
          </h3>
          <Badge tone={inconclusive ? "uncertain" : "brand"}>{inconclusive ? "Not yet clear" : "Estimate"}</Badge>
        </div>
        {inconclusive && first && second ? (
          <p className="m-0 text-xl font-semibold text-slate-900">
            Inconclusive: {causeInfo(first.code, first.label).label} ({pct(first.posterior)}) or {causeInfo(second.code, second.label).label} ({pct(second.posterior)})
          </p>
        ) : top ? (
          <p className="m-0 text-xl font-semibold text-slate-900">
            Most supported cause: {causeInfo(top.code, top.label).label} ({pct(top.posterior)}, based on {diagnosis.probes_asked} probe {diagnosis.probes_asked === 1 ? "answer" : "answers"})
          </p>
        ) : null}
        {!inconclusive && topInfo?.plain ? <p className="m-0 text-slate-800">{topInfo.plain}</p> : null}
        {inconclusive ? (
          <p className="m-0 text-slate-800">The evidence is not enough to pick one cause. Both stay open.</p>
        ) : null}
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2">
          <h4 className="m-0 font-semibold">Why the system reached this</h4>
          {hasEvidence ? (
            <ul className="m-0 list-disc space-y-1 pl-5 text-slate-800">
              {evidenceOwners.flatMap((h) =>
                h ? h.evidence.map((e) => <li key={`${h.code}-${e}`}>{e}</li>) : [],
              )}
            </ul>
          ) : (
            <p className="m-0 text-slate-800">
              No single answer was recorded as evidence. The estimate comes from the pattern across your answers.
            </p>
          )}
        </div>
        {alternatives.length > 0 ? (
          <div className="space-y-2">
            <h4 className="m-0 font-semibold">Other explanations still in play</h4>
            <ul aria-label="Other possible causes" className="m-0 list-none space-y-1 p-0 text-slate-800">
              {alternatives.map((h) => (
                <li key={h.code}>
                  {causeInfo(h.code, h.label).label} <span className="font-medium">{pct(h.posterior)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <section aria-label="Targeted next action" className="rounded-xl border border-success-300 bg-success-50 p-3 sm:p-4">
        {inconclusive ? (
          <p className="m-0 text-slate-900">
            <span className="font-semibold">Next:</span> continue to a short lesson, or say this doesn&apos;t match your thinking to get up to 2 more questions.
          </p>
        ) : topInfo ? (
          <p className="m-0 text-slate-900">
            <span className="font-semibold">Next:</span> a short lesson targeted at this cause, then assisted practice, then an independent check with no hints.
          </p>
        ) : null}
      </section>

      <p className="m-0 text-sm text-slate-700">{ESTIMATE_NOTE}</p>
      <EstimateNote />
      {diagnosis.disputed ? <p className="m-0 font-semibold">Disputed by the student</p> : null}
      <div className="space-y-3">
        {showNote ? (
          <div>
            <label htmlFor="dispute-note" className="font-medium">
              What does not match? (optional)
            </label>
            <textarea
              id="dispute-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-describedby="dispute-help"
              className="mt-1 block w-full rounded-md border-2 border-slate-700 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            />
          </div>
        ) : null}
        <p id="dispute-help" className="m-0 text-sm text-slate-700">{DISPUTE_EXPLANATION}</p>
        <div className="flex flex-wrap gap-3">
          {showNote ? (
            <button type="button" disabled={busy} onClick={() => void dispute()} className={`${BUTTON} border-2 border-slate-700`}>
              Send my disagreement
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || diagnosis.disputed}
              onClick={() => setShowNote(true)}
              className={`${BUTTON} border-2 border-slate-700`}
            >
              This doesn&apos;t match my thinking
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => void next()} className={`${BUTTON} bg-blue-800 text-white`}>
            Continue
          </button>
        </div>
      </div>
      <div aria-live="polite">
        {status ? <p className="m-0">{status}</p> : null}
        {error ? <p role="alert" className="m-0 font-medium text-gap-800">{error}</p> : null}
      </div>
    </section>
  );
}