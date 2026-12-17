"use client";

import { useEffect, useState } from "react";
import { advance, putBaseline } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { BaselineResult, Graph } from "@/lib/api/types";
import { BUTTON } from "@/features/graph/mastery";
import TeachingGate from "@/features/teach/TeachingGate";
import { AMBIGUOUS_BASELINE_TEXT, groupForSelect, mappingStatus, UNSUPPORTED_BASELINE_TEXT } from "@/lib/mapping";

export const RATING_LABELS = ["Never seen it", "Heard of it", "Know the basics", "Fairly confident", "Could teach it"];

interface Props {
  sessionId: string;
  graph: Graph;
  onAdvanced: () => void;
  /** Reports which guided step the learner is on: 2 while choosing, 3 once they start rating, 4 when the lesson gate shows. */
  onStepChange?: (step: 2 | 3 | 4) => void;
}

export default function BaselineForm({ sessionId, graph, onAdvanced, onStepChange }: Props) {
  const groups = groupForSelect(graph.nodes);
  const initial = groups[0]?.nodes[0]?.id ?? "";
  const [targetId, setTargetId] = useState(initial);
  const [rating, setRating] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BaselineResult | null>(null);

  const target = graph.nodes.find((n) => n.id === targetId);
  const step: 2 | 3 | 4 = result ? (result.supported ? 4 : 3) : rating !== null ? 3 : 2;
  useEffect(() => {
    onStepChange?.(step);
  }, [step, onStepChange]);

  if (!target) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (rating === null) {
      setError(`Choose how familiar you are with ${target?.name ?? "this concept"}.`);
      return;
    }
    setError(null);
    setSubmitError(null);
    setBusy(true);
    try {
      setResult(
        await putBaseline(sessionId, {
          ratings: [{ concept_id: targetId, rating }],
          target_concept_id: targetId,
        }),
      );
    } catch (err) {
      setSubmitError(messageOf(err, "Could not save your answer. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    setSubmitError(null);
    try {
      await advance(sessionId, "finish");
      onAdvanced();
    } catch (err) {
      setSubmitError(messageOf(err, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <section aria-labelledby="baseline-heading" className="space-y-3">
        <h2 id="baseline-heading" className="text-xl font-semibold">
          About you
        </h2>
        {!result.supported ? (
          <div aria-live="polite" className="space-y-3">
            <p>{result.message ?? "Diagnosis is not available for this concept yet."}</p>
            {submitError ? <p role="alert">{submitError}</p> : null}
            <button type="button" disabled={busy} onClick={() => void finish()} className={`${BUTTON} bg-blue-800 text-white`}>
              Finish
            </button>
          </div>
        ) : (
          <TeachingGate sessionId={sessionId} beginner={result.beginner} onAdvanced={onAdvanced} />
        )}
      </section>
    );
  }

  const errId = "rating-error";
  return (
    <section aria-labelledby="baseline-heading" className="space-y-4">
      <h2 id="baseline-heading" className="text-xl font-semibold">
        About you
      </h2>
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="target-concept" className="block font-medium">
            Concept to work on
          </label>
          <select
            id="target-concept"
            aria-describedby={mappingStatus(target) === "supported" ? undefined : "target-concept-note"}
            value={targetId}
            onChange={(e) => {
              setTargetId(e.target.value);
              setRating(null);
              setError(null);
            }}
            className="min-h-11 w-full rounded-md border-2 border-slate-700 bg-white px-2"
          >
            {groups.map((g) => (
              <optgroup key={g.status} label={g.label}>
                {g.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                    {g.status === "supported" ? " (diagnosis available)" : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {mappingStatus(target) === "unsupported" ? (
            <p id="target-concept-note" className="m-0 text-slate-800">{UNSUPPORTED_BASELINE_TEXT}</p>
          ) : mappingStatus(target) === "ambiguous" ? (
            <p id="target-concept-note" className="m-0 text-slate-800">{AMBIGUOUS_BASELINE_TEXT}</p>
          ) : null}
        </div>
        <fieldset aria-describedby={error ? errId : undefined} className="space-y-2">
          <legend className="font-medium">How familiar are you with {target.name}?</legend>
          {RATING_LABELS.map((label, i) => {
            const v = i + 1;
            const id = `rating-${v}`;
            return (
              <div key={v} className="flex min-h-11 items-center gap-2">
                <input
                  id={id}
                  type="radio"
                  name="rating"
                  value={v}
                  checked={rating === v}
                  onChange={() => {
                    setRating(v);
                    setError(null);
                  }}
                  className="h-5 w-5"
                />
                <label htmlFor={id} className="flex min-h-11 flex-1 items-center py-2">
                  {v} – {label}
                </label>
              </div>
            );
          })}
          {error ? (
            <p id={errId} className="font-semibold text-red-900">
              {error}
            </p>
          ) : null}
        </fieldset>
        <div aria-live="polite">{submitError ? <p role="alert">{submitError}</p> : null}</div>
        <button type="submit" disabled={busy} className={`${BUTTON} bg-blue-800 text-white`}>
          Continue
        </button>
      </form>
    </section>
  );
}
