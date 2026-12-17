"use client";

import { useId, useState } from "react";
import MathText from "@/components/MathText";
import { BTN_OUTLINE, CARD, FOCUS } from "@/components/ui";
import { clampCount, conditional, DEFAULT_TABLE, fraction, MAX_COUNT, type CountTable } from "@/lib/probability";

type Mode = "all" | "A" | "B" | "joint" | "cond";
const MODES: Array<{ value: Mode; label: string }> = [
  { value: "all", label: "All outcomes" },
  { value: "A", label: "Event A" },
  { value: "B", label: "Event B" },
  { value: "joint", label: "A and B" },
  { value: "cond", label: "A given B" },
];
type Cell = "aB" | "notAB" | "aNotB" | "notANotB";
const CELL_TEXT: Record<Cell, string> = {
  aB: "A and B",
  notAB: "not A and B",
  aNotB: "A and not B",
  notANotB: "not A and not B",
};
const CELL_FILL: Record<Cell, string> = { aB: "#4338ca", notAB: "#c7d2fe", aNotB: "#ddd6fe", notANotB: "#e2e8f0" };
const CELL_INK: Record<Cell, string> = { aB: "#ffffff", notAB: "#1e1b4b", aNotB: "#2e1065", notANotB: "#0f172a" };

/** Which cells are lit for a mode. The rest are drawn faint, never removed, so the whole sample space stays visible. */
function lit(mode: Mode, cell: Cell): boolean {
  switch (mode) {
    case "all":
      return true;
    case "A":
      return cell === "aB" || cell === "aNotB";
    case "B":
    case "cond":
      return cell === "aB" || cell === "notAB";
    case "joint":
      return cell === "aB";
  }
}

const SW = 420;
const SH = 240;
const TOP = 26;

/** Area view: column width is proportional to B / not B, and each column is split into A / not A. */
function SampleSpace({ t, mode }: { t: CountTable; mode: Mode }) {
  const r = conditional(t);
  const bWidth = r.total === 0 ? 0 : (r.nB / r.total) * SW;
  const cols: Array<{ x: number; w: number; top: Cell; bottom: Cell; topN: number; bottomN: number }> = [
    { x: 0, w: bWidth, top: "aB", bottom: "notAB", topN: t.aB, bottomN: t.notAB },
    { x: bWidth, w: SW - bWidth, top: "aNotB", bottom: "notANotB", topN: t.aNotB, bottomN: t.notANotB },
  ];
  const plotH = SH - TOP;
  const denom = mode === "cond" ? `denominator: ${r.nB}` : mode === "joint" ? `denominator: all ${r.total}` : null;
  return (
    <svg
      viewBox={`0 0 ${SW} ${SH}`}
      role="img"
      aria-label={`Sample space of ${r.total} outcomes. Column widths show B and not B, heights show A and not A. The table below gives every count.`}
      className="h-auto w-full rounded-lg border border-slate-300 bg-white"
    >
      {cols.map((c, ci) => {
        const colTotal = c.topN + c.bottomN;
        const topH = colTotal === 0 ? 0 : (c.topN / colTotal) * plotH;
        const parts: Array<{ cell: Cell; n: number; y: number; h: number }> = [
          { cell: c.top, n: c.topN, y: TOP, h: topH },
          { cell: c.bottom, n: c.bottomN, y: TOP + topH, h: plotH - topH },
        ];
        return (
          <g key={ci}>
            {parts.map((p) => {
              const on = lit(mode, p.cell);
              const show = c.w > 64 && p.h > 20 && colTotal > 0;
              return (
                <g key={p.cell}>
                  <rect
                    x={c.x + 1}
                    y={p.y + 1}
                    width={Math.max(0, c.w - 2)}
                    height={Math.max(0, p.h - 2)}
                    rx="4"
                    fill={on ? CELL_FILL[p.cell] : "#f8fafc"}
                    stroke={on ? "#312e81" : "#cbd5e1"}
                    strokeWidth={on && mode !== "all" ? 2 : 1}
                    strokeDasharray={on ? undefined : "4 3"}
                  />
                  {show ? (
                    <text
                      className="hidden sm:inline"
                      x={c.x + c.w / 2}
                      y={p.y + p.h / 2 + 4}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight={on ? 700 : 400}
                      fill={on ? CELL_INK[p.cell] : "#475569"}
                    >
                      {`${CELL_TEXT[p.cell]}: ${p.n}`}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>
        );
      })}
      <text className="hidden sm:inline" x={4} y={17} fontSize="12" fontWeight="700" fill="#312e81">
        {bWidth > 80 ? "B happens" : "B"}
      </text>
      {SW - bWidth > 80 ? (
        <text className="hidden sm:inline" x={bWidth + 6} y={17} fontSize="12" fontWeight="700" fill="#334155">
          B does not happen
        </text>
      ) : null}
      {denom ? (
        <text className="hidden sm:inline" x={SW - 4} y={17} textAnchor="end" fontSize="12" fontWeight="700" fill="#0f172a">
          {denom}
        </text>
      ) : null}
    </svg>
  );
}

function explain(mode: Mode, t: CountTable): string {
  const r = conditional(t);
  const left = r.total - r.nB;
  switch (mode) {
    case "all":
      return `All ${r.total} outcomes are shown. Pick an event to light up its part of the picture.`;
    case "A":
      return `Event A covers ${r.nA} of the ${r.total} outcomes: the top row of both columns.`;
    case "B":
      return `Event B covers ${r.nB} of the ${r.total} outcomes: the whole left column.`;
    case "joint":
      return `P(A and B) = ${fraction(t.aB, r.total)}. The count for A and B is divided by all ${r.total} outcomes, because no outcomes are ruled out.`;
    case "cond":
      return r.nB === 0
        ? "B has no outcomes, so P(A | B) is undefined. Add a count to the B column."
        : `P(A | B) = ${fraction(t.aB, r.nB)}. We are told B happened, so only the ${r.nB} outcomes where B happens count: this is the reduced sample space. The other ${left} outcomes are left out.`;
  }
}

const INPUT = `block min-h-11 w-20 rounded-md border-2 border-slate-700 px-2 py-1 text-center ${FOCUS}`;

function CountInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={label}
      min={0}
      max={MAX_COUNT}
      step={1}
      value={value}
      onChange={(e) => onChange(clampCount(Number(e.target.value)))}
      className={INPUT}
    />
  );
}

export default function ProbabilityLab({ titleAs = "h2" }: { titleAs?: "h1" | "h2" | "h3" }) {
  const uid = useId();
  const Title = titleAs;
  const [t, setT] = useState<CountTable>(DEFAULT_TABLE);
  const [announce, setAnnounce] = useState("");
  const r = conditional(t);

  function set(key: keyof CountTable, v: number) {
    const next = { ...t, [key]: v };
    setT(next);
    const nr = conditional(next);
    setAnnounce(`P(A | B) is now ${fraction(next.aB, nr.nB)}. P(B | A) is ${fraction(next.aB, nr.nA)}.`);
  }

  const inB = "bg-blue-50 border-blue-800";
  const [mode, setMode] = useState<Mode>("all");
  return (
    <section aria-labelledby={`${uid}-title`} className={`${CARD} space-y-5`}>
      <div className="space-y-1">
        <Title id={`${uid}-title`} className="text-xl font-bold">
          Conditional Probability Lab
        </Title>
        <p className="m-0 text-lg">
          <MathText>{"P(A | B) = P(A and B) / P(B)"}</MathText>
        </p>
        <p className="m-0 inline-block rounded-md border-2 border-slate-400 bg-slate-50 px-2 py-1 text-sm font-medium">
          Assisted learning: this does not count toward mastery.
        </p>
      </div>
      <p className="m-0 text-slate-800">
        Change the counts. Given that B happened, only the B column counts: that column is the reduced sample space.
      </p>
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
        <div role="radiogroup" aria-label="Highlight on the sample space" className="flex flex-wrap gap-2">
          {MODES.map((m) => (
            <label key={m.value} className="relative block">
              <input
                type="radio"
                name={`${uid}-mode`}
                checked={mode === m.value}
                onChange={() => setMode(m.value)}
                className="peer sr-only"
              />
              <span className="flex min-h-11 cursor-pointer items-center rounded-lg border-2 border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-brand-50 peer-checked:border-brand-800 peer-checked:bg-brand-700 peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-700">
                {m.label}
              </span>
            </label>
          ))}
        </div>
        <SampleSpace t={t} mode={mode} />
        <p data-testid="mode-explainer" aria-live="polite" className="m-0 text-slate-900">
          {explain(mode, t)}
        </p>
        <div role="group" aria-label="Joint versus conditional" className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-300 bg-white p-3">
            <p className="m-0 text-sm font-semibold text-slate-800">
              P(A and B): out of all {r.total} outcomes
            </p>
            <p className="m-0 font-mono">{fraction(t.aB, r.total)}</p>
          </div>
          <div className="rounded-lg border-2 border-brand-700 bg-brand-50 p-3">
            <p className="m-0 text-sm font-semibold text-slate-800">
              P(A | B): out of the {r.nB} outcomes in B
            </p>
            <p className="m-0 font-mono">{fraction(t.aB, r.nB)}</p>
          </div>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="border-collapse text-left">
          <caption className="mb-2 text-left font-semibold">Counts of outcomes</caption>
          <thead>
            <tr>
              <td className="p-2" />
              <th scope="col" className={`border-2 p-2 ${inB}`}>B happens (reduced sample space)</th>
              <th scope="col" className="border-2 border-slate-300 p-2">B does not happen</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="whitespace-nowrap border-2 border-slate-300 p-2">A</th>
              <td className={`border-2 p-2 ${inB}`}>
                <CountInput label="Count: A and B" value={t.aB} onChange={(v) => set("aB", v)} />
                <span className="text-sm">(in B)</span>
              </td>
              <td className="border-2 border-slate-300 p-2">
                <CountInput label="Count: A and not B" value={t.aNotB} onChange={(v) => set("aNotB", v)} />
              </td>
            </tr>
            <tr>
              <th scope="row" className="whitespace-nowrap border-2 border-slate-300 p-2">Not A</th>
              <td className={`border-2 p-2 ${inB}`}>
                <CountInput label="Count: not A and B" value={t.notAB} onChange={(v) => set("notAB", v)} />
                <span className="text-sm">(in B)</span>
              </td>
              <td className="border-2 border-slate-300 p-2">
                <CountInput label="Count: not A and not B" value={t.notANotB} onChange={(v) => set("notANotB", v)} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <dl className="m-0 grid gap-2 sm:grid-cols-[auto_1fr] sm:gap-x-4">
        <dt className="font-semibold">
          <MathText>{"P(A | B)"}</MathText> (A among the B outcomes)
        </dt>
        <dd className="m-0 font-mono" data-testid="p-a-given-b">
          {fraction(t.aB, r.nB)}
        </dd>
        <dt className="font-semibold">
          <MathText>{"P(B | A)"}</MathText> (the reversed question)
        </dt>
        <dd className="m-0 font-mono" data-testid="p-b-given-a">
          {fraction(t.aB, r.nA)}
        </dd>
        <dt className="font-semibold">P(A and B) over all outcomes (wrong sample space)</dt>
        <dd className="m-0 font-mono" data-testid="p-a-and-b">
          {fraction(t.aB, r.total)}
        </dd>
      </dl>
      <p className="m-0 text-slate-800">
        P(A | B) and P(B | A) share the same top number but divide by different totals, so they are usually different.
      </p>
      <p role="status" aria-live="polite" className="m-0">
        {announce}
      </p>
      <button
        type="button"
        onClick={() => {
          setT(DEFAULT_TABLE);
          setAnnounce("Reset to the starting counts.");
        }}
        className={BTN_OUTLINE}
      >
        Reset
      </button>
    </section>
  );
}
