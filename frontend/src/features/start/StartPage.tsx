"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type DragEvent } from "react";
import Banner from "@/components/Banner";
import Badge from "@/components/kit/Badge";
import Button from "@/components/kit/Button";
import Card from "@/components/kit/Card";
import {
  ArrowRightIcon,
  ChipIcon,
  DnaIcon,
  MapIcon,
  PasteIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
  TargetIcon,
  UploadIcon,
  LightbulbIcon,
} from "@/components/icons";
import { ApiError, createSession, deleteSession, pollJob, submitMaterial, submitPdf } from "@/lib/api/client";
import type { LlmMode, SampleName } from "@/lib/api/types";
import { FOCUS } from "@/components/ui";
import { clearToken, setToken } from "@/lib/session-store";
import { WAKING_TEXT, useServerWakeup } from "@/lib/useServerWakeup";
import { DATA_NOTICE, MAX_TEXT, MIN_TEXT, validatePaste, validatePdf } from "./validation";

type Busy = null | "sample" | "text" | "pdf";

const WORKFLOW = [
  { title: "Upload or map", line: "Bring your material. See its concepts.", icon: <MapIcon /> },
  { title: "Diagnose", line: "Solve and explain your thinking.", icon: <SearchIcon /> },
  { title: "Targeted lesson", line: "Learn the fix for your likely cause.", icon: <LightbulbIcon /> },
  { title: "Independent check", line: "Try a new problem on your own.", icon: <TargetIcon /> },
  { title: "Learning DNA", line: "See your skills and what to practise.", icon: <DnaIcon /> },
] as const;

const SAMPLES: Array<{ id: SampleName; heading: string; button: string; line: string }> = [
  {
    id: "gradient_descent",
    heading: "Try the gradient descent sample",
    button: "Use the built-in sample (gradient descent)",
    line: "Tell apart a derivative slip, an update-direction mistake and learning-rate misuse.",
  },
  {
    id: "probability",
    heading: "Try the probability sample",
    button: "Use the built-in sample (probability)",
    line: "Tell apart a reversed conditional probability and a wrong sample space.",
  },
];

const formatSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Decorative sketch of the product idea: one wrong answer, two different gaps. Hidden from assistive technology. */
function GapSketch() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-sm select-none rounded-2xl border border-brand-200 bg-white p-5 shadow-raised">
      <div className="mx-auto w-fit rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-center text-sm font-semibold text-slate-800">
        Same wrong answer
      </div>
      <svg viewBox="0 0 200 48" className="mx-auto block h-12 w-full max-w-[200px]" fill="none" stroke="#4338ca" strokeWidth="2" strokeLinecap="round">
        <path d="M100 2v12M100 14C100 30 40 26 40 44M100 14c0 16 60 12 60 30" />
      </svg>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-gap-300 bg-gap-50 p-3 text-center text-sm font-semibold text-gap-800">Gap A</div>
        <div className="rounded-xl border border-uncertain-300 bg-uncertain-50 p-3 text-center text-sm font-semibold text-uncertain-800">Gap B</div>
      </div>
      <p className="m-0 mt-3 text-center text-xs text-slate-600">Illustration</p>
    </div>
  );
}

export default function StartPage() {
  const router = useRouter();
  const uid = useId();
  const [mode, setMode] = useState<LlmMode>("rules_only");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [progress, setProgress] = useState<string>("");
  const [text, setText] = useState("");
  const [textError, setTextError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const { waking, watch } = useServerWakeup(() => setError(null));

  async function run(kind: Exclude<Busy, null>, send: (id: string) => Promise<{ job_id: string }>) {
    setBusy(kind);
    setError(null);
    setUnavailable(false);
    setProgress("Starting a session.");
    let sessionId: string | null = null;
    try {
      const created = await createSession(mode);
      sessionId = created.session_id;
      setToken(created.session_id, created.token);
      setProgress("Reading the material.");
      const { job_id } = await send(created.session_id);
      const job = await pollJob(created.session_id, job_id, {
        onUpdate: (j) => setProgress(`Working: ${j.stage ?? "reading"}.`),
      });
      if (job.status === "failed") {
        if (job.error_code === "extraction_unavailable") setUnavailable(true);
        else if (job.error_code === "model_unavailable")
          setError("The AI model could not be reached right now. You can use the built-in sample instead, or try again later.");
        else if (job.error_code === "extraction_too_few_concepts" && job.message?.trim()) setError(job.message.trim());
        else setError("The material could not be processed. Try the built-in sample or different text.");
        await cleanup(sessionId);
        return;
      }
      router.push(`/session/${created.session_id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "extraction_unavailable") setUnavailable(true);
      else setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      watch(err);
      if (sessionId) await cleanup(sessionId);
    } finally {
      setBusy(null);
      setProgress("");
    }
  }

  async function cleanup(id: string) {
    try {
      await deleteSession(id);
    } catch {
      // best effort
    }
    clearToken(id);
  }

  const startSample = (sample: SampleName) => run("sample", (id) => submitMaterial(id, { sample }));

  const submitText = () => {
    const msg = validatePaste(text);
    setTextError(msg);
    if (msg) return;
    void run("text", (id) => submitMaterial(id, { text: text.trim() }));
  };

  const submitFile = () => {
    const msg = validatePdf(file);
    setFileError(msg);
    if (msg || !file) return;
    void run("pdf", (id) => submitPdf(id, file));
  };

  const disabled = busy !== null || waking;
  const textErrId = `${uid}-text-error`;
  const textHelpId = `${uid}-text-help`;
  const fileErrId = `${uid}-file-error`;
  const fileHelpId = `${uid}-file-help`;
  const chooseFile = (f: File | null) => {
    setFile(f);
    setFileError(f ? validatePdf(f) : null);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    chooseFile(e.dataTransfer?.files?.[0] ?? null);
  };
  const textLen = text.trim().length;
  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-10 px-4 py-6 sm:px-6 sm:py-10">
      <header className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <h1 className="text-display m-0 text-slate-900">Same wrong answer. Different learning gap.</h1>
          <p className="m-0 max-w-xl text-lg text-slate-700">
            Two learners can give the same wrong answer for different reasons. LearnDNA AI points to the likely learning gaps behind
            your mistakes, teaches the lesson built for your cause, then checks it worked.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button href="#start">
              Start learning
              <ArrowRightIcon />
            </Button>
            <Button href="/demo" variant="secondary">
              Experience the two-student demo
            </Button>
          </div>
        </div>
        <GapSketch />
      </header>

      <ol aria-label="How it works" className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-5">
        {WORKFLOW.map((w, i) => (
          <li key={w.title} className="relative flex gap-3 rounded-xl border border-slate-300 bg-white p-3 shadow-card lg:flex-col">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-800">{w.icon}</span>
            <span>
              <span className="block font-semibold text-slate-900">{w.title}</span>
              <span className="block text-sm text-slate-700">{w.line}</span>
            </span>
            {i < WORKFLOW.length - 1 ? (
              <span aria-hidden="true" className="absolute -right-2.5 top-1/2 hidden -translate-y-1/2 text-brand-700 lg:block">
                <ArrowRightIcon />
              </span>
            ) : null}
          </li>
        ))}
      </ol>

      <section id="start" aria-labelledby={`${uid}-journey`} className="scroll-mt-20 space-y-4">
        <Card tone="brand" className="space-y-4">
          <h2 id={`${uid}-journey`} className="m-0 text-xl font-semibold text-brand-950">
            Start your learning journey
          </h2>
          <p className="m-0 text-slate-800">Choose how LearnDNA AI reads your material, then pick where it comes from below.</p>
          <fieldset className="m-0 grid gap-3 border-0 p-0 sm:grid-cols-2">
            <legend className="mb-2 p-0 font-semibold text-slate-900">Mode</legend>
            {(
              [
                ["rules_only", "Built-in only", "Works from built-in content and rules.", <ChipIcon key="c" />],
                ["model", "Use AI model", "Reads your own PDF or text with an AI model.", <SparkIcon key="s" />],
              ] as const
            ).map(([value, label, hint, icon]) => (
              <label
                key={value}
                htmlFor={`${uid}-${value}`}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border-2 border-slate-300 bg-white p-3 transition-colors has-[:checked]:border-brand-700 has-[:checked]:bg-white has-[:checked]:shadow-raised has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-700"
              >
                <input
                  type="radio"
                  id={`${uid}-${value}`}
                  name="mode"
                  value={value}
                  checked={mode === value}
                  onChange={() => setMode(value)}
                  className="mt-1 h-5 w-5 accent-brand-700"
                />
                <span className="flex-1">
                  <span className="flex items-center gap-2 font-semibold text-slate-900">
                    <span aria-hidden="true" className="text-brand-700">
                      {icon}
                    </span>
                    {label}
                  </span>
                  <span className="block text-sm text-slate-700">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="m-0 flex items-start gap-2 rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-800">
            <span aria-hidden="true" className="shrink-0 text-brand-700">
              <ShieldIcon />
            </span>
            <span>
              <span className="font-semibold">Your data. </span>
              {DATA_NOTICE}
            </span>
          </p>
        </Card>
      </section>

      <div aria-live="polite" className="space-y-3 empty:hidden">
        {busy ? (
          <div role="status" className="space-y-2 rounded-2xl border border-brand-200 bg-white p-4 shadow-card">
            <p className="m-0 font-medium">{progress}</p>
            <span aria-hidden="true" className="block h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <span className="block h-full w-1/2 rounded-full bg-brand-700 motion-safe:animate-pulse" />
            </span>
          </div>
        ) : null}
        {waking ? (
          <div role="status" className="rounded-2xl border border-brand-200 bg-white p-4 shadow-card">
            <p className="m-0 font-medium">{WAKING_TEXT}</p>
          </div>
        ) : error ? (
          <Banner variant="error">{error}</Banner>
        ) : null}
        {unavailable ? (
          <Banner variant="info">
            AI extraction is not enabled, so this material could not be read. You can use the built-in sample instead.
          </Banner>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card as="section" aria-labelledby={`${uid}-pdf`} className="flex flex-col gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-100 text-brand-800">
            <UploadIcon />
          </span>
          <h2 id={`${uid}-pdf`} className="m-0 text-xl font-semibold">
            Upload PDF
          </h2>
          <p className="m-0 text-slate-700">Turn a lecture or textbook chapter into a knowledge map.</p>
          <div
            data-testid="pdf-dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
              dragging ? "border-brand-700 bg-brand-50" : "border-slate-500 bg-slate-50"
            }`}
          >
            <p className="m-0 text-sm text-slate-800">Drag and drop a PDF here, or</p>
            <input
              id={`${uid}-file`}
              type="file"
              accept="application/pdf"
              onChange={(e) => chooseFile(e.target.files?.[0] ?? null)}
              aria-invalid={fileError ? true : undefined}
              aria-describedby={fileError ? `${fileHelpId} ${fileErrId}` : fileHelpId}
              className="peer sr-only"
            />
            <label
              htmlFor={`${uid}-file`}
              className="mt-2 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border-2 border-brand-700 bg-white px-4 py-2 font-semibold text-brand-800 hover:bg-brand-50 peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-700"
            >
              Choose a PDF file
            </label>
            <p id={fileHelpId} className="m-0 mt-2 text-sm text-slate-700">
              PDF only, up to 10 MB.
            </p>
          </div>
          <div aria-live="polite" className="empty:hidden">
            {file && !fileError ? (
              <p className="m-0 font-medium text-slate-900">
                Selected: {file.name} ({formatSize(file.size)})
              </p>
            ) : null}
          </div>
          {fileError ? (
            <p id={fileErrId} className="m-0 font-medium text-gap-800">
              {fileError}
            </p>
          ) : null}
          <Button onClick={submitFile} disabled={disabled} className="mt-auto">
            Use this PDF
          </Button>
        </Card>
        <Card as="section" aria-labelledby={`${uid}-paste`} className="flex flex-col gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-100 text-brand-800">
            <PasteIcon />
          </span>
          <h2 id={`${uid}-paste`} className="m-0 text-xl font-semibold">
            Paste material
          </h2>
          <p className="m-0 text-slate-700">Paste notes or an article you are studying.</p>
          <label htmlFor={`${uid}-text`} className="block font-medium">
            Study material
          </label>
          <textarea
            id={`${uid}-text`}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (textError) setTextError(null);
            }}
            rows={6}
            aria-invalid={textError ? true : undefined}
            aria-describedby={textError ? `${textHelpId} ${textErrId}` : textHelpId}
            className={`w-full rounded-lg border-2 border-slate-600 p-3 ${FOCUS}`}
          />
          <p id={textHelpId} className="m-0 text-sm text-slate-700">
            {MIN_TEXT} to {MAX_TEXT.toLocaleString("en-US")} characters. {textLen.toLocaleString("en-US")} so far.
          </p>
          {textError ? (
            <p id={textErrId} className="m-0 font-medium text-gap-800">
              {textError}
            </p>
          ) : null}
          <Button onClick={submitText} disabled={disabled} className="mt-auto">
            Use pasted text
          </Button>
        </Card>
      </div>

      <section aria-labelledby={`${uid}-sample`} className="space-y-4">
        <div className="space-y-1">
          <h2 id={`${uid}-sample`} className="m-0 text-xl font-semibold">
            Try a sample
          </h2>
          <p className="m-0 text-slate-700">No material yet? Walk through the full flow with a built-in lesson.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {SAMPLES.map((s) => (
            <Card key={s.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <h3 className="m-0 text-base font-semibold">{s.heading}</h3>
                <Badge tone="success">Diagnosis available</Badge>
              </div>
              <p className="m-0 text-sm text-slate-700">{s.line}</p>
              <Button onClick={() => void startSample(s.id)} disabled={disabled} className="mt-auto w-full">
                {s.button}
              </Button>
            </Card>
          ))}
        </div>
      </section>

      <p className="m-0 max-w-3xl rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-800">
        <span className="font-semibold">Works best with. </span>
        Diagnosis is available for gradient descent and conditional probability material. Other topics get a source-grounded concept map.
      </p>
      <p className="m-0 max-w-3xl text-sm text-slate-700">
        On this hosted demo, sessions are temporary and can disappear when the server restarts.
      </p>
    </main>
  );
}
