"use client";

import { useCallback, useEffect, useState } from "react";
import Banner from "@/components/Banner";
import SolveForm from "@/features/assess/SolveForm";
import { ApiError, advance, nextItem } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { AdvanceEvent, Item, ResponseResult } from "@/lib/api/types";
import { BTN_PRIMARY, CARD } from "@/components/ui";
import { BUTTON } from "@/features/graph/mastery";
import TeachBackCard from "@/features/teachback/TeachBackCard";
import { ASSISTED_BANNER } from "./RemediationView";

export default function PracticeView({ sessionId, onAdvanced }: { sessionId: string; onAdvanced: () => void }) {
  const [item, setItem] = useState<Item | null>(null);
  const [complete, setComplete] = useState(false);
  const [result, setResult] = useState<ResponseResult | null>(null);
  const [hintShown, setHintShown] = useState(false);
  const [index, setIndex] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const it = await nextItem(sessionId, signal);
        setItem(it);
        setResult(null);
        setHintShown(false);
        setError(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof ApiError && err.status === 409) {
          setItem(null);
          setComplete(true);
        } else {
          setError(messageOf(err, "Could not load the next practice problem. Try again."));
        }
      }
    },
    [sessionId],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  async function send(event: AdvanceEvent) {
    setBusy(true);
    setError(null);
    try {
      await advance(sessionId, event);
      onAdvanced();
    } catch (err) {
      setError(messageOf(err, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const skip = (
    <button
      type="button"
      disabled={busy}
      onClick={() => void send("practice_skipped")}
      className={`${BUTTON} border-2 border-slate-700`}
    >
      Skip practice
    </button>
  );

  return (
    <section aria-labelledby="practice-heading" className="space-y-4">
      <h2 id="practice-heading" className="text-xl font-semibold">
        Assisted practice
      </h2>
      <Banner variant="info">{ASSISTED_BANNER}</Banner>
      <div aria-live="polite" className="space-y-3">
        {!item && !complete && !error ? <p>Loading the practice problem.</p> : null}
        {error ? <p role="alert" className="font-medium text-red-900">{error}</p> : null}
      </div>

      {complete ? (
        <div className="space-y-3">
          <p role="status" className="font-medium">
            Practice complete
          </p>
          <TeachBackCard sessionId={sessionId} />
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("practice_done")}
            className={`${BUTTON} bg-blue-800 text-white`}
          >
            Continue to the independent check
          </button>
        </div>
      ) : null}

      {item && !result ? (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Practice problem {index}</h3>
          {item.hint ? (
            <div className={`${CARD} py-3 sm:py-3`}>
              {hintShown ? (
                <p className="m-0">
                  <span className="font-semibold">Hint:</span> {item.hint}
                </p>
              ) : (
                <button type="button" onClick={() => setHintShown(true)} className={`${BUTTON} border-2 border-slate-700`}>
                  Show hint
                </button>
              )}
            </div>
          ) : null}
          <SolveForm
            key={item.id}
            sessionId={sessionId}
            item={item}
            compact
            hintsUsed={hintShown ? 1 : 0}
            onResult={setResult}
          />
        </div>
      ) : null}

      {item && result ? (
        <div className={`${CARD} space-y-3`}>
          <p role="status" className="m-0 font-medium">
            {result.graded.correct ? "✓ Correct." : "✗ Not quite."}
            {result.graded.expected_shown && result.graded.expected != null
              ? ` The expected value is ${String(result.graded.expected)}.`
              : ""}
          </p>
          <button
            type="button"
            onClick={() => {
              setIndex((n) => n + 1);
              void load();
            }}
            className={BTN_PRIMARY}
          >
            Next
          </button>
        </div>
      ) : null}

      {!complete ? <div>{skip}</div> : null}
    </section>
  );
}
