"use client";

import "@xyflow/react/dist/style.css";
import { MarkerType, ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import type { Edge } from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";
import Badge from "@/components/kit/Badge";
import Button from "@/components/kit/Button";
import type { ConceptMapping, Graph, GraphNode, MappingStatus } from "@/lib/api/types";
import ConceptPanel from "./ConceptPanel";
import { ConceptNode, evidenceText } from "./ConceptNode";
import type { ConceptFlowNode } from "./ConceptNode";
import { LOW_EVIDENCE_TEXT, MASTERY_RULE_TEXT } from "@/lib/labels";
import { mappingInfo, mappingStatus } from "@/lib/mapping";
import { canvasHeight, layoutByLayer } from "./layout";
import { BUTTON, MAPPING_TONE, MASTERY, MASTERY_TONE } from "./mastery";

const nodeTypes = { concept: ConceptNode };
const FIT = { minZoom: 0.8, maxZoom: 1.1, padding: 0.15 };
const STATUSES: MappingStatus[] = ["supported", "ambiguous", "unsupported"];

function ZoomButtons() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Map zoom">
      <Button variant="secondary" onClick={() => void zoomIn()}>
        Zoom in
      </Button>
      <Button variant="secondary" onClick={() => void zoomOut()}>
        Zoom out
      </Button>
      <Button variant="secondary" onClick={() => void fitView(FIT)}>
        Fit
      </Button>
    </div>
  );
}

function MapView({ graph, selectedId, onOpen }: { graph: Graph; selectedId: string | null; onOpen: (n: GraphNode) => void }) {
  const nodes = useMemo<ConceptFlowNode[]>(
    () =>
      layoutByLayer(graph.nodes).map(({ n, x, y }) => ({
        id: n.id,
        type: "concept",
        position: { x, y },
        data: { node: n, selected: n.id === selectedId },
      })),
    [graph.nodes, selectedId],
  );
  /** Edges are exactly the API's prerequisite edges, drawn from prerequisite to dependent. */
  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        markerEnd: { type: MarkerType.ArrowClosed, color: "#475569", width: 18, height: 18 },
      })),
    [graph.edges],
  );
  const rows = new Set(graph.nodes.map((n) => n.layer)).size;
  return (
    <ReactFlowProvider>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ZoomButtons />
          <p className="m-0 text-sm text-slate-700">
            Arrows point from a prerequisite to the concept that builds on it. Select a concept for details.
          </p>
        </div>
        <div
          style={{ height: canvasHeight(rows) }}
          className="w-full overflow-hidden rounded-xl border border-slate-400 bg-white bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px]"
          aria-label="Concept map"
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            const el = e.target instanceof Element ? e.target.closest(".react-flow__node") : null;
            const found = el ? graph.nodes.find((n) => n.id === el.getAttribute("data-id")) : undefined;
            if (!found) return;
            e.preventDefault();
            onOpen(found);
          }}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            edgesFocusable={false}
            fitView
            fitViewOptions={FIT}
            minZoom={0.5}
            panOnScroll
            preventScrolling={false}
            proOptions={{ hideAttribution: false }}
            onNodeClick={(_, node) => {
              const found = graph.nodes.find((n) => n.id === node.id);
              if (found) onOpen(found);
            }}
          />
        </div>
      </div>
    </ReactFlowProvider>
  );
}

function ListView({
  graph,
  selectedId,
  onOpen,
}: {
  graph: Graph;
  selectedId: string | null;
  onOpen: (n: GraphNode) => void;
}) {
  const sorted = useMemo(
    () => [...graph.nodes].sort((a, b) => a.layer - b.layer || a.name.localeCompare(b.name)),
    [graph.nodes],
  );
  /** concept id -> names of the concepts it builds on, taken from the real edges. */
  const buildsOn = useMemo(() => {
    const names = new Map(graph.nodes.map((n) => [n.id, n.name]));
    const map = new Map<string, string[]>();
    for (const e of graph.edges) {
      const from = names.get(e.source);
      if (from) map.set(e.target, [...(map.get(e.target) ?? []), from]);
    }
    return map;
  }, [graph.nodes, graph.edges]);
  return (
    <ol className="m-0 list-none space-y-2 p-0">
      {sorted.map((n) => {
        const m = MASTERY[n.mastery_state];
        const status = mappingStatus(n);
        const info = mappingInfo(status);
        const selected = n.id === selectedId;
        const prereq = buildsOn.get(n.id);
        return (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => onOpen(n)}
              {...(selected ? { "aria-current": "true" as const } : {})}
              className={`min-h-11 w-full rounded-xl border-2 bg-white p-3 text-left shadow-card transition-colors hover:bg-brand-50 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${
                selected ? "border-brand-700 bg-brand-50" : "border-slate-400"
              }`}
            >
              <span className="block break-words font-semibold text-slate-900">{n.name}</span>
              <span className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                <Badge tone={MASTERY_TONE[n.mastery_state]} icon={m.icon}>
                  {m.label}
                </Badge>
                <span className="text-slate-700">{evidenceText(n.observations)}</span>
                {!n.sourced ? <Badge tone="uncertain">Unsourced</Badge> : null}
                {selected ? <Badge tone="brand">Selected</Badge> : null}
              </span>
              <span className="mt-1 block text-sm text-slate-800">
                <Badge tone={MAPPING_TONE[status]}>{info.badge}</Badge> {info.reason}
              </span>
            </button>
            {prereq ? <p className="m-0 px-3 pt-1 text-sm text-slate-800">Builds on: {prereq.join(", ")}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}

type Tab = "map" | "list";
const TABS: Tab[] = ["map", "list"];

interface GraphViewProps {
  graph: Graph;
  sessionId: string;
  /** Called after the learner confirms a concept mapping, so the parent can reload the graph. */
  onMappingChanged?: (conceptId: string, mapping: ConceptMapping) => void;
}

export default function GraphView({ graph, sessionId, onMappingChanged }: GraphViewProps) {
  const [tab, setTab] = useState<Tab>("list");
  const chosen = useRef(false);
  const [open, setOpen] = useState<{ node: GraphNode; opener: HTMLElement | null } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ map: null, list: null });
  const counts = useMemo(() => {
    const c: Record<MappingStatus, number> = { supported: 0, ambiguous: 0, unsupported: 0 };
    for (const n of graph.nodes) c[mappingStatus(n)] += 1;
    return c;
  }, [graph.nodes]);

  useEffect(() => {
    if (chosen.current || typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    if (window.matchMedia("(min-width: 768px)").matches) setTab("map");
  }, []);

  function select(t: Tab) {
    chosen.current = true;
    setTab(t);
    tabRefs.current[t]?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const i = TABS.indexOf(tab);
    if (e.key === "ArrowRight") select(TABS[(i + 1) % TABS.length] as Tab);
    else if (e.key === "ArrowLeft") select(TABS[(i + TABS.length - 1) % TABS.length] as Tab);
    else if (e.key === "Home") select("map");
    else if (e.key === "End") select("list");
    else return;
    e.preventDefault();
  }

  function openNode(n: GraphNode) {
    const active = document.activeElement;
    setSelectedId(n.id);
    setOpen({ node: n, opener: active instanceof HTMLElement ? active : null });
  }

  if (graph.nodes.length === 0) return <p>No concepts were found in this material.</p>;

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Concepts by diagnosis support" className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <Badge key={s} tone={MAPPING_TONE[s]}>
            <span className="font-bold">{counts[s]}</span> {mappingInfo(s).badge}
          </Badge>
        ))}
      </div>
      <details className="rounded-xl border border-slate-300 bg-white p-2">
        <summary className="min-h-11 cursor-pointer py-2 font-semibold">Legend: what the mastery labels mean</summary>
        <div className="space-y-1 text-sm">
          <p className="m-0">{`${MASTERY.not_assessed.icon} Not assessed: no answers yet.`}</p>
          <p className="m-0">{`${MASTERY.struggling.icon} Struggling: mostly incorrect answers so far.`}</p>
          <p className="m-0">{`${MASTERY.developing.icon} Developing: some correct answers, not enough evidence to call it secure.`}</p>
          <p className="m-0">{`${MASTERY.secure.icon} ${MASTERY_RULE_TEXT}`}</p>
          <p className="m-0">{LOW_EVIDENCE_TEXT}</p>
        </div>
      </details>
      <div role="tablist" aria-label="Concept graph views" onKeyDown={onKeyDown} className="flex gap-2">
        {TABS.map((t) => (
          <button
            key={t}
            ref={(el) => {
              tabRefs.current[t] = el;
            }}
            id={`tab-${t}`}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls={`tabpanel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            onClick={() => select(t)}
            className={`${BUTTON} border-2 ${
              tab === t ? "border-brand-700 bg-brand-700 text-white" : "border-slate-500 bg-white text-slate-900 hover:bg-brand-50"
            }`}
          >
            {t === "map" ? "Map" : "List"}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "map" ? (
          <MapView graph={graph} selectedId={selectedId} onOpen={openNode} />
        ) : (
          <ListView graph={graph} selectedId={selectedId} onOpen={openNode} />
        )}
      </div>
      {open ? (
        <ConceptPanel
          sessionId={sessionId}
          node={open.node}
          returnFocusTo={open.opener}
          {...(onMappingChanged ? { onMappingChanged } : {})}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}
