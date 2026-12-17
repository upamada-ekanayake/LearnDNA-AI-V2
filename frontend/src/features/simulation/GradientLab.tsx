"use client";

import { useId, useMemo, useState } from "react";
import MathText from "@/components/MathText";
import { BTN_OUTLINE, BTN_PRIMARY, CARD, FOCUS } from "@/components/ui";
import {
  clamp,
  curvePoints,
  DEFAULTS,
  feedbackFor,
  fmt,
  gradient,
  LIMITS,
  loss,
  nextX,
  plotDomain,
  ticks,
  simulate,
  type Direction,
  type LabParams,
} from "@/lib/simulation";

const INPUT = `mt-1 block min-h-11 w-full rounded-md border-2 border-slate-700 px-3 py-2 ${FOCUS}`;
const MAX_STEPS = 100;
const LR_PRESETS = [
  { value: 0.1, note: "gentle" },
  { value: 0.5, note: "fast" },
  { value: 1.1, note: "overshoots" },
];

interface FieldProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}

/** A number box and a slider that edit the same value. The box keeps what the learner types until it is valid. */
function Field({ id, label, value, min, max, step, onChange }: FieldProps) {
  const [raw, setRaw] = useState<string | null>(null);
  const shown = raw ?? String(Number(value.toFixed(2)));
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={shown}
        onChange={(e) => {
          setRaw(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== "" && Number.isFinite(n)) onChange(clamp(n, min, max));
        }}
        onBlur={() => setRaw(null)}
        className={INPUT}
      />
      <input
        type="range"
        aria-label={`${label} slider`}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          setRaw(null);
          onChange(Number(e.target.value));
        }}
        className={`block h-11 w-full ${FOCUS}`}
      />
    </div>
  );
}

const W = 420;
const H = 280;
const PAD = { l: 36, r: 12, t: 12, b: 30 };

function Plot({ params, trail }: { params: LabParams; trail: ReturnType<typeof simulate> }) {
  const clipId = `clip-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const { c } = params;
  const current = trail[trail.length - 1]!;
  const next = nextX(current.x, c, params.lr, params.direction);
  const domain = plotDomain(c, params.x0);
  const yMax = 1.1 * Math.max(loss(domain.min, c), loss(domain.max, c));
  // x is clamped so markers stay on the axis; y is not clamped, the clip path cuts the curve at the top.
  const sx = (x: number) => PAD.l + ((clamp(x, domain.min, domain.max) - domain.min) / (domain.max - domain.min)) * (W - PAD.l - PAD.r);
  const sy = (y: number) => H - PAD.b - (Math.min(y, yMax * 1.5) / yMax) * (H - PAD.t - PAD.b);
  const curve = curvePoints(c, 64, domain)
    .map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`)
    .join(" ");
  const g = current.gradient;
  const tangent = [-1.2, 1.2].map((dx) => ({ x: current.x + dx, y: current.loss + g * dx }));
  const outOfView = current.x < domain.min || current.x > domain.max || current.loss > yMax;
  const xTicks = ticks(domain);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Graph of f(x) = (x - ${c})^2. Current point x = ${fmt(current.x)}, loss ${fmt(current.loss)}. The table below lists every step.`}
      className="h-auto w-full rounded-md border-2 border-slate-300 bg-white"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} />
        </clipPath>
        <marker id={`${clipId}-arrow`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="#0f172a" />
        </marker>
      </defs>
      <line x1={PAD.l} y1={H - PAD.b} x2={W - PAD.r} y2={H - PAD.b} stroke="#334155" strokeWidth="1.5" />
      <line x1={PAD.l} y1={PAD.t} x2={PAD.l} y2={H - PAD.b} stroke="#334155" strokeWidth="1.5" />
      {xTicks.map((t) => (
        <g key={t}>
          <line x1={sx(t)} y1={H - PAD.b} x2={sx(t)} y2={H - PAD.b + 5} stroke="#334155" />
          <text x={sx(t)} y={H - 10} textAnchor="middle" fontSize="12" fill="#1e293b">
            {t}
          </text>
        </g>
      ))}
      <text x={PAD.l - 6} y={PAD.t + 8} textAnchor="end" fontSize="12" fill="#1e293b">
        f
      </text>
      <g clipPath={`url(#${clipId})`}>
        <polygon points={`${curve} ${sx(domain.max).toFixed(1)},${H - PAD.b} ${sx(domain.min).toFixed(1)},${H - PAD.b}`} fill="#e0e7ff" opacity="0.7" />
        <polyline points={curve} fill="none" stroke="#4338ca" strokeWidth="3" />
        <line
          x1={sx(tangent[0]!.x)}
          y1={sy(tangent[0]!.y)}
          x2={sx(tangent[1]!.x)}
          y2={sy(tangent[1]!.y)}
          stroke="#b45309"
          strokeWidth="2"
          strokeDasharray="5 3"
        />
      </g>
      <line x1={sx(c)} y1={PAD.t} x2={sx(c)} y2={H - PAD.b} stroke="#475569" strokeDasharray="2 4" />
      <text x={sx(c) + 4} y={PAD.t + 10} fontSize="11" fill="#334155">
        minimum
      </text>
      {trail.slice(0, -1).map((p) => (
        <circle key={p.step} cx={sx(p.x)} cy={sy(p.loss)} r="4" fill="#94a3b8" stroke="#334155" />
      ))}
      <line
        x1={sx(current.x)}
        y1={H - PAD.b - 8}
        x2={sx(next)}
        y2={H - PAD.b - 8}
        stroke="#0f172a"
        strokeWidth="2.5"
        markerEnd={`url(#${clipId}-arrow)`}
      />
      <rect x={sx(next) - 5} y={sy(loss(next, c)) - 5} width="10" height="10" fill="#fff" stroke="#0f172a" strokeWidth="2" />
      <circle cx={sx(current.x)} cy={sy(current.loss)} r="8" fill="#312e81" stroke="#fff" strokeWidth="2" />
      <text x={sx(current.x)} y={sy(current.loss) - 14} textAnchor="middle" fontSize="12" fontWeight="700" fill="#312e81">
        now
      </text>
      <text x={sx(next)} y={sy(loss(next, c)) + 22} textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f172a">
        next
      </text>

      {outOfView ? (
        <text x={W / 2} y={PAD.t + 24} textAnchor="middle" fontSize="12" fill="#7f1d1d">
          The point is outside this view. Use the table.
        </text>
      ) : null}
    </svg>
  );
}

interface Props {
  /** Heading element for the lab title: h1 on the lab page, h2 when embedded in another page. */
  titleAs?: "h1" | "h2" | "h3";
}

export default function GradientLab({ titleAs = "h2" }: Props) {
  const uid = useId();
  const [params, setParams] = useState<LabParams>(DEFAULTS);
  const [n, setN] = useState(0);
  const [announce, setAnnounce] = useState("");
  const Title = titleAs;

  const trail = useMemo(() => simulate(params, n), [params, n]);
  const current = trail[trail.length - 1]!;
  const after = nextX(current.x, params.c, params.lr, params.direction);
  const feedback = feedbackFor(params, current);

  const edit = (patch: Partial<LabParams>) => {
    setParams((p) => ({ ...p, ...patch }));
    setN(0);
    setAnnounce("Settings changed. The lab went back to step 0.");
  };

  function advanceBy(count: number) {
    const target = Math.min(MAX_STEPS, n + count);
    if (target === n) {
      setAnnounce(`The lab stops at ${MAX_STEPS} steps. Press Reset to start again.`);
      return;
    }
    const t = simulate(params, target);
    const last = t[t.length - 1]!;
    const prev = t[n]!;
    setN(target);
    setAnnounce(
      `Step ${target}. x moved from ${fmt(prev.x)} to ${fmt(last.x)}. Gradient ${fmt(last.gradient)}. Loss ${fmt(last.loss)}. ${feedbackFor(params, last).text}.`,
    );
  }

  function reset() {
    setParams(DEFAULTS);
    setN(0);
    setAnnounce("Reset. Back to step 0 with the starting settings.");
  }

  const g = gradient(current.x, params.c);
  const movedBy = Number(after.toFixed(4)) - Number(current.x.toFixed(4));
  const dirText = movedBy < 0 ? "Left, x gets smaller" : movedBy > 0 ? "Right, x gets larger" : "None, x stays";
  const sign = params.direction === "subtract" ? "-" : "+";
  const gShown = g < 0 ? `(${fmt(g)})` : fmt(g);
  const lrShown = Number(params.lr.toFixed(2));
  const slopeText =
    g > 0
      ? "The gradient is positive, so the curve slopes up to the right."
      : g < 0
        ? "The gradient is negative, so the curve slopes down to the right."
        : "The gradient is zero: this is the minimum, so the step leaves x where it is.";
  const moveText =
    g === 0
      ? ""
      : `${params.direction === "subtract" ? "Subtracting" : "Adding"} it moves x ${movedBy < 0 ? "left" : "right"}, ${
          feedback.kind === "uphill" ? "away from" : "toward"
        } the minimum.`;
  const cText = params.c >= 0 ? `(x - ${params.c})^2` : `(x + ${Math.abs(params.c)})^2`;
  const gText = params.c >= 0 ? `2(x - ${params.c})` : `2(x + ${Math.abs(params.c)})`;
  const id = (s: string) => `${uid}-${s}`;
  const tone =
    feedback.kind === "uphill" || feedback.kind === "overshoot"
      ? "border-amber-800 bg-amber-50 text-amber-950"
      : "border-slate-400 bg-slate-50 text-slate-900";
  const dirs: Array<{ value: Direction; label: string }> = [
    { value: "subtract", label: "Subtract the gradient (correct)" },
    { value: "add", label: "Add the gradient (wrong)" },
  ];

  return (
    <section aria-labelledby={id("title")} className={`${CARD} space-y-5`}>
      <div className="space-y-1">
        <Title id={id("title")} className="text-xl font-bold">
          Gradient Descent Lab
        </Title>
        <p className="m-0 text-lg">
          <MathText>{`f(x) = ${cText}`}</MathText>
        </p>
        <p className="m-0 inline-block rounded-md border-2 border-slate-400 bg-slate-50 px-2 py-1 text-sm font-medium">
          Assisted learning: this does not count toward mastery.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="space-y-4">
          <Field
            id={id("x0")}
            label="Starting x"
            value={params.x0}
            {...LIMITS.x0}
            onChange={(v) => edit({ x0: v })}
          />
          <Field
            id={id("lr")}
            label="Learning rate"
            value={params.lr}
            {...LIMITS.lr}
            onChange={(v) => edit({ lr: v })}
          />
          <div role="group" aria-label="Learning rate presets" className="flex flex-wrap items-center gap-2">
            {LR_PRESETS.map((p) => (
              <button
                key={p.value}
                type="button"
                aria-label={`Set learning rate to ${p.value}`}
                aria-pressed={params.lr === p.value}
                onClick={() => edit({ lr: p.value })}
                className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border-2 px-3 text-sm font-semibold ${FOCUS} ${
                  params.lr === p.value ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white text-slate-900 hover:bg-brand-50"
                }`}
              >
                {p.value}
                <span className="ml-1 font-normal">{p.note}</span>
              </button>
            ))}
          </div>
          <Field
            id={id("c")}
            label="Minimum position (c)"
            value={params.c}
            {...LIMITS.c}
            onChange={(v) => edit({ c: v })}
          />
          <fieldset className="space-y-1 border-0 p-0">
            <legend className="font-semibold">Update direction</legend>
            <div className="flex flex-wrap gap-2">
              {dirs.map((d) => (
                <label
                  key={d.value}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-md border-2 px-3 ${
                    params.direction === d.value ? "border-blue-800 bg-blue-50" : "border-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name={id("dir")}
                    value={d.value}
                    checked={params.direction === d.value}
                    onChange={() => edit({ direction: d.value })}
                    className={`h-5 w-5 ${FOCUS}`}
                  />
                  {d.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => advanceBy(1)} className={BTN_PRIMARY}>
              Step
            </button>
            <button type="button" onClick={() => advanceBy(10)} className={BTN_OUTLINE}>
              Run 10 steps
            </button>
            <button type="button" onClick={reset} className={BTN_OUTLINE}>
              Reset
            </button>
          </div>
        </div>

        <div className="space-y-4">
          <Plot params={params} trail={trail} />
          <p className="m-0 text-sm text-slate-800">
            Large dark dot: current point. Grey dots: earlier points. Square and arrow: where the next step lands. Dashed
            line: the slope (gradient) at the current point.
          </p>
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1 rounded-md bg-slate-50 p-3">
            <dt className="font-semibold">Step</dt>
            <dd className="m-0 font-mono">{n}</dd>
            <dt className="font-semibold">Current x</dt>
            <dd className="m-0 font-mono">{fmt(current.x)}</dd>
            <dt className="font-semibold">
              Gradient <MathText>{`g = ${gText}`}</MathText>
            </dt>
            <dd className="m-0 font-mono">{fmt(gradient(current.x, params.c))}</dd>
            <dt className="font-semibold">Loss f(x)</dt>
            <dd className="m-0 font-mono">{fmt(current.loss)}</dd>
            <dt className="font-semibold">Next x</dt>
            <dd className="m-0 font-mono">{fmt(after)}</dd>
            <dt className="font-semibold">Loss after step</dt>
            <dd className="m-0 font-mono">{fmt(loss(after, params.c))}</dd>
            <dt className="font-semibold">Direction</dt>
            <dd className="m-0 font-mono">{dirText}</dd>
          </dl>
          <section aria-label="How the next position is computed" className="space-y-1 rounded-xl border border-brand-200 bg-brand-50 p-3">
            <p className="m-0 font-mono text-sm text-slate-800">{`x_new = x ${sign} lr × g`}</p>
            <p className="m-0 break-words font-mono text-base font-semibold text-brand-950">{`x_new = ${fmt(current.x)} ${sign} ${lrShown} × ${gShown} = ${fmt(after)}`}</p>
            <p className="m-0 text-slate-800">{`${slopeText} ${moveText}`.trim()}</p>
          </section>
          <p className={`m-0 rounded-md border-2 p-3 font-medium ${tone}`}>{feedback.text}</p>
        </div>
      </div>

      <p role="status" aria-live="polite" className="m-0 text-slate-900">
        {announce}
      </p>

      <div>
        <h3 className="mb-2 text-base font-semibold">Steps as a table</h3>
        <div
          tabIndex={0}
          role="region"
          aria-label="Steps table, scrollable"
          className={`max-h-64 overflow-auto rounded-md border-2 border-slate-300 ${FOCUS}`}
        >
          <table className="w-full border-collapse text-left text-sm sm:text-base">
            <caption className="sr-only">Every step so far: x, gradient and loss</caption>
            <thead className="sticky top-0 bg-slate-100">
              <tr>
                <th scope="col" className="px-2 py-2 sm:px-3">Step</th>
                <th scope="col" className="px-2 py-2 sm:px-3">x</th>
                <th scope="col" className="px-2 py-2 sm:px-3">Gradient</th>
                <th scope="col" className="px-2 py-2 sm:px-3">Loss</th>
              </tr>
            </thead>
            <tbody>
              {trail.map((s) => (
                <tr key={s.step} className="border-t border-slate-300">
                  <td className="px-2 py-1 sm:px-3">{s.step}</td>
                  <td className="px-2 py-1 font-mono sm:px-3">{fmt(s.x)}</td>
                  <td className="px-2 py-1 font-mono sm:px-3">{fmt(s.gradient)}</td>
                  <td className="px-2 py-1 font-mono sm:px-3">{fmt(s.loss)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
