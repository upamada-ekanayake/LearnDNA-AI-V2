"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Banner from "@/components/Banner";
import MathText from "@/components/MathText";
import { buttonClass } from "@/components/kit/Button";
import Progress from "@/components/kit/Progress";
import { ApiError, createDemoSession, getDemoCompare } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import { onUnauthorized } from "@/lib/api/unauthorized";
import { WAKING_TEXT, useServerWakeup } from "@/lib/useServerWakeup";
import { stateLabel } from "@/lib/labels";
import type { DemoComparison, DemoCreated, DemoFamily, DemoPersona } from "@/lib/api/types";
import { setToken } from "@/lib/session-store";
import Spinner from "@/components/Spinner";
import ComparisonCards, { GD_CORRECT_ANSWER } from "./ComparisonCards";
import ComparisonPanel from "./ComparisonPanel";
import DemoColumn from "./DemoColumn";
import { BUTTON, COMPARE_STATES, NEGATIVE_CONTROLS, PIPELINE, pipelineIndex, type ColumnHandle } from "./shared";

const FAMILIES: Array<{ value: DemoFamily; label: string }> = [
  { value: "gradient_descent", label: "Gradient descent" },
  { value: "probability", label: "Probability" },
];

/** Creates one demo session. Gradient descent keeps the original request body (no family field). */
function createFor(family: DemoFamily, student: DemoPersona): Promise<DemoCreated> {
  return family === "gradient_descent" ? createDemoSession(student) : createDemoSession(student, undefined, family);
}

/** True on a narrow screen. Used to fold long sections by default. Unknown (no matchMedia) counts as wide. */
function isNarrow(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && !window.matchMedia("(min-width: 768px)").matches;
}

type RunPhase = "idle" | "running" | "finished" | "problem";

const STORY = [
  "Both students give the same wrong first answer.",
  "Their reasoning and follow-up answers point to different gaps.",
  "Each student gets a lesson built for their own gap.",
  "A new problem with no hints checks whether the fix worked.",
];

export default function DemoView() {
  const [family, setFamily] = useState<DemoFamily>("gradient_descent");
  const [control, setControl] = useState<"B" | DemoPersona>("B");
  const [pair, setPair] = useState<{ a: DemoCreated; b: DemoCreated } | null>(null);
  /** The topic of the running pair, so changing the selector does not relabel a running demo. */
  const [pairFamily, setPairFamily] = useState<DemoFamily>("gradient_descent");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [states, setStates] = useState<{ a: string; b: string }>({ a: "", b: "" });
  const [compare, setCompare] = useState<DemoComparison | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const { waking, watch } = useServerWakeup(() => setError(null));

  const colA = useRef<ColumnHandle>(null);
  const colB = useRef<ColumnHandle>(null);
  const [phase, setPhase] = useState<RunPhase>("idle");
  const [problems, setProblems] = useState<string[]>([]);
  const [runAfterStart, setRunAfterStart] = useState(false);
  const [tableOpen, setTableOpen] = useState(true);
  const [manualOpen, setManualOpen] = useState(true);

  const drive = useCallback(async () => {
    setPhase("running");
    setProblems([]);
    const [ra, rb] = await Promise.all([
      colA.current?.runToEnd() ?? Promise.resolve({ status: "error" as const, message: "Not ready." }),
      colB.current?.runToEnd() ?? Promise.resolve({ status: "error" as const, message: "Not ready." }),
    ]);
    const found: string[] = [];
    for (const [name, r] of [["Student A", ra], ["Student B", rb]] as const) {
      if (r.status === "error") found.push(`${name} stopped: ${r.message}`);
      else if (r.status === "manual") found.push(`${name} is in manual mode, so it was skipped. Switch off Answer yourself to run it.`);
      else if (r.status === "stopped") found.push(`${name} was stopped.`);
    }
    setProblems(found);
    setPhase(found.length === 0 ? "finished" : "problem");
  }, []);

  async function runBoth() {
    if (pair) {
      setTableOpen(!isNarrow());
      setManualOpen(!isNarrow());
      await drive();
      return;
    }
    setRunAfterStart(true);
    setTableOpen(!isNarrow());
    setManualOpen(!isNarrow());
    const ok = await start();
    if (!ok) setRunAfterStart(false);
  }
  useEffect(() => {
    if (runAfterStart && pair) {
      setRunAfterStart(false);
      void drive();
    }
  }, [runAfterStart, pair, drive]);

  async function start(): Promise<boolean> {
    setStarting(true);
    setError(null);
    setExpired(false);
    setCompare(null);
    setStates({ a: "", b: "" });
    try {
      const personas: [DemoPersona, DemoPersona] =
        family === "probability" ? ["A", "B"] : ["A", control];
      const [a, b] = await Promise.all(personas.map((s) => createFor(family, s)));
      if (!a || !b) throw new Error("missing demo session");
      setToken(a.session_id, a.token);
      setToken(b.session_id, b.token);
      setStates({ a: a.state, b: b.state });
      setPair({ a, b });
      setPairFamily(family);
      setPhase("idle");
      return true;
    } catch (err) {
      watch(err);
      if (family === "probability" && err instanceof ApiError && (err.status === 422 || err.status === 400 || err.status === 404)) {
        setError("The probability demo is not available on this server yet. Try the gradient descent demo.");
      } else {
        setError(messageOf(err, "Could not start the demo. Try again."));
      }
      return false;
    } finally {
      setStarting(false);
    }
  }

  const onA = useCallback((s: string) => setStates((p) => (p.a === s ? p : { ...p, a: s })), []);
  const onB = useCallback((s: string) => setStates((p) => (p.b === s ? p : { ...p, b: s })), []);

  const ready = COMPARE_STATES.has(states.a) && COMPARE_STATES.has(states.b);
  const aId = pair?.a.session_id;
  const bId = pair?.b.session_id;
  /** A 401 for either demo session means the server restarted and forgot it. */
  useEffect(() => {
    if (!aId || !bId) return;
    return onUnauthorized((id) => {
      if (id === aId || id === bId) setExpired(true);
    });
  }, [aId, bId]);
  const refresh = useCallback(async () => {
    if (!aId || !bId) return;
    try {
      setCompare(await getDemoCompare(aId, bId));
      setCompareError(null);
    } catch (err) {
      setCompareError(messageOf(err, "Could not load the comparison."));
    }
  }, [aId, bId]);

  useEffect(() => {
    if (ready) void refresh();
  }, [ready, states.a, states.b, refresh]);

  const scripted = new Set<DemoPersona>(["B"]);
  const labelB = pair && !scripted.has(pair.b.persona) ? `Student B (control: ${pair.b.persona})` : "Student B";

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <header className="space-y-4">
        <h1 className="m-0 text-lg font-semibold text-brand-800">Two-student demo</h1>
        <p className="m-0 text-display text-slate-900">Same wrong answer. Different learning gaps.</p>
        <p className="m-0 max-w-2xl text-lg text-slate-800">
          Two learners make the same mistake for different reasons. Watch the app work out each student&apos;s most likely gap and answer with a different lesson.
        </p>
        <ol aria-label="How the demo works" className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {STORY.map((s, i) => (
            <li key={s} className="flex gap-3 rounded-xl border border-brand-200 bg-white p-3 shadow-card">
              <span aria-hidden="true" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-700 text-sm font-bold text-white">
                {i + 1}
              </span>
              <span className="text-slate-900">{s}</span>
            </li>
          ))}
        </ol>
        <p
          data-testid="scripted-notice"
          className="rounded-md border-2 border-amber-800 bg-amber-50 p-3 font-medium text-amber-950"
        >
          Scripted demonstration. The two students are scripted personas that only produce answers. The app does the
          diagnosis.
        </p>
      </header>      <section aria-labelledby="problem-heading" className="space-y-3">
        <h2 id="problem-heading" className="text-xl font-semibold">
          The problem
        </h2>
        <fieldset className="space-y-2 border-0 p-0">
          <legend id="family-legend" className="font-medium">
            Topic
          </legend>
          <div role="radiogroup" aria-labelledby="family-legend" className="flex flex-wrap gap-2">
            {FAMILIES.map((f) => (
              <label
                key={f.value}
                className={`inline-flex min-h-11 items-center gap-2 rounded-md border-2 px-3 ${
                  family === f.value ? "border-blue-800 bg-blue-50" : "border-slate-300"
                }`}
              >
                <input
                  type="radio"
                  name="demo-family"
                  value={f.value}
                  checked={family === f.value}
                  onChange={() => setFamily(f.value)}
                  className="h-5 w-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                />
                {f.label}
              </label>
            ))}
          </div>
        </fieldset>
        {family === "gradient_descent" ? (
          <>
            <p>
              <MathText>{"f(x) = (x - 3)^2"}</MathText>, x = 5, learning rate 0.1. The correct derivative is 4 and the correct new x is 4.6.
            </p>
            <p>
              Two students both answer 5.4, for different reasons. The app estimates the most likely gap for each one and gives
              each a different lesson.
            </p>
            <div className="space-y-2">
              <label htmlFor="control" className="block font-medium">
                Negative control (shows a student who keeps the misconception)
              </label>
              <select
                id="control"
                value={control}
                onChange={(e) => setControl(e.target.value as "B" | DemoPersona)}
                className="min-h-11 w-full max-w-md rounded-md border-2 border-slate-700 bg-white px-2"
              >
                <option value="B">None (Student B as scripted)</option>
                {NEGATIVE_CONTROLS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <>
            <p>
              A conditional probability problem: find P(A | B) from a table of counts. The server shows the exact
              numbers in each student&apos;s first problem.
            </p>
            <p>
              Two students give the same wrong answer, for different reasons. One may have reversed the condition, the
              other may have used the wrong sample space. The app estimates the most likely gap for each one and gives each a
              different lesson.
            </p>
            <p className="text-sm text-slate-800">Negative controls are available for the gradient descent demo only.</p>
          </>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void runBoth()}
            disabled={starting || waking || phase === "running"}
            className={buttonClass("primary")}
          >
            Run both students
          </button>
          <button
            type="button"
            onClick={() => {
              setTableOpen(true);
              setManualOpen(true);
              void start();
            }}
            disabled={starting || waking || phase === "running"}
            className={buttonClass("secondary")}
          >
            {pair ? "Restart demo" : "Start demo"}
          </button>
          {phase === "running" ? (
            <button
              type="button"
              onClick={() => {
                colA.current?.stop();
                colB.current?.stop();
              }}
              className={buttonClass("ghost")}
            >
              Stop both students
            </button>
          ) : null}
        </div>
        <p className="m-0 text-sm text-slate-700">
          Run both students plays the whole demo for you. Start demo sets it up so you can step through each student or answer for them.
        </p>
      </section>
      {phase !== "idle" ? (
        <section aria-label="Run progress" aria-live="polite" className="space-y-3 rounded-2xl border border-brand-200 bg-white p-4 shadow-card">
          <p className="m-0 font-semibold">
            {phase === "running"
              ? "Running both students. Each answers by script and the app does the diagnosis."
              : phase === "finished"
                ? "Both students finished. The comparison is below."
                : "The run did not finish."}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {([["Student A", states.a], ["Student B", states.b]] as const).map(([name, s]) => (
              <div key={name} className="space-y-1">
                <p className="m-0 text-sm text-slate-800">
                  {name}: {stateLabel(s)}
                </p>
                <Progress value={pipelineIndex(s)} max={PIPELINE.length - 1} label={`${name} progress`} />
              </div>
            ))}
          </div>
          {problems.map((p) => (
            <p key={p} className="m-0 font-medium text-gap-800">
              {p}
            </p>
          ))}
          {phase === "problem" ? (
            <p className="m-0 text-sm text-slate-800">Press Run both students to continue from where each one stopped.</p>
          ) : null}
        </section>
      ) : null}
      <div aria-live="polite">
        {starting ? (
          <p className="flex items-center gap-3">
            <Spinner />
            <span>Starting two demo sessions.</span>
          </p>
        ) : null}
        {waking ? (
          <div role="status" className="rounded-md border-2 border-slate-600 bg-slate-50 p-3 text-slate-900">
            {WAKING_TEXT}
          </div>
        ) : error ? (
          <Banner variant="error">{error}</Banner>
        ) : null}
        {expired ? (
          <div role="alert" className="space-y-3 rounded-md border-2 border-red-800 bg-red-50 p-3 text-red-900">
            <p className="m-0">The demo session expired because the server restarted. Run it again.</p>
            <button type="button" onClick={() => void start()} disabled={starting || waking} className={buttonClass("primary")}>
              Run the demo again
            </button>
          </div>
        ) : null}
      </div>
      {pair ? (
        <section aria-labelledby="compare-heading" className="space-y-3">
          <h2 id="compare-heading" className="text-xl font-semibold">
            Comparison
          </h2>
          <Banner variant="info">Percentages come from author-estimated numbers, not measured from data.</Banner>
          <div aria-live="polite">
            {compareError ? <Banner variant="error">{compareError}</Banner> : null}
            {compare ? (
              <div className="space-y-6">
                <ComparisonCards
                  data={compare}
                  labelA="Student A"
                  labelB={labelB}
                  correctAnswer={pairFamily === "gradient_descent" ? GD_CORRECT_ANSWER : null}
                />
                <details open={tableOpen} onToggle={(e) => setTableOpen(e.currentTarget.open)}>
                  <summary className="min-h-11 cursor-pointer py-2 font-semibold">Show the full comparison table</summary>
                  <ComparisonPanel data={compare} labelA="Student A" labelB={labelB} />
                </details>
              </div>
            ) : (
              <p>The comparison appears once both students have a conclusion.</p>
            )}
          </div>
          {ready ? (
            <button type="button" onClick={() => void refresh()} className={`${BUTTON} border-2 border-slate-700`}>
              Refresh comparison
            </button>
          ) : null}
        </section>
      ) : null}
      {pair ? (
        <section aria-labelledby="manual-heading" className="space-y-3">
          <details open={manualOpen} onToggle={(e) => setManualOpen(e.currentTarget.open)} className="space-y-3">
            <summary className="min-h-11 cursor-pointer py-2">
              <h2 id="manual-heading" className="inline text-xl font-semibold">
                Manual control and detailed evidence
              </h2>
            </summary>
            <p className="m-0 text-slate-800">Step through a student, answer for them, or open the step log. Logs stay closed until you need them.</p>
            <div className="grid gap-6 lg:grid-cols-2">
              <DemoColumn
                key={pair.a.session_id}
                title="Student A"
                sessionId={pair.a.session_id}
                initialState={pair.a.state}
                onState={onA}
                handle={colA}
              />
              <DemoColumn
                key={pair.b.session_id}
                title={labelB}
                sessionId={pair.b.session_id}
                initialState={pair.b.state}
                onState={onB}
                handle={colB}
              />
            </div>
          </details>
        </section>
      ) : null}
      <Link href="/" className="inline-flex min-h-11 items-center text-blue-800 underline">
        Back to the start
      </Link>
    </main>
  );
}

