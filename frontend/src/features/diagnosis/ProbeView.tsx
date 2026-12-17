"use client";

import type { NextAction } from "@/lib/api/types";
import SolveForm from "@/features/assess/SolveForm";
import { UnavailableNotice, useNextItem } from "@/features/assess/useNextItem";

export default function ProbeView({ sessionId, onNext }: { sessionId: string; onNext: (n: NextAction) => void }) {
  const { item, error, unavailable } = useNextItem(sessionId);
  return (
    <section aria-labelledby="probe-heading" className="space-y-4">
      <h2 id="probe-heading" className="text-xl font-semibold">
        Probe — independent, no hints
      </h2>
      <p className="m-0 inline-block rounded-full border-2 border-blue-800 bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-950">
        Independent: answer on your own, with no hints
      </p>
      <div aria-live="polite">
        {error ? <p role="alert">{error}</p> : null}
        {unavailable ? <UnavailableNotice /> : null}
        {!item && !error && !unavailable ? <p>Loading the probe.</p> : null}
      </div>
      {item ? <SolveForm sessionId={sessionId} item={item} compact onNext={onNext} /> : null}
    </section>
  );
}
