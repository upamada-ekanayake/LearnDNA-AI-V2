"use client";

import type { NextAction } from "@/lib/api/types";
import SolveForm from "./SolveForm";
import { UnavailableNotice, useNextItem } from "./useNextItem";

export default function SolveView({ sessionId, onNext }: { sessionId: string; onNext: (n: NextAction) => void }) {
  const { item, error, unavailable } = useNextItem(sessionId);
  return (
    <section aria-labelledby="solve-heading" className="space-y-4">
      <h2 id="solve-heading" className="text-xl font-semibold">
        {item?.label ?? "Problem"}
      </h2>
      <div aria-live="polite">
        {error ? <p role="alert">{error}</p> : null}
        {unavailable ? <UnavailableNotice /> : null}
        {!item && !error && !unavailable ? <p>Loading the problem.</p> : null}
      </div>
      {item ? <SolveForm sessionId={sessionId} item={item} onNext={onNext} /> : null}
    </section>
  );
}
