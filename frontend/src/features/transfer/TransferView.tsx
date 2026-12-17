"use client";

import { useEffect, useState } from "react";
import SolveForm from "@/features/assess/SolveForm";
import { nextItem } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { Item, ResponseResult, SubskillKey, SubskillResult, TransferVerdict } from "@/lib/api/types";
import { BUTTON } from "@/features/graph/mastery";

export const VERDICT_TEXT: Record<TransferVerdict, string> = {
  shown: "The skills were answered correctly on a new problem.",
  not_yet_shown: "Not yet shown.",
  incomplete: "Incomplete, some steps could not be checked.",
};

const SUBSKILL_LABEL: Record<SubskillKey, string> = {
  derivative: "Derivative",
  update_direction: "Update direction",
  arithmetic: "Arithmetic",
};

const RESULT_LABEL: Record<SubskillResult, { icon: string; text: string }> = {
  correct: { icon: "✓", text: "Correct" },
  incorrect: { icon: "✗", text: "Not correct" },
  not_scored: { icon: "–", text: "Not scored" },
};

const KEYS: SubskillKey[] = ["derivative", "update_direction", "arithmetic"];

export function TransferResult({ result }: { result: ResponseResult }) {
  const verdict: TransferVerdict = result.graded.verdict ?? "incomplete";
  const sub = result.graded.subskills ?? {};
  return (
    <div className="space-y-3" role="status">
      <h3 className="text-lg font-semibold">Result of the independent check</h3>
      <p className="font-medium">{VERDICT_TEXT[verdict]}</p>
      <ul className="space-y-1">
        {KEYS.map((k) => {
          const r = RESULT_LABEL[sub[k] ?? "not_scored"];
          return (
            <li key={k}>
              <span aria-hidden="true">{r.icon} </span>
              {SUBSKILL_LABEL[k]}: {r.text}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function TransferView({ sessionId, onAdvanced }: { sessionId: string; onAdvanced: () => void }) {
  const [item, setItem] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResponseResult | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    nextItem(sessionId, ctrl.signal)
      .then(setItem)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(messageOf(err, "Could not load the check. Try again."));
      });
    return () => ctrl.abort();
  }, [sessionId]);

  return (
    <section aria-labelledby="transfer-heading" className="space-y-4">
      <h2 id="transfer-heading" className="text-xl font-semibold">
        Independent check — no hints
      </h2>
      <p className="m-0 inline-block rounded-full border-2 border-blue-800 bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-950">
        Independent: a new problem, with no hints
      </p>
      <p className="m-0 text-sm text-slate-700">
        No hints and no answers are shown here. Unlike assisted practice, this check is what can show a skill.
      </p>
      <div aria-live="polite">
        {!item && !error ? <p>Loading the problem.</p> : null}
        {error ? <p role="alert" className="font-medium text-red-900">{error}</p> : null}
      </div>
      {item && !result ? <SolveForm sessionId={sessionId} item={item} onResult={setResult} /> : null}
      {result ? (
        <>
          <TransferResult result={result} />
          <button type="button" onClick={onAdvanced} className={`${BUTTON} bg-blue-800 text-white`}>
            See your progress
          </button>
        </>
      ) : null}
    </section>
  );
}
