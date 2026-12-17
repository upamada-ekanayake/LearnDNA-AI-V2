"use client";

import { useId, useState, type ReactNode } from "react";
import MathText from "@/components/MathText";
import Spinner from "@/components/Spinner";
import { BTN_PRIMARY, CARD, FOCUS } from "@/components/ui";
import { submitTeachBack } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { TeachBackResult } from "@/lib/api/types";

export const TEACHBACK_NOTE = "Teach-back is a practice activity. It does not count toward your mastery score.";
export const TEACHBACK_MIN = 20;
export const TEACHBACK_MAX = 2000;

function Section({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-2 rounded-lg border-2 border-slate-300 bg-white p-3">
      <h4 id={id} className="m-0 flex items-center gap-2 text-base font-semibold">
        <span aria-hidden="true" className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-sm">
          {icon}
        </span>
        {title}
      </h4>
      {children}
    </section>
  );
}

function Excerpt({ text }: { text: string }) {
  return (
    <blockquote className="m-0 border-l-4 border-slate-500 pl-3 text-sm text-slate-800">
      You wrote: &ldquo;{text}&rdquo;
    </blockquote>
  );
}

function Feedback({ result }: { result: TeachBackResult }) {
  const unsure = result.uncertain || result.confidence === "low";
  return (
    <section
      aria-label="Teach-back feedback"
      data-uncertain={unsure ? "true" : "false"}
      className="space-y-3 rounded-xl border-2 border-slate-400 bg-slate-50 p-3"
    >
      {unsure ? (
        <div className="space-y-1 rounded-lg border-2 border-amber-800 bg-amber-50 p-3 text-amber-950">
          <p className="m-0 font-semibold">We are not sure about this result</p>
          <p className="m-0">
            Your explanation may be too short or too general for the check. Try rewriting it with an example, such as
            one full update step with numbers.
          </p>
        </div>
      ) : null}
      {result.correct_claims.length > 0 ? (
        <Section icon="✓" title="What you got right">
          <ul className="m-0 list-none space-y-2 p-0">
            {result.correct_claims.map((c) => (
              <li key={c.id} className="space-y-1">
                <p className="m-0 font-medium">
                  <MathText>{c.label}</MathText>
                </p>
                {c.evidence_excerpt ? <Excerpt text={c.evidence_excerpt} /> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {result.missing_ideas.length > 0 ? (
        <Section icon="○" title="Ideas still missing">
          <ul className="m-0 list-disc space-y-1 pl-5">
            {result.missing_ideas.map((m) => (
              <li key={m.id}>
                <MathText>{m.label}</MathText>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {result.remaining_misconceptions.length > 0 ? (
        <Section icon="?" title="Things that may still be mixed up">
          <ul className="m-0 list-none space-y-2 p-0">
            {result.remaining_misconceptions.map((m, i) => (
              <li key={`${m.code}-${i}`} className="space-y-1">
                <p className="m-0">
                  <MathText>{m.message}</MathText>
                </p>
                {m.evidence_excerpt ? <Excerpt text={m.evidence_excerpt} /> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {result.contradictions.length > 0 ? (
        <Section icon="≠" title="Possible contradictions">
          <ul className="m-0 list-disc space-y-1 pl-5">
            {result.contradictions.map((c) => (
              <li key={c.id}>
                <MathText>{c.message}</MathText>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section icon="→" title="What to do next">
        <p className="m-0">
          <MathText>{result.suggested_next_action}</MathText>
        </p>
      </Section>
      <p className="m-0 text-sm text-slate-700">
        Estimated coverage of the key ideas: {Math.round(result.coverage * 100)}%. Confidence in this check: {result.confidence}.{" "}
        {result.method === "rules+model"
          ? "Checked with built-in rules and an AI model. The model is advisory."
          : "Checked with built-in rules."}
      </p>
      {result.notes.length > 0 ? (
        <ul className="m-0 list-disc pl-5 text-sm text-slate-700">
          {result.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export default function TeachBackCard({ sessionId }: { sessionId: string }) {
  const uid = useId();
  const [text, setText] = useState("");
  const [tooShort, setTooShort] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TeachBackResult | null>(null);
  const len = text.trim().length;
  const shortId = `${uid}-short`;
  const countId = `${uid}-count`;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (len < TEACHBACK_MIN) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
    setBusy(true);
    setError(null);
    try {
      setResult(await submitTeachBack(sessionId, text.trim()));
    } catch (err) {
      setResult(null);
      setError(messageOf(err, "Could not check your explanation. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`${uid}-title`} className={`${CARD} space-y-3`}>
      <h3 id={`${uid}-title`} className="m-0 text-lg font-semibold">
        Teach it back (optional)
      </h3>
      <p className="m-0 text-slate-800">{TEACHBACK_NOTE}</p>
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-3">
        <label htmlFor={`${uid}-text`} className="block font-semibold">
          Explain it in your own words
        </label>
        <textarea
          id={`${uid}-text`}
          rows={5}
          maxLength={TEACHBACK_MAX}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (tooShort && e.target.value.trim().length >= TEACHBACK_MIN) setTooShort(false);
          }}
          aria-invalid={tooShort ? true : undefined}
          aria-describedby={tooShort ? `${countId} ${shortId}` : countId}
          className={`block w-full rounded-md border-2 border-slate-700 px-3 py-2 ${FOCUS}`}
        />
        <p id={countId} className="m-0 text-sm text-slate-700">
          {len} of {TEACHBACK_MAX} characters (at least {TEACHBACK_MIN})
        </p>
        {tooShort ? (
          <p id={shortId} className="m-0 font-medium text-red-900">
            Write at least {TEACHBACK_MIN} characters so there is something to check.
          </p>
        ) : null}
        <button type="submit" disabled={busy} className={BTN_PRIMARY}>
          {busy ? "Checking…" : "Submit explanation"}
        </button>
      </form>
      <div aria-live="polite" className="space-y-3">
        {busy ? (
          <p role="status" className="m-0 flex items-center gap-3 rounded-xl bg-blue-50 p-3 text-blue-950">
            <Spinner />
            <span>Checking your explanation.</span>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 font-medium text-red-900">
            {error}
          </p>
        ) : null}
        {result && !busy ? <Feedback result={result} /> : null}
      </div>
    </section>
  );
}
