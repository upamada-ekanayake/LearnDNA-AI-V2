import EstimateNote from "@/components/EstimateNote";
import Markdown from "@/components/Markdown";
import { useId } from "react";
import type { DemoComparison, DemoSummary } from "@/lib/api/types";
import { causeInfo, subskillLabel } from "@/lib/labels";

/** The correct first answer in the gradient descent demo. Other topics pass their own, or null when unknown. */
export const GD_CORRECT_ANSWER = "4.6";

const NA = "Not available yet";
/** The backend reports a claim once per source (answer field and reasoning). Show each name and value once. */
function distinctClaims(claims: DemoSummary["claims"]): string[] {
  return Array.from(new Set(claims.map((c) => `${c.name} = ${String(c.value)}`)));
}
const pct = (n: number) => `${Math.round(n * 100)}%`;
const words = (s: string) => s.replace(/_/g, " ");

function Bar({ value, tone = "bg-blue-800" }: { value: number; tone?: string }) {
  const width = `${Math.max(0, Math.min(100, Math.round(value * 100)))}%`;
  return (
    <span aria-hidden="true" className="block h-3 w-full overflow-hidden rounded-full bg-slate-200">
      <span className={`block h-full rounded-full ${tone}`} style={{ width }} />
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-sm font-semibold uppercase tracking-wide text-slate-700">{label}</dt>
      <dd className="m-0 break-words">{children}</dd>
    </div>
  );
}

function skillState(v: number | string): { ok: boolean | null; text: string } {
  if (typeof v === "number") {
    if (v >= 1) return { ok: true, text: "correct" };
    if (v <= 0) return { ok: false, text: "incorrect" };
    return { ok: null, text: "partly correct" };
  }
  if (v === "correct") return { ok: true, text: "correct" };
  if (v === "incorrect") return { ok: false, text: "incorrect" };
  return { ok: null, text: words(v) };
}

function Cause({ s }: { s: DemoSummary }) {
  const c = s.conclusion;
  if (!c) return <>{NA}</>;
  if (c.status !== "most_supported" || !c.top_label) return <>{`Inconclusive (${words(c.status)})`}</>;
  const info = causeInfo(c.top_code, c.top_label);
  return (
    <div className="space-y-2">
      <p className="m-0 text-lg font-bold">{info.label}</p>
      {info.plain ? <p className="m-0">{info.plain}</p> : null}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Bar value={c.posterior} />
        </div>
        <span className="text-3xl font-bold">{pct(c.posterior)}</span>
      </div>
      <p className="m-0 text-sm text-slate-700">Most supported cause (an estimate). Not a certainty.</p>
      <EstimateNote />
    </div>
  );
}

function Skills({ s }: { s: DemoSummary }) {
  if (!s.transfer) return <>{NA}</>;
  const rows = Object.entries(s.transfer.subskill_scores);
  const verdict = s.transfer.verdict === "not_yet_shown" ? "not yet shown" : words(s.transfer.verdict);
  return (
    <div className="space-y-2">
      <ul className="m-0 list-none space-y-1 p-0">
        {rows.map(([k, v]) => {
          const st = skillState(v);
          return (
            <li key={k} className="flex items-start gap-2">
              <span aria-hidden="true" className={`font-bold ${st.ok === true ? "text-green-800" : st.ok === false ? "text-red-800" : "text-amber-900"}`}>
                {st.ok === true ? "✓" : st.ok === false ? "✗" : "~"}
              </span>
              <span>{`${subskillLabel(k)}: ${st.text}`}</span>
            </li>
          );
        })}
      </ul>
      <p className="m-0 font-semibold">{`Verdict: ${verdict}`}</p>
    </div>
  );
}

function Mastery({ s }: { s: DemoSummary }) {
  const f = (n: number | null) => (n === null ? "none" : pct(n));
  return (
    <div className="space-y-2">
      <p className="m-0 text-lg font-bold">{`${f(s.mastery_before)} → ${f(s.mastery_after)}`}</p>
      <div className="space-y-1">
        <Bar value={s.mastery_before ?? 0} tone="bg-slate-600" />
        <Bar value={s.mastery_after ?? 0} tone="bg-green-800" />
      </div>
      <p className="m-0 text-sm text-slate-700">{`Before (grey) and after (green), from ${s.observations} observations.`}</p>
    </div>
  );
}

function Card({ s, label, identical }: { s: DemoSummary; label: string; identical: boolean }) {
  const id = useId();
  return (
    <article aria-labelledby={id} className="min-w-0 space-y-4 rounded-lg border-2 border-slate-600 bg-white p-4 sm:p-5">
      <div className="space-y-2">
        <h4 id={id} className="m-0 text-xl font-bold">
          {label}
        </h4>
        <p className="m-0 inline-block rounded border border-amber-800 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-950">
          Scripted demonstration results
        </p>
        <p className="m-0 text-sm text-slate-700">{`Scripted persona ${s.persona}`}</p>
      </div>
      <dl className="m-0 space-y-4">
        <Field label="First answer">
          <span className="text-3xl font-bold">{String(s.first_answer ?? NA)}</span>
          {identical ? (
            <span className="ml-3 inline-block rounded-md border-2 border-blue-800 bg-blue-50 px-2 py-0.5 text-sm font-semibold text-blue-950">
              <span aria-hidden="true">= </span>Identical to the other student&apos;s answer
            </span>
          ) : null}
        </Field>
        <Field label="What their reasoning showed">{s.first_reasoning ?? NA}</Field>
        <Field label="Evidence the system read">
          {s.claims.length === 0 ? (
            "No claims were read from the answer"
          ) : (
            <ul className="m-0 list-none space-y-1 p-0 font-mono text-sm">
              {distinctClaims(s.claims).map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
        </Field>
        <Field label="Questions asked and answers">
          {s.probes.length === 0 ? (
            "None asked"
          ) : (
            <ul className="m-0 list-disc space-y-2 pl-5">
              {s.probes.map((p, i) => (
                <li key={i}>
                  <Markdown>{p.prompt}</Markdown> <span className="font-semibold">{`Answer: ${p.answer}.`}</span>{" "}
                  <span>{`Outcome: ${words(p.outcome_class)}.`}</span>
                </li>
              ))}
            </ul>
          )}
        </Field>
        <Field label="Most supported cause">
          <Cause s={s} />
        </Field>
        <Field label="Targeted lesson">{s.remediation?.lesson_title ?? NA}</Field>
        <Field label="Independent check, per sub-skill">
          <Skills s={s} />
        </Field>
        <Field label="Mastery, before → after">
          <Mastery s={s} />
        </Field>
      </dl>
    </article>
  );
}

function WhyDiffer({ data, labelA, labelB }: { data: DemoComparison; labelA: string; labelB: string }) {
  const ca = data.a.conclusion;
  const cb = data.b.conclusion;
  const clear = (c: DemoSummary["conclusion"]) => (c && c.status === "most_supported" && c.top_label ? c : null);
  const a = clear(ca);
  const b = clear(cb);
  const line = (label: string, s: DemoSummary, c: NonNullable<DemoSummary["conclusion"]>) =>
    `${label}: ${causeInfo(c.top_code, c.top_label).label}, lesson: ${s.remediation?.lesson_title ?? NA.toLowerCase()}`;
  return (
    <section aria-label="Why the gaps differ" className="space-y-2 rounded-xl border border-brand-200 bg-brand-50 p-4">
      {a && b ? (
        <>
          <p className="m-0 font-semibold">{line(labelA, data.a, a)}</p>
          <p className="m-0 font-semibold">{line(labelB, data.b, b)}</p>
          <p className="m-0 text-slate-800">
            {a.top_code !== b.top_code
              ? "The system reached different most supported causes from their answers. These are estimates from author-set probabilities."
              : "Both students ended with the same most supported cause."}
          </p>
        </>
      ) : (
        <p className="m-0 text-slate-800">
          No clear difference can be shown yet. At least one student has no single most supported cause.
        </p>
      )}
    </section>
  );
}
interface Props {
  data: DemoComparison;
  labelA: string;
  labelB: string;
  correctAnswer?: string | null;
}

export default function ComparisonCards({ data, labelA, labelB, correctAnswer = GD_CORRECT_ANSWER }: Props) {
  const CORRECT_ANSWER = correctAnswer;
  const identical =
    data.a.first_answer !== null && data.b.first_answer !== null && String(data.a.first_answer) === String(data.b.first_answer);
  const sameWrong = identical && CORRECT_ANSWER !== null && String(data.a.first_answer) !== CORRECT_ANSWER;
  return (
    <div className="space-y-4">
      {sameWrong ? (
        <div className="space-y-3">
          <h3 className="m-0 text-2xl font-bold sm:text-3xl">Same wrong answer. Different learning gaps.</h3>
          <div className="flex flex-wrap items-stretch gap-3">
            <div className="rounded-lg border-2 border-red-800 bg-red-50 px-5 py-3 text-red-950">
              <p className="m-0 text-5xl font-extrabold">{String(data.a.first_answer)}</p>
              <p className="m-0 font-semibold">Shared first answer (not correct)</p>
            </div>
            <div className="rounded-lg border-2 border-green-800 bg-green-50 px-5 py-3 text-green-950">
              <p className="m-0 text-5xl font-extrabold">{CORRECT_ANSWER}</p>
              <p className="m-0 font-semibold">Correct answer</p>
            </div>
          </div>
          <p className="m-0 text-lg">{`Both students gave the same first answer: ${String(data.a.first_answer)}. The correct answer is ${CORRECT_ANSWER}. The app looked at how each one got there.`}</p>
        </div>
      ) : identical && CORRECT_ANSWER === null ? (
        <div className="space-y-2">
          <h3 className="m-0 text-2xl font-bold">Same first answer</h3>
          <p className="m-0 text-lg">{`Both students gave the same first answer: ${String(data.a.first_answer)}. The app looked at how each one got there.`}</p>
        </div>
      ) : identical ? (
        <h3 className="m-0 text-2xl font-bold">Side by side</h3>
      ) : (
        <h3 className="m-0 text-2xl font-bold">Side by side</h3>
      )}
      <WhyDiffer data={data} labelA={labelA} labelB={labelB} />
      <div className="grid gap-4 md:grid-cols-2">
        <Card s={data.a} label={labelA} identical={identical} />
        <Card s={data.b} label={labelB} identical={identical} />
      </div>
    </div>
  );
}
