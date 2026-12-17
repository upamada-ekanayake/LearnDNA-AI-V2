"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Banner from "@/components/Banner";
import Button from "@/components/kit/Button";
import Spinner from "@/components/Spinner";
import StepHeader from "@/components/StepHeader";
import { ApiError, deleteSession, getGraph, getSession } from "@/lib/api/client";
import { onUnauthorized } from "@/lib/api/unauthorized";
import SolveView from "@/features/assess/SolveView";
import BaselineForm from "@/features/baseline/BaselineForm";
import DiagnosisStage from "@/features/diagnosis/DiagnosisStage";
import GraphView from "@/features/graph/GraphView";
import ProgressView from "@/features/profile/ProgressView";
import PracticeView from "@/features/remediation/PracticeView";
import RemediationView from "@/features/remediation/RemediationView";
import TransferView from "@/features/transfer/TransferView";
import TeachingGate from "@/features/teach/TeachingGate";
import { applyConfirmedMapping } from "@/lib/mapping";
import type { Graph, NodeMapping, Session } from "@/lib/api/types";
import { clearToken, getToken } from "@/lib/session-store";
import SessionSettings from "./SessionSettings";

const STATE_STEP: Record<string, number> = {
  CREATED: 1,
  MATERIAL_READY: 1,
  GRAPH_READY: 2,
  PROFILED: 4,
  TEACHING: 4,
  ASSESSING: 5,
  HYPOTHESIZING: 6,
  PROBING: 6,
  CONCLUDED: 7,
  INCONCLUSIVE: 7,
  REMEDIATING: 7,
  PRACTICING: 7,
  TRANSFER: 8,
  PROFILE_UPDATED: 9,
  COMPLETE: 9,
  FINISHED: 9,
};

export default function SessionDriver({ sessionId, embedded = false }: { sessionId: string; embedded?: boolean }) {
  const Wrap: "div" | "main" = embedded ? "div" : "main";
  const router = useRouter();
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  /** The version whose session data is on screen. Child views key on this, so they do not refetch against stale state. */
  const [shown, setShown] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  /** Step reported by the baseline form while the map page is shown (2 choosing, 3 about you, 4 lesson gate). */
  const [baselineStep, setBaselineStep] = useState<number | null>(null);
  /** Mappings the learner confirmed this visit, applied to every graph load so all views agree. */
  const confirmedRef = useRef<Record<string, NodeMapping>>({});
  const onMappingChanged = (conceptId: string, mapping: NodeMapping) => {
    confirmedRef.current = { ...confirmedRef.current, [conceptId]: mapping };
    setGraph((g) => (g ? applyConfirmedMapping(g, confirmedRef.current) : g));
    refresh();
  };

  /** A 401 for this session (for example after a server restart) ends on the friendly page below. */
  useEffect(() => onUnauthorized((id) => id === sessionId && refresh()), [sessionId]);
  useEffect(() => {
    if (!getToken(sessionId)) {
      setHasToken(false);
      setLoading(false);
      return;
    }
    setHasToken(true);
    const ctrl = new AbortController();
    (async () => {
      try {
        const s = await getSession(sessionId, ctrl.signal);
        const g = s.state === "GRAPH_READY" ? await getGraph(sessionId, ctrl.signal) : null;
        setSession(s);
        setGraph(g ? applyConfirmedMapping(g, confirmedRef.current) : g);
        setShown(version);
        setError(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof ApiError && err.code === "unauthorized") setHasToken(false);
        else setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, [sessionId, version]);

  /** Deletes the session. Returns false when it failed, so the settings dialog closes and the error below is visible. */
  async function confirmDelete(): Promise<boolean> {
    setError(null);
    try {
      await deleteSession(sessionId);
    } catch (err) {
      if (!(err instanceof ApiError && (err.code === "unauthorized" || err.code === "not_found"))) {
        setError(err instanceof ApiError ? err.message : "Could not delete the session. Try again.");
        return false;
      }
    }
    clearToken(sessionId);
    router.push("/");
    return true;
  }

  if (hasToken === false) {
    return (
      <Wrap id={embedded ? undefined : "main-content"} className="mx-auto max-w-3xl space-y-4 px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-bold">Session not available</h1>
        <p role="status">
          This session was not found in this browser tab, or it has expired. Start again to create a new one.
        </p>
        <Button href="/">Back to the start</Button>
      </Wrap>
    );
  }

  const step = session ? (session.state === "GRAPH_READY" && baselineStep ? baselineStep : (STATE_STEP[session.state] ?? 1)) : 1;

  return (
    <Wrap id={embedded ? undefined : "main-content"} className={embedded ? "space-y-6" : "mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8"}>
      {embedded ? null : <StepHeader current={step} />}
      {session && !embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p
            data-testid="mode-chip"
            className="m-0 inline-block rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-sm font-medium text-brand-900"
          >
            {session.llm_mode === "model"
              ? "AI model mode. Material text is sent to the model provider, which may keep and review it. Do not enter personal or confidential material."
              : "Built-in only mode. No text leaves this app."}
          </p>
          <SessionSettings onDelete={confirmDelete} />
        </div>
      ) : null}
      <div aria-live="polite" className="space-y-3">
        {loading ? (
          <p className="flex items-center gap-3">
            <Spinner />
            <span>Loading your session.</span>
          </p>
        ) : null}
        {error ? (
          <div className="space-y-3">
            <Banner variant="error">{error}</Banner>
            <div className="flex flex-wrap gap-3">
              <Button onClick={refresh}>Try again</Button>
              <Button href="/" variant="secondary">
                Back to the start
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {session?.state === "GRAPH_READY" ? (
        <>
          <section aria-labelledby="concepts-heading" className="space-y-3">
            <h2 id="concepts-heading" className="text-xl font-semibold">
              Concepts in your material
            </h2>
            {graph ? <GraphView graph={graph} sessionId={sessionId} onMappingChanged={onMappingChanged} /> : <p>Loading concepts.</p>}
          </section>
          {graph && graph.nodes.length > 0 ? (
            <BaselineForm sessionId={sessionId} graph={graph} onAdvanced={() => setVersion((v) => v + 1)} onStepChange={setBaselineStep} />
          ) : null}
        </>
      ) : session?.state === "PROFILED" || session?.state === "TEACHING" ? (
        <TeachingGate sessionId={sessionId} catalogId={session.catalog_id ?? null} onAdvanced={() => setVersion((v) => v + 1)} />
      ) : session?.state === "ASSESSING" ? (
        <SolveView key={`solve-${shown}`} sessionId={sessionId} onNext={refresh} />
      ) : session?.state === "HYPOTHESIZING" || session?.state === "PROBING" ? (
        <DiagnosisStage sessionId={sessionId} mode="probing" version={shown} onChanged={refresh} onNext={refresh} />
      ) : session?.state === "CONCLUDED" || session?.state === "INCONCLUSIVE" ? (
        <DiagnosisStage sessionId={sessionId} mode="concluded" version={shown} onChanged={refresh} onNext={refresh} />
      ) : session?.state === "REMEDIATING" ? (
        <RemediationView sessionId={sessionId} onAdvanced={refresh} />
      ) : session?.state === "PRACTICING" ? (
        <PracticeView sessionId={sessionId} onAdvanced={refresh} />
      ) : session?.state === "TRANSFER" ? (
        <TransferView sessionId={sessionId} onAdvanced={refresh} />
      ) : session?.state === "PROFILE_UPDATED" || session?.state === "COMPLETE" ? (
        <ProgressView sessionId={sessionId} state={session.state} onAdvanced={refresh} />
      ) : session ? (
        <section aria-labelledby="state-heading">
          <h2 id="state-heading" className="text-xl font-semibold">
            This step is being built
          </h2>
          <p className="mt-2 text-slate-800">The next part of the guided flow is not available yet.</p>
        </section>
      ) : null}
    </Wrap>
  );
}
