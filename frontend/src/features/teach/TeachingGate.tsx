"use client";

import { useEffect, useState } from "react";
import { advance, getTeaching } from "@/lib/api/client";
import { ApiError } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { AdvanceEvent, Teaching } from "@/lib/api/types";
import { BUTTON } from "@/features/graph/mastery";
import TeachingView from "./TeachingView";

interface Props {
  sessionId: string;
  /** false skips the teaching fetch (non-beginner). undefined means unknown: try and fall back. */
  beginner?: boolean;
  onAdvanced: () => void;
  /** The session's catalog topic, when known. */
  catalogId?: string | null;
}

/** Shows teaching for beginners, or the start-assessment button otherwise. */
export default function TeachingGate({ sessionId, beginner, onAdvanced, catalogId }: Props) {
  const [teaching, setTeaching] = useState<Teaching | null>(null);
  const [skip, setSkip] = useState(beginner === false);
  const [loading, setLoading] = useState(beginner !== false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (beginner === false) return;
    const ctrl = new AbortController();
    getTeaching(sessionId, ctrl.signal)
      .then(setTeaching)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof ApiError && err.status === 409) setSkip(true);
        else setError(messageOf(err, "Could not load the lesson. Try again."));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [sessionId, beginner]);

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

  return (
    <div aria-live="polite" className="space-y-3">
      {loading ? <p>Loading the lesson.</p> : null}
      {teaching ? (
        <TeachingView teaching={teaching} catalogId={catalogId ?? null} busy={busy} error={error} onContinue={() => void send("teaching_done")} />
      ) : null}
      {skip ? (
        <section aria-labelledby="assess-heading" className="space-y-3">
          <h2 id="assess-heading" className="text-xl font-semibold">
            Ready to start
          </h2>
          <p>You can go straight to the problems.</p>
          {error ? <p role="alert">{error}</p> : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("start_assessing")}
            className={`${BUTTON} bg-blue-800 text-white`}
          >
            Start assessment
          </button>
        </section>
      ) : null}
      {!teaching && !skip && !loading && error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
