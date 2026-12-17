import Markdown from "@/components/Markdown";
import { ESTIMATE_WORDING } from "@/lib/copy";
import { causeInfo } from "@/lib/labels";
import type { DemoComparison, DemoSummary } from "@/lib/api/types";

const pct = (n: number) => `${Math.round(n * 100)}%`;
const dash = "Not available yet";

function cause(s: DemoSummary): string {
  const c = s.conclusion;
  if (!c) return dash;
  if (c.status !== "most_supported" || !c.top_label) return `Inconclusive (${c.status})`;
  return `${causeInfo(c.top_code, c.top_label).label}, ${pct(c.posterior)} (most supported cause, margin ${pct(c.margin)})`;
}

function transfer(s: DemoSummary): string {
  if (!s.transfer) return dash;
  const subs = Object.entries(s.transfer.subskill_scores)
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "number" ? (v >= 1 ? "correct" : v <= 0 ? "incorrect" : String(v)) : v.replace(/_/g, " ")}`)
    .join("; ");
  const verdict = s.transfer.verdict === "not_yet_shown" ? "not yet shown" : s.transfer.verdict.replace(/_/g, " ");
  return `${subs || "no sub-skill scores"}. Verdict: ${verdict}`;
}

function mastery(s: DemoSummary): string {
  const f = (n: number | null) => (n === null ? "none" : pct(n));
  return `${f(s.mastery_before)} before, ${f(s.mastery_after)} after (${s.observations} observations)`;
}

function probes(s: DemoSummary) {
  if (s.probes.length === 0) return <>None asked</>;
  return (
    <ul className="list-disc space-y-1 pl-4">
      {s.probes.map((p, i) => (
        <li key={i}>
          <Markdown>{p.prompt}</Markdown>
          <p>Answer: {p.answer}. Outcome: {p.outcome_class.replace(/_/g, " ")}.</p>
        </li>
      ))}
    </ul>
  );
}

export default function ComparisonPanel({ data, labelA, labelB }: { data: DemoComparison; labelA: string; labelB: string }) {
  const rows: Array<[string, (s: DemoSummary) => React.ReactNode]> = [
    ["First answer", (s) => String(s.first_answer ?? dash)],
    ["Reasoning", (s) => s.first_reasoning ?? dash],
    ["Probes asked and outcomes", probes],
    ["Most supported cause", cause],
    ["Remediation lesson", (s) => s.remediation?.lesson_title ?? dash],
    ["Transfer per sub-skill", transfer],
    ["Mastery and observations", mastery],
  ];
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[36rem] border-collapse text-left">
        <caption className="pb-2 text-left text-xs text-slate-700">Both students side by side. {ESTIMATE_WORDING}</caption>
        <thead>
          <tr>
            <th scope="col" className="min-w-[9rem] whitespace-nowrap border-2 border-slate-600 p-2">
              Measure
            </th>
            <th scope="col" className="border-2 border-slate-600 p-2">
              {labelA}
            </th>
            <th scope="col" className="border-2 border-slate-600 p-2">
              {labelB}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, fn]) => (
            <tr key={name}>
              <th scope="row" className="min-w-[9rem] border-2 border-slate-600 p-2 align-top break-normal">
                {name}
              </th>
              <td className="border-2 border-slate-600 p-2 align-top break-words">{fn(data.a)}</td>
              <td className="border-2 border-slate-600 p-2 align-top break-words">{fn(data.b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
