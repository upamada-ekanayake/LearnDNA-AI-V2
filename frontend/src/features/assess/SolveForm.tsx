"use client";

import { useId, useState } from "react";
import Markdown from "@/components/Markdown";
import MathText from "@/components/MathText";
import { previewResponse, submitResponse } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { Conflict, Item, StepField, NextAction, ResponseBody, ResponseResult, StepFieldsPayload } from "@/lib/api/types";
import Spinner from "@/components/Spinner";
import { BADGE, BTN_PRIMARY, CARD } from "@/components/ui";
import { BUTTON } from "@/features/graph/mastery";
import { keyFacts } from "./keyFacts";

export const CONFIDENCE_LABELS = ["Guessing", "Unsure", "Somewhat sure", "Fairly sure", "Very sure"];
export const MIN_REASONING = 10;

const INPUT =
  "mt-1 block min-h-11 w-full rounded-md border-2 border-slate-700 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";
const CHECK = "h-5 w-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";

interface Props {
  sessionId: string;
  item: Item;
  compact?: boolean;
  hintsUsed?: number;
  onResult?: (result: ResponseResult) => void;
  onNext?: (next: NextAction) => void;
}

type Errors = Partial<Record<string, string>>;

function isChoice(f: StepField): boolean {
  return f.kind === "choice" || f.key === "operation";
}

function choiceOptions(f: StepField): string[] {
  return f.options && f.options.length > 0 ? f.options : ["subtract", "add"];
}

function parseNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export default function SolveForm({ sessionId, item, compact = false, hintsUsed = 0, onResult, onNext }: Props) {
  const uid = useId();
  // The `result` step field means the same as the main answer, so it is sent from the answer instead of asked twice.
  const stepFields = compact ? [] : (item.input_spec.step_fields ?? []).filter((f) => f.key !== "result");
  const hasResultField = !compact && (item.input_spec.step_fields ?? []).some((f) => f.key === "result");
  const [answer, setAnswer] = useState("");
  const [dontKnow, setDontKnow] = useState(false);
  const [stepVals, setStepVals] = useState<Record<string, string>>({});
  const [stepDk, setStepDk] = useState<Record<string, boolean>>({});
  const [reasoning, setReasoning] = useState("");
  const [confidence, setConfidence] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const id = (name: string) => `${uid}-${name}`;

  const errors: Errors = submitted ? validate() : {};
  function validate(): Errors {
    const e: Errors = {};
    if (!dontKnow && parseNumber(answer) === null) e.answer = "Enter your answer as a number, or tick I don't know.";
    if (!dontKnow && reasoning.trim().length < MIN_REASONING) {
      e.reasoning = `Explain your thinking in at least ${MIN_REASONING} characters.`;
    }
    if (confidence === null) e.confidence = "Choose how sure you are.";
    for (const f of stepFields) {
      if (!f.required || dontKnow || stepDk[f.key]) continue;
      if ((stepVals[f.key] ?? "") === "" || (!isChoice(f) && parseNumber(stepVals[f.key] ?? "") === null)) {
        e[f.key] = `${f.label}: fill this in or tick I don't know.`;
      }
    }
    return e;
  }

  function buildBody(): ResponseBody {
    const steps: Record<string, number | string> = {};
    if (!dontKnow) {
      for (const f of stepFields) {
        if (stepDk[f.key]) steps[f.key] = "dont_know";
        else if (isChoice(f)) {
          if (stepVals[f.key]) steps[f.key] = stepVals[f.key] as string;
        } else {
          const n = parseNumber(stepVals[f.key] ?? "");
          if (n !== null) steps[f.key] = n;
        }
      }
    }
    if (!dontKnow && hasResultField) {
      const main = parseNumber(answer);
      if (main !== null) steps.result = main;
    }
    const body: ResponseBody = {
      item_id: item.id,
      answer: dontKnow ? null : parseNumber(answer),
      dont_know: dontKnow,
      reasoning: reasoning.trim(),
      confidence: confidence ?? 1,
      hints_used: hintsUsed,
    };
    if (Object.keys(steps).length > 0) body.step_fields = steps as StepFieldsPayload;
    return body;
  }

  async function send(body: ResponseBody) {
    setBusy(true);
    setApiError(null);
    try {
      const result = await submitResponse(sessionId, body);
      setConflicts(null);
      setStatus("Answer recorded.");
      onResult?.(result);
      onNext?.(result.next);
    } catch (err) {
      setApiError(messageOf(err, "Could not save your answer. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setSubmitted(true);
    setStatus(null);
    if (Object.keys(validate()).length > 0) return;
    const body = buildBody();
    if (body.dont_know) {
      await send(body);
      return;
    }
    setBusy(true);
    setApiError(null);
    try {
      const preview = await previewResponse(sessionId, body);
      if (preview.conflicts.length > 0) {
        setConflicts(preview.conflicts);
        setStatus("Your answer fields and your explanation disagree. Review them below.");
        setBusy(false);
        return;
      }
    } catch (err) {
      setApiError(messageOf(err, "Could not check your answer. Try again."));
      setBusy(false);
      return;
    }
    setBusy(false);
    await send(body);
  }

  const describe = (name: string) => (errors[name] ? id(`${name}-err`) : undefined);
  const err = (name: string) =>
    errors[name] ? (
      <p id={id(`${name}-err`)} className="mt-1 text-sm font-medium text-gap-800">
        {errors[name]}
      </p>
    ) : null;
  const facts = keyFacts(item.prompt_md);
  const reasoningLen = reasoning.trim().length;

  /** Marking the whole problem "I don't know" clears what was typed, so a submission can never carry both. */
  function toggleDontKnow(on: boolean) {
    setDontKnow(on);
    if (on) {
      setAnswer("");
      setStepVals({});
      setStepDk({});
    }
  }
  function toggleStepDontKnow(key: string, on: boolean) {
    setStepDk((s) => ({ ...s, [key]: on }));
    if (on) setStepVals((s) => ({ ...s, [key]: "" }));
  }
  let n = 0;
  const num = () => {
    n += 1;
    return (
      <span className={BADGE} aria-hidden="true">
        {n}
      </span>
    );
  };
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start"
      aria-label={item.label}
    >
      <section
        aria-labelledby={id("problem")}
        className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 shadow-card sm:p-5 lg:sticky lg:top-4"
      >
        <h3 id={id("problem")} className="m-0 text-base font-semibold text-brand-900">
          The problem
        </h3>
        <div className="text-lg leading-relaxed text-slate-900">
          <Markdown>{item.prompt_md}</Markdown>
        </div>
        {facts.length > 0 ? (
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-white p-3 text-base" aria-label="Key facts">
            {facts.map((f) => (
              <div key={f.label} className="contents">
                <dt className="font-semibold text-slate-700">{f.label}</dt>
                <dd className="m-0 font-mono text-slate-900">
                  <MathText>{f.value}</MathText>
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        <p className="m-0 text-sm text-slate-700">
          Work it out, fill in each part you can, then say how you got there. Your reasoning matters as much as the number.
        </p>
      </section>
      <div className="space-y-3">
        <ol aria-label="Your steps to complete" className="m-0 list-none space-y-3 p-0">
          <li className={`${CARD} space-y-3`}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {num()}
              <label htmlFor={id("answer")} className="font-semibold">
                Your answer
              </label>
              <label className="ml-auto inline-flex min-h-11 items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={dontKnow}
                  onChange={(e) => toggleDontKnow(e.target.checked)}
                  className={CHECK}
                />
                I don&apos;t know (whole problem)
              </label>
            </div>
            <input
              id={id("answer")}
              type="number"
              step="any"
              inputMode="decimal"
              value={answer}
              disabled={dontKnow}
              onChange={(e) => setAnswer(e.target.value)}
              aria-invalid={errors.answer ? true : undefined}
              aria-describedby={describe("answer")}
              className={INPUT}
            />
            {err("answer")}
            {dontKnow ? (
              <p className="m-0 rounded-md bg-slate-100 p-2 text-sm text-slate-800">
                Marked as I don&apos;t know. The answer and step fields are cleared and switched off. Untick to answer after all.
              </p>
            ) : null}
            {stepFields.length > 0 ? (
              <fieldset className="m-0 border-0 border-t border-slate-200 p-0 pt-3">
                <legend className="mb-2 text-sm font-semibold text-slate-800">
                  Your steps (optional unless marked)
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {stepFields.map((f) => (
                    <div key={f.key} className="min-w-0 rounded-lg bg-slate-50 p-3">
                      {isChoice(f) ? (
                        <fieldset className="m-0 border-0 p-0" disabled={dontKnow || stepDk[f.key]} aria-describedby={describe(f.key)}>
                          <legend className="font-medium">{f.label}</legend>
                          {choiceOptions(f).map((op) => (
                            <label key={op} className="mr-4 inline-flex min-h-11 items-center gap-2">
                              <input
                                type="radio"
                                name={id(f.key)}
                                value={op}
                                checked={stepVals[f.key] === op}
                                onChange={() => setStepVals((s) => ({ ...s, [f.key]: op }))}
                                className={CHECK}
                              />
                              {op.charAt(0).toUpperCase() + op.slice(1)}
                            </label>
                          ))}
                        </fieldset>
                      ) : (
                        <>
                          <label htmlFor={id(f.key)} className="font-medium">
                            {f.label}
                          </label>
                          <input
                            id={id(f.key)}
                            type="number"
                            step="any"
                            inputMode="decimal"
                            value={stepVals[f.key] ?? ""}
                            disabled={dontKnow || stepDk[f.key]}
                            onChange={(e) => setStepVals((s) => ({ ...s, [f.key]: e.target.value }))}
                            aria-invalid={errors[f.key] ? true : undefined}
                            aria-describedby={describe(f.key)}
                            className={INPUT}
                          />
                        </>
                      )}
                      <label className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={Boolean(stepDk[f.key])}
                          disabled={dontKnow}
                          onChange={(e) => toggleStepDontKnow(f.key, e.target.checked)}
                          className={CHECK}
                        />
                        I don&apos;t know <span className="sr-only">({f.label})</span>
                      </label>
                      {err(f.key)}
                    </div>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </li>
          <li className={`${CARD} space-y-2`}>
            <div className="flex items-center gap-3">
              {num()}
              <label htmlFor={id("reasoning")} className="font-semibold">
                Explain your thinking {dontKnow ? "(optional)" : `(at least ${MIN_REASONING} characters)`}
              </label>
            </div>
            <textarea
              id={id("reasoning")}
              rows={3}
              value={reasoning}
              onChange={(e) => setReasoning(e.target.value)}
              aria-invalid={errors.reasoning ? true : undefined}
              aria-describedby={errors.reasoning ? id("reasoning-err") : id("reasoning-count")}
              className={INPUT}
            />
            <p id={id("reasoning-count")} className="m-0 text-sm text-slate-700">
              {reasoningLen} of {MIN_REASONING} characters
            </p>
            {err("reasoning")}
          </li>
          <li className={CARD}>
            <fieldset aria-describedby={`${id("conf-hint")} ${describe("confidence") ?? ""}`.trim()} className="m-0 border-0 p-0">
              <legend className="mb-1 flex items-center gap-3 font-semibold">
                {num()}
                How sure are you?
              </legend>
              <p id={id("conf-hint")} className="m-0 mb-2 text-sm text-slate-700">
                1 is a guess, 5 is very sure
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {CONFIDENCE_LABELS.map((label, i) => (
                  <label key={label} className="relative block">
                    <input
                      type="radio"
                      name={id("confidence")}
                      value={i + 1}
                      checked={confidence === i + 1}
                      onChange={() => setConfidence(i + 1)}
                      className="peer sr-only"
                    />
                    <span className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border-2 border-slate-300 px-2 py-1 text-center text-sm font-medium transition-colors hover:bg-brand-50 peer-checked:border-brand-800 peer-checked:bg-brand-700 peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-700">
                      {i + 1} {label}
                    </span>
                  </label>
                ))}
              </div>
              {err("confidence")}
            </fieldset>
          </li>
        </ol>
        {conflicts ? (
          <section aria-labelledby={id("conflict-h")} className="space-y-3 rounded-xl border-2 border-uncertain-700 bg-uncertain-50 p-4">
            <h3 id={id("conflict-h")} className="m-0 font-semibold text-uncertain-800">
              Your fields and your explanation differ
            </h3>
            <ul className="m-0 list-none space-y-2 p-0">
              {conflicts.map((c) => (
                <li key={c.name} className="grid gap-2 sm:grid-cols-2">
                  <p className="m-0 rounded border border-slate-600 bg-white p-2">
                    Your field says <strong>{String(c.field_value)}</strong> ({c.name})
                  </p>
                  <p className="m-0 rounded border border-slate-600 bg-white p-2">
                    Your explanation says <strong>{String(c.reasoning_value)}</strong>
                  </p>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => setConflicts(null)} className={`${BUTTON} border-2 border-slate-700`}>
                Edit my answer
              </button>
              <button type="button" disabled={busy} onClick={() => void send(buildBody())} className={BTN_PRIMARY}>
                Submit anyway
              </button>
            </div>
          </section>
        ) : null}
        {busy ? (
          <p role="status" className="m-0 flex items-center gap-3 rounded-xl bg-brand-50 p-3 text-brand-950">
            <Spinner />
            <span>Checking your reasoning. This can take a few seconds.</span>
          </p>
        ) : null}
        <div aria-live="polite">
          {status ? <p className="m-0">{status}</p> : null}
          {apiError ? <p role="alert" className="m-0 font-medium text-gap-800">{apiError}</p> : null}
        </div>
        <button type="submit" disabled={busy} className={BTN_PRIMARY}>
          {busy ? "Checking…" : "Submit answer"}
        </button>
      </div>
    </form>
  );
}