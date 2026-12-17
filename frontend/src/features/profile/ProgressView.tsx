"use client";

import TeachBackCard from "@/features/teachback/TeachBackCard";
import Link from "next/link";
import { useEffect, useState } from "react";
import { advance, getProfile } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { AdvanceEvent, Profile, ProfileConcept, ProfileSnapshot } from "@/lib/api/types";
import Badge from "@/components/kit/Badge";
import { RATING_LABELS } from "@/features/baseline/BaselineForm";
import { BUTTON, MASTERY, MASTERY_TONE } from "@/features/graph/mastery";
import { VERDICT_TEXT } from "@/features/transfer/TransferView";
import { BEFORE_EXPLAINER, causeInfo, evidenceLabel, LOW_EVIDENCE_TEXT, MASTERY_RULE_TEXT, subskillLabel } from "@/lib/labels";

const pct = (m: number | null | undefined) => (m == null ? "not assessed" : `${Math.round(m * 100)}%`);

function Card({ title, snap, tag }: { title: string; snap: ProfileSnapshot | undefined; tag: string }) {
  return (
    <div className="rounded-md border-2 border-slate-600 p-3">
      <h4 className="font-semibold">{title}</h4>
      <p className="text-2xl font-bold">{pct(snap?.mastery)}</p>
      <span aria-hidden="true" className="my-2 block h-3 w-full overflow-hidden rounded-full bg-slate-200">
        <span className="block h-full rounded-full bg-blue-800" style={{ width: `${Math.round((snap?.mastery ?? 0) * 100)}%` }} />
      </span>
      <p>{snap?.observations ?? 0} observations</p>
      <p className="mt-1 inline-block rounded border-2 border-amber-800 px-2 text-sm font-semibold">{tag}</p>
    </div>
  );
}

function BeforeAfter({ profile }: { profile: Profile }) {
  const cards = profile.concepts
    .map((c) => ({
      c,
      before: profile.snapshots.find((s) => s.concept_id === c.concept_id && s.kind === "baseline"),
      after: profile.snapshots.find((s) => s.concept_id === c.concept_id && s.kind === "after_transfer"),
    }))
    .filter((x) => x.after);
  if (cards.length === 0) return <p>No before and after comparison is available yet.</p>;
  return (
    <div className="space-y-4">
      {cards.map(({ c, before, after }) => (
        <div key={c.concept_id} className="space-y-2">
          <h3 className="font-semibold">{c.name}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card title="Before" snap={before} tag="self-rating estimate" />
            <Card title="After the independent check" snap={after} tag={evidenceLabel(after?.observations ?? 0)} />
          </div>
        </div>
      ))}
    </div>
  );
}

function SkillProfile({ profile }: { profile: Profile }) {
  if (profile.concepts.length === 0) {
    return (
      <p className="m-0 rounded-xl border border-dashed border-slate-400 bg-white p-4 text-slate-800">
        No skills have been assessed yet. Choose a concept and answer a problem, and your skill profile will appear here.
      </p>
    );
  }
  const verdict = profile.transfer?.verdict ?? null;
  /** Assessed concepts get a full card first. Concepts with no evidence follow as one compact line each. */
  const ordered = [
    ...profile.concepts.filter((c) => c.mastery_state !== "not_assessed"),
    ...profile.concepts.filter((c) => c.mastery_state === "not_assessed"),
  ];
  return (
    <ul aria-label="Learning DNA skill profile" className="m-0 list-none space-y-3 p-0">
      {ordered.map((c) => {
        const before = profile.snapshots.find((s) => s.concept_id === c.concept_id && s.kind === "baseline");
        const after = profile.snapshots.find((s) => s.concept_id === c.concept_id && s.kind === "after_transfer");
        const rating = c.self_rating;
        const state = MASTERY[c.mastery_state];
        if (c.mastery_state === "not_assessed") {
          return (
            <li key={c.concept_id} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800">
              <span className="font-semibold text-slate-900">{c.name}</span>
              {". Not assessed yet. "}
              {rating != null ? `You said: ${RATING_LABELS[rating - 1] ?? "Rated"} (${rating} of 5). ` : "No self-rating. "}
              Not independently checked yet.
            </li>
          );
        }
        return (
          <li key={c.concept_id} className="space-y-3 rounded-2xl border border-slate-300 bg-white p-4 shadow-card">
            <div className="flex flex-wrap items-center gap-2">
              <p className="m-0 text-lg font-semibold">{c.name}</p>
              <Badge tone={MASTERY_TONE[c.mastery_state]} icon={state.icon}>
                {state.label}
              </Badge>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="space-y-1 rounded-xl bg-slate-50 p-3">
                <p className="m-0 text-sm font-semibold text-slate-800">You said</p>
                <p className="m-0 text-base font-semibold">
                  {rating != null ? `${RATING_LABELS[rating - 1] ?? "Rated"} (${rating} of 5)` : "No self-rating"}
                </p>
                <p className="m-0 text-sm text-slate-700">Your own rating. It is not evidence.</p>
              </div>
              <div className="space-y-1 rounded-xl bg-brand-50 p-3">
                <p className="m-0 text-sm font-semibold text-slate-800">Estimated mastery</p>
                <p className="m-0 text-base font-semibold">{c.mastery == null ? "Not assessed yet" : pct(c.mastery)}</p>
                {c.mastery != null ? (
                  <span aria-hidden="true" className="block h-2 w-full overflow-hidden rounded-full bg-white">
                    <span className="block h-full rounded-full bg-brand-700" style={{ width: `${Math.round(c.mastery * 100)}%` }} />
                  </span>
                ) : null}
                <p className="m-0 text-sm text-slate-700">An estimate from your answers, not a test score.</p>
                <p className="m-0 text-sm text-slate-700">
                  {c.observations} {c.observations === 1 ? "observation" : "observations"}, {c.correct} correct ({evidenceLabel(c.observations)})
                </p>
                {before && after ? (
                  <p className="m-0 text-sm text-slate-900">
                    Estimate before: {pct(before.mastery)}. Estimate after: {pct(after.mastery)}.
                  </p>
                ) : null}
              </div>
              <div className="space-y-1 rounded-xl bg-success-50 p-3">
                <p className="m-0 text-sm font-semibold text-slate-800">Independently shown</p>
                <p className="m-0 text-base font-semibold">
                  {after && verdict ? VERDICT_TEXT[verdict] : "Not independently checked yet"}
                </p>
                <p className="m-0 text-sm text-slate-700">Only a new problem with no hints can show a skill.</p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
function GapAndNext({ profile }: { profile: Profile }) {
  const d = profile.diagnosis;
  const verdict = profile.transfer?.verdict ?? null;
  const next =
    verdict === "shown"
      ? "You showed these skills on a new problem. Finish the session, or go back and choose another concept."
      : verdict === "not_yet_shown"
        ? "Try another round: review the lesson, practise, then take a new independent check."
        : verdict === "incomplete"
          ? "Some steps could not be checked. Try another round to complete the independent check."
          : "Complete the independent check to see what you can do on your own.";
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <section aria-label="Identified gap" className="space-y-1 rounded-2xl border border-gap-300 bg-gap-50 p-4">
        <p className="m-0 font-semibold">Identified gap</p>
        {d ? (
          <>
            <p className="m-0">
              {d.status === "most_supported" && d.top_code
                ? `Your answers suggest: ${causeInfo(d.top_code).label}. This is an estimate, not a fact.`
                : "Your answers did not point to one clear cause. This is an estimate, not a fact."}
            </p>
            {d.status === "most_supported" && d.top_code ? (
              <p className="m-0 text-sm text-slate-800">{causeInfo(d.top_code).plain}</p>
            ) : (
              <p className="m-0 text-sm text-slate-800">No single gap is identified yet.</p>
            )}
          </>
        ) : (
          <p className="m-0">No diagnosis was recorded in this session.</p>
        )}
      </section>
      <section aria-label="Recommended next action" className="space-y-1 rounded-2xl border border-success-300 bg-success-50 p-4">
        <p className="m-0 font-semibold">Recommended next action</p>
        <p className="m-0">{next}</p>
      </section>
    </div>
  );
}
function calibrationNote(c: ProfileConcept): string | null {
  if (c.calibration === "confident_error") return "You were very confident on an answer that was wrong";
  if (c.calibration === "underconfident") return "You were less confident than your results suggest (underconfident)";
  return null;
}

interface Props {
  sessionId: string;
  state: string;
  onAdvanced: () => void;
}

export default function ProgressView({ sessionId, state, onAdvanced }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    getProfile(sessionId, ctrl.signal)
      .then(setProfile)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(messageOf(err, "Could not load your progress. Try again."));
      });
    return () => ctrl.abort();
  }, [sessionId, state]);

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

  const verdict = profile?.transfer?.verdict ?? null;
  const canRepeat = state === "PROFILE_UPDATED" && (verdict === "not_yet_shown" || verdict === "incomplete");
  const notes = profile ? profile.concepts.map((c) => ({ c, text: calibrationNote(c) })).filter((x) => x.text) : [];

  return (
    <section aria-labelledby="progress-heading" className="space-y-5 rounded-lg border-2 border-slate-600 p-4">
      <h2 id="progress-heading" className="text-xl font-semibold">
        {state === "COMPLETE" ? "Session summary" : "Your progress"}
      </h2>
      <div aria-live="polite">
        {!profile && !error ? <p>Loading your progress.</p> : null}
        {error ? <p role="alert" className="font-medium text-red-900">{error}</p> : null}
      </div>
      {profile ? (
        <>
          {verdict ? <p className="font-medium">{VERDICT_TEXT[verdict]}</p> : null}
          <GapAndNext profile={profile} />
          <h3 className="m-0 text-lg font-semibold">Your Learning DNA</h3>
          <SkillProfile profile={profile} />
          <p className="m-0 text-sm text-slate-800">{BEFORE_EXPLAINER}</p>
          <BeforeAfter profile={profile} />
          {profile.transfer ? (
            <div className="space-y-2">
              <h3 className="font-semibold">Independent check, per sub-skill</h3>
              <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-3">
                {Object.entries(profile.transfer.subskill_scores).map(([k, v]) => {
                  const ok = v === "correct";
                  const unchecked = v === "not_scored";
                  const word = ok ? "correct" : unchecked ? "could not be checked" : "incorrect";
                  const mark = ok ? "✓" : unchecked ? "–" : "✗";
                  const color = ok ? "text-green-800" : unchecked ? "text-slate-800" : "text-red-800";
                  return (
                    <li key={k} className="rounded-md border-2 border-slate-600 p-3">
                      <span aria-hidden="true" className={`font-bold ${color}`}>
                        {mark}{" "}
                      </span>
                      <span>{`${subskillLabel(k)}: ${word}`}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          <p className="text-sm text-slate-800">
            {MASTERY_RULE_TEXT} {LOW_EVIDENCE_TEXT}
          </p>
          {profile.concepts.some((c) => c.mastery_state !== "not_assessed") ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <caption className="mb-2 text-left font-semibold">All concepts</caption>
              <thead>
                <tr>
                  <th scope="col" className="border-b-2 p-2">Concept</th>
                  <th scope="col" className="border-b-2 p-2">Mastery</th>
                  <th scope="col" className="border-b-2 p-2">Correct / observations</th>
                  <th scope="col" className="border-b-2 p-2">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {profile.concepts.filter((c) => c.mastery_state !== "not_assessed").map((c) => (
                  <tr key={c.concept_id}>
                    <th scope="row" className="border-b p-2 font-medium">{c.name}</th>
                    <td className="border-b p-2">{pct(c.mastery)}</td>
                    <td className="border-b p-2">{c.correct} / {c.observations}</td>
                    <td className="border-b p-2">{evidenceLabel(c.observations)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          ) : null}
          {notes.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5">
              {notes.map(({ c, text }) => (
                <li key={c.concept_id}>{c.name}: {text}</li>
              ))}
            </ul>
          ) : null}
          {profile.note ? <p>{profile.note}</p> : null}
          <div className="space-y-2">
            <Badge tone="uncertain">Assisted evidence, not mastery</Badge>
            <TeachBackCard sessionId={sessionId} />
          </div>
        </>
      ) : null}
      {state === "COMPLETE" ? (
        <Link href="/" className={`${BUTTON} bg-blue-800 text-white`}>
          Back to the start
        </Link>
      ) : (
        <div className="flex flex-wrap gap-3">
          {canRepeat ? (
            <button type="button" disabled={busy} onClick={() => void send("start_repeat")} className={`${BUTTON} border-2 border-slate-700`}>
              Try another round
            </button>
          ) : null}
          <button type="button" disabled={busy} onClick={() => void send("finish")} className={`${BUTTON} bg-blue-800 text-white`}>
            Finish
          </button>
        </div>
      )}
    </section>
  );
}
