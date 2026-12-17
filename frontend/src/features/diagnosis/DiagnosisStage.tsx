"use client";
import ConclusionView from "./ConclusionView";
import EvidenceTimeline from "./EvidenceTimeline";
import HypothesisChart from "./HypothesisChart";
import ProbeView from "./ProbeView";
import { useDiagnosis } from "./useDiagnosis";
import type { NextAction } from "@/lib/api/types";

interface Props {
  sessionId: string;
  mode: "probing" | "concluded";
  version: number;
  onChanged: () => void;
  onNext: (n: NextAction) => void;
}

export default function DiagnosisStage({ sessionId, mode, version, onChanged, onNext }: Props) {
  const { diagnosis, error } = useDiagnosis(sessionId, version);
  return (
    <div className="space-y-4">
      <div aria-live="polite">{error ? <p role="alert">{error}</p> : null}</div>
      {mode === "concluded" ? (
        <>
          {diagnosis ? (
            <>
              <ConclusionView sessionId={sessionId} diagnosis={diagnosis} onChanged={onChanged} />
              <EvidenceTimeline diagnosis={diagnosis} />
              <details className="rounded-2xl border border-slate-300 bg-white p-4 shadow-card">
                <summary className="min-h-11 cursor-pointer py-2 font-semibold focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-700">
                  Detailed distributions and calculations
                </summary>
                <div className="mt-3">
                  <HypothesisChart diagnosis={diagnosis} />
                </div>
              </details>
            </>
          ) : error ? null : (
            <p>Loading the result.</p>
          )}
        </>
      ) : (
        <>
          {diagnosis ? <HypothesisChart diagnosis={diagnosis} /> : error ? null : <p>Loading the result.</p>}
          <ProbeView key={`probe-${version}`} sessionId={sessionId} onNext={onNext} />
        </>
      )}
    </div>
  );
}