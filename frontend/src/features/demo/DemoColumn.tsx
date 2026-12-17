"use client";

import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { ApiError, getSession, scriptStep } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import { stateLabel } from "@/lib/labels";
import SessionDriver from "@/features/session/SessionDriver";
import { BUTTON, describeStep, type ColumnHandle, type RunOutcome } from "./shared";

interface Props {
  title: string;
  sessionId: string;
  initialState: string;
  onState: (state: string) => void;
  /** Lets the page run this student to the end ("Run both students") without duplicating the step loop. */
  handle?: Ref<ColumnHandle>;
}

const MAX_STEPS = 80;

export default function DemoColumn({ title, sessionId, initialState, onState, handle }: Props) {
  const [state, setState] = useState(initialState);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const stopRef = useRef(false);
  const count = useRef(0);
  const headingId = `col-${sessionId}`;

  function update(next: string) {
    setState(next);
    onState(next);
  }

  const liveRef = useRef(false);
  /** Runs one scripted step. Reports whether to go on, and the error text when a step failed. */
  async function runOne(): Promise<{ more: boolean; failure?: string }> {
    try {
      const step = await scriptStep(sessionId, true);
      const d = describeStep(step);
      count.current += 1;
      setLog((l) => [...l, `Step ${count.current}. ${d.text}`]);
      if (d.state) update(d.state);
      return { more: d.state !== "COMPLETE" };
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.code === "invalid_state")) {
        update("COMPLETE");
        setLog((l) => [...l, "The session is complete."]);
        return { more: false };
      }
      const message = messageOf(err, "The scripted step failed. Try again.");
      setError(message);
      return { more: false, failure: message };
    }
  }

  async function runNext() {
    setBusy(true);
    setError(null);
    await runOne();
    setBusy(false);
  }

  async function runToEnd(): Promise<RunOutcome> {
    if (liveRef.current) return { status: "manual" };
    stopRef.current = false;
    setBusy(true);
    setError(null);
    let outcome: RunOutcome = { status: "complete" };
    for (let i = 0; i < MAX_STEPS && !stopRef.current; i += 1) {
      const r = await runOne();
      if (r.failure) {
        outcome = { status: "error", message: r.failure };
        break;
      }
      if (!r.more) break;
    }
    if (stopRef.current) {
      setLog((l) => [...l, "Stopped."]);
      outcome = { status: "stopped" };
    }
    setBusy(false);
    return outcome;
  }
  useImperativeHandle(handle, () => ({
    runToEnd,
    stop: () => {
      stopRef.current = true;
    },
  }));

  async function toggleLive(on: boolean) {
    setLive(on);
    liveRef.current = on;
    if (!on) {
      try {
        update((await getSession(sessionId)).state);
      } catch (err) {
        setError(messageOf(err, "Could not refresh this student."));
      }
    }
  }

  const complete = state === "COMPLETE";
  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-4 rounded-lg border-2 border-slate-600 p-4">
      <h2 id={headingId} className="text-xl font-bold">
        {title}
      </h2>
      <p>
        Where this student is: <strong>{stateLabel(state)}</strong>
      </p>
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          role="switch"
          checked={live}
          onChange={(e) => void toggleLive(e.target.checked)}
          disabled={busy}
          className="h-6 w-6"
        />
        <span>Answer yourself ({title})</span>
      </label>
      {live ? (
        <SessionDriver sessionId={sessionId} embedded />
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={`${BUTTON} bg-blue-800 text-white`}
              onClick={() => void runNext()}
              disabled={busy || complete}
            >
              Run next step<span className="sr-only"> for {title}</span>
            </button>
            {busy ? (
              <button
                type="button"
                className={`${BUTTON} border-2 border-slate-700`}
                onClick={() => {
                  stopRef.current = true;
                }}
              >
                Stop<span className="sr-only"> {title}</span>
              </button>
            ) : (
              <button
                type="button"
                className={`${BUTTON} border-2 border-blue-800 text-blue-900`}
                onClick={() => void runToEnd()}
                disabled={complete}
              >
                Run to the end<span className="sr-only"> for {title}</span>
              </button>
            )}
          </div>
          {error ? (
            <p role="alert" className="font-medium text-red-900">
              Error: {error}
            </p>
          ) : null}
          <details className="rounded-md border-2 border-slate-400 p-2">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">Show details ({log.length} steps run)</summary>
            <div aria-live="polite">
              <h3 className="font-semibold">Step log</h3>
              {log.length === 0 ? (
                <p>No steps run yet.</p>
              ) : (
                <ol className="list-decimal space-y-2 pl-5 break-words">
                  {log.map((entry, i) => (
                    <li key={i}>{entry}</li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
