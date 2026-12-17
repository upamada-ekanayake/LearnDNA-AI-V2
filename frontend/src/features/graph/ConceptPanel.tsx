"use client";

import { useEffect, useRef, useState } from "react";
import { confirmMapping, getConcept } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { ConceptDetail, ConceptMapping, GraphNode } from "@/lib/api/types";
import { catalogName, mappingBadge, mappingInfo, mappingStatus } from "@/lib/mapping";
import Badge from "@/components/kit/Badge";
import { BUTTON, MAPPING_TONE, MASTERY } from "./mastery";

interface Props {
  sessionId: string;
  node: GraphNode;
  onClose: () => void;
  returnFocusTo: HTMLElement | null;
  onMappingChanged?: (conceptId: string, mapping: ConceptMapping) => void;
}

function MappingSection({
  sessionId,
  conceptId,
  mapping,
  onConfirmed,
}: {
  sessionId: string;
  conceptId: string;
  mapping: ConceptMapping;
  onConfirmed: (m: ConceptMapping) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const info = mappingInfo(mapping.status);
  const badge = mappingBadge(mapping);
  async function confirm(catalogId: string) {
    setBusy(catalogId);
    setError(null);
    setStatus(null);
    try {
      const updated = await confirmMapping(sessionId, conceptId, catalogId);
      onConfirmed(updated);
      setStatus(`Saved. ${mappingBadge(updated)}.`);
    } catch (err) {
      setError(messageOf(err, "Could not save your confirmation. Try again."));
    } finally {
      setBusy(null);
    }
  }
  return (
    <section aria-label="Diagnosis support" className="mt-4 space-y-2">
      <h4 className="font-semibold">Diagnosis support</h4>
      <p className="m-0">
        <Badge tone={MAPPING_TONE[mapping.confirmed && mapping.status === "ambiguous" ? "supported" : mapping.status]}>{badge}</Badge>
      </p>
      {mapping.reasons.length > 0 ? (
        <ul className="m-0 list-disc space-y-1 pl-5 text-slate-800">
          {mapping.reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-slate-800">{info.reason}</p>
      )}
      {mapping.evidence.length > 0 ? (
        <div className="space-y-1">
          <p className="m-0 text-sm font-semibold">Verified excerpts used for this match</p>
          <ul className="space-y-2">
            {mapping.evidence.map((r, i) => (
              <li key={i} className="border-l-4 border-slate-600 pl-3">
                <p className="m-0">{r.quote}</p>
                {r.page != null ? <p className="m-0 text-sm text-slate-800">Page {r.page}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {mapping.status === "ambiguous" && !mapping.confirmed && mapping.candidates.length > 0 ? (
        <div className="flex flex-col gap-2">
          {mapping.candidates.map((c) => (
            <button
              key={c.catalog_id}
              type="button"
              disabled={busy !== null}
              onClick={() => void confirm(c.catalog_id)}
              className={`${BUTTON} border-2 border-brand-700 text-brand-800 hover:bg-brand-50`}
            >
              {`Confirm this is ${catalogName(c.catalog_id)}`}
            </button>
          ))}
        </div>
      ) : null}
      <div aria-live="polite">
        {status ? <p className="m-0">{status}</p> : null}
        {error ? (
          <p role="alert" className="m-0 font-medium text-red-900">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export default function ConceptPanel({ sessionId, node, onClose, returnFocusTo, onMappingChanged }: Props) {
  const [detail, setDetail] = useState<ConceptDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnRef = useRef(returnFocusTo);

  useEffect(() => {
    closeRef.current?.focus();
    const target = returnRef.current;
    return () => target?.focus();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    setDetail(null);
    setError(null);
    getConcept(sessionId, node.id, ctrl.signal)
      .then(setDetail)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(messageOf(err, "Could not load this concept. Try again."));
      });
    return () => ctrl.abort();
  }, [sessionId, node.id]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
      (el) => !el.hasAttribute("disabled"),
    );
    if (items.length === 0) return;
    const first = items[0] as HTMLElement;
    const last = items[items.length - 1] as HTMLElement;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !panelRef.current?.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !panelRef.current?.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }

  const m = MASTERY[node.mastery_state];
  const sourced = detail ? detail.sourced : node.sourced;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="concept-panel-title"
      onKeyDown={onKeyDown}
      className="fixed inset-x-0 bottom-0 z-30 max-h-[80vh] overflow-y-auto rounded-t-2xl border border-slate-300 bg-white p-4 shadow-overlay motion-safe:animate-pop-in md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-96 md:rounded-none md:rounded-l-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 id="concept-panel-title" className="min-w-0 break-words text-lg font-bold">
          {node.name}
        </h3>
        <button ref={closeRef} type="button" onClick={onClose} className={`${BUTTON} shrink-0 whitespace-nowrap border-2 border-slate-500 hover:bg-slate-50`}>
          Close
        </button>
      </div>

      <p className="mt-2 text-slate-800">{detail?.definition ?? node.definition}</p>
      {!sourced ? (
        <p className="mt-2 inline-block rounded border-2 border-amber-800 px-2 py-1 text-sm font-semibold text-amber-900">
          Unsourced (added by the app)
        </p>
      ) : null}

      {detail?.mapping ? (
        <MappingSection
          sessionId={sessionId}
          conceptId={node.id}
          mapping={detail.mapping}
          onConfirmed={(m) => {
            setDetail((d) => (d ? { ...d, mapping: m } : d));
            onMappingChanged?.(node.id, m);
          }}
        />
      ) : (
        <p className="mt-4">
          <Badge tone={MAPPING_TONE[mappingStatus(node)]}>{mappingInfo(mappingStatus(node)).badge}</Badge>
        </p>
      )}
      <section aria-label="Mastery" className="mt-4">
        <h4 className="font-semibold">Mastery</h4>
        <p>
          <span aria-hidden="true">{m.icon} </span>
          {m.label}
        </p>
        <p className="text-sm text-slate-800">
          {node.observations} {node.observations === 1 ? "observation" : "observations"}
          {node.observations < 2 ? " · low evidence" : ""}
        </p>
      </section>

      <div aria-live="polite" className="mt-4 space-y-4">
        {error ? <p role="alert">{error}</p> : null}
        {!detail && !error ? <p>Loading details.</p> : null}
        {detail ? (
          <>
            <section aria-label="Quotes from your material">
              <h4 className="font-semibold">Quotes from your material</h4>
              {detail.source_refs.length === 0 ? (
                <p className="text-slate-800">No verified quotes for this concept.</p>
              ) : (
                <ul className="space-y-2">
                  {detail.source_refs.map((r, i) => (
                    <li key={i} className="border-l-4 border-slate-600 pl-3">
                      <p>{r.quote}</p>
                      {r.page != null ? <p className="text-sm text-slate-800">Page {r.page}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-label="Prerequisites">
              <h4 className="font-semibold">Prerequisites</h4>
              {detail.prerequisites.length === 0 ? (
                <p>None.</p>
              ) : (
                <ul className="list-disc pl-5">
                  {detail.prerequisites.map((p) => (
                    <li key={p.id}>{p.name}</li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-label="Leads to">
              <h4 className="font-semibold">Leads to</h4>
              {detail.dependents.length === 0 ? (
                <p>None.</p>
              ) : (
                <ul className="list-disc pl-5">
                  {detail.dependents.map((p) => (
                    <li key={p.id}>{p.name}</li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
