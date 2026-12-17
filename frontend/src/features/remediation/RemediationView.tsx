"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Banner from "@/components/Banner";
import Badge from "@/components/kit/Badge";
import Markdown from "@/components/Markdown";
import MathText from "@/components/MathText";
import { BTN_OUTLINE, BTN_PRIMARY, CARD, FOCUS } from "@/components/ui";
import GradientLab from "@/features/simulation/GradientLab";
import ProbabilityLab from "@/features/simulation/ProbabilityLab";
import { ESTIMATE_NOTE } from "@/features/diagnosis/ConclusionView";
import { advance, getRemediation } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { Remediation } from "@/lib/api/types";
import { causeInfo, isKnownCause } from "@/lib/labels";
import { parseLesson, type LessonBlock } from "./lesson";
import StepCards from "./StepCards";

export const ASSISTED_BANNER = "Assisted practice — does not count toward mastery";

/** Joins neighbouring text blocks so a lesson intro reads as one card. */
function groupText(blocks: LessonBlock[]): LessonBlock[] {
  const out: LessonBlock[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.kind === "text" && last?.kind === "text") out[out.length - 1] = { kind: "text", md: `${last.md}\n\n${b.md}` };
    else out.push(b);
  }
  return out;
}

function Block({ block }: { block: LessonBlock }) {
  switch (block.kind) {
    case "text":
      return (
        <div className={CARD}>
          <Markdown>{block.md}</Markdown>
        </div>
      );
    case "formula":
      return (
        <code className="block break-words rounded-xl bg-slate-900 px-4 py-3 font-mono text-lg text-white">
          <MathText>{block.formula}</MathText>
        </code>
      );
    case "example":
      return (
        <section aria-labelledby="example-heading" className="space-y-3">
          <h3 id="example-heading" className="text-lg font-semibold">
            Worked example
          </h3>
          <StepCards steps={block.steps} label="Worked example steps" />
        </section>
      );
    case "steps":
      return <StepCards steps={block.steps} label="Steps" />;
  }
}

/** Gradient descent causes where moving a point on the curve helps: the sign of the slope and the update direction. */
export const LAB_CAUSES = new Set(["UPDATE_DIRECTION", "DERIV_ERROR"]);
/** Probability causes where seeing the reduced sample space helps. */
export const PROBABILITY_LAB_CAUSES = new Set(["CONDITIONAL_REVERSED", "WRONG_SAMPLE_SPACE"]);

type LabKind = "gradient" | "probability";
const LAB: Record<LabKind, { button: string; href: string; line: string }> = {
  gradient: {
    button: "Try it yourself in the lab",
    href: "/lab",
    line: "Step a point along the curve and compare subtracting the gradient with adding it.",
  },
  probability: {
    button: "Try it yourself in the probability lab",
    href: "/probability-lab",
    line: "Change the counts in a table and see which outcomes P(A | B) divides by.",
  },
};

function LabOffer({ kind }: { kind: LabKind }) {
  const lab = LAB[kind];
  const [open, setOpen] = useState(false);
  return (
    <div role="group" aria-label="Lab: assisted practice" className="space-y-3 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50/50 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="m-0 font-semibold">See it move</p>
        <Badge tone="brand">Assisted practice, does not count as mastery</Badge>
      </div>
      <p className="m-0 text-slate-800">{lab.line}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="fix-lab"
          onClick={() => setOpen((o) => !o)}
          className={BTN_OUTLINE}
        >
          {lab.button}
        </button>
        <Link href={lab.href} target="_blank" rel="noopener" className={`inline-flex min-h-11 items-center text-blue-800 underline ${FOCUS}`}>
          Open the lab on its own page<span className="sr-only"> (opens in a new tab)</span>
        </Link>
      </div>
      <div id="fix-lab" hidden={!open}>
        {open ? kind === "gradient" ? <GradientLab titleAs="h3" /> : <ProbabilityLab titleAs="h3" /> : null}
      </div>
    </div>
  );
}
export default function RemediationView({ sessionId, onAdvanced }: { sessionId: string; onAdvanced: () => void }) {
  const [rem, setRem] = useState<Remediation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    getRemediation(sessionId, ctrl.signal)
      .then(setRem)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(messageOf(err, "Could not load the lesson. Try again."));
      });
    return () => ctrl.abort();
  }, [sessionId]);
  async function onContinue() {
    setBusy(true);
    setError(null);
    try {
      await advance(sessionId, "remediation_viewed");
      onAdvanced();
    } catch (err) {
      setError(messageOf(err, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  }
  const code = rem?.hypothesis_codes.find(isKnownCause);
  const cause = code ? causeInfo(code) : null;
  const note = rem?.assisted_note && !/does not count toward mastery/i.test(rem.assisted_note) ? rem.assisted_note : null;
  return (
    <section aria-labelledby="fix-heading" className="space-y-5">
      <h2 id="fix-heading" className="text-xl font-semibold">
        Fix it: a short lesson
      </h2>
      <div aria-live="polite" className="space-y-3 empty:hidden">
        {!rem && !error ? <p>Loading the lesson.</p> : null}
        {error ? <p role="alert" className="font-medium text-red-900">{error}</p> : null}
      </div>
      {rem ? (
        <>
          {cause ? (
            <div className="space-y-1 rounded-xl border-2 border-blue-800 bg-blue-50 p-4">
              <p className="m-0 text-lg font-semibold text-blue-950">
                Your answers suggest: <strong>{cause.label}</strong>
              </p>
              {cause.plain ? <p className="m-0 text-slate-800">{cause.plain}</p> : null}
              <p className="m-0 text-sm text-slate-700">{ESTIMATE_NOTE}</p>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Banner variant="info">{ASSISTED_BANNER}</Banner>
            {rem.ai_generated ? (
              <p className="m-0 inline-block rounded border-2 border-slate-700 px-2 py-1 text-sm font-semibold">
                AI-generated
              </p>
            ) : null}
          </div>
          {note ? <p>{note}</p> : null}
          <p className="m-0 text-sm text-slate-700">Next: assisted practice, then an independent check with no hints. Only the independent check can show a skill.</p>
          <div className="space-y-4">
            {groupText(parseLesson(rem.lesson_md)).map((b, i) => (
              <Block key={i} block={b} />
            ))}
          </div>
          {rem.hypothesis_codes.some((c) => LAB_CAUSES.has(c)) ? (
            <LabOffer kind="gradient" />
          ) : rem.hypothesis_codes.some((c) => PROBABILITY_LAB_CAUSES.has(c)) ? (
            <LabOffer kind="probability" />
          ) : null}
          <button type="button" disabled={busy} onClick={() => void onContinue()} className={BTN_PRIMARY}>
            Continue to practice
          </button>
        </>
      ) : null}
    </section>
  );
}