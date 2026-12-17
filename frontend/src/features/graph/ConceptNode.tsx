import { Handle, Position } from "@xyflow/react";
import type { Node, NodeProps } from "@xyflow/react";
import Badge from "@/components/kit/Badge";
import type { GraphNode } from "@/lib/api/types";
import { mappingInfo, mappingStatus } from "@/lib/mapping";
import { MAPPING_TONE, MASTERY, MASTERY_TONE } from "./mastery";
import { NODE_H, NODE_W } from "./layout";

export type ConceptData = { node: GraphNode; selected: boolean };
export type ConceptFlowNode = Node<ConceptData, "concept">;

export function evidenceText(observations: number): string {
  if (observations <= 0) return "No observations yet";
  return `${observations} ${observations === 1 ? "observation" : "observations"}`;
}

/** The card drawn for one concept. Only real fields are shown; nothing here is estimated. */
export function ConceptCard({ node, selected }: { node: GraphNode; selected: boolean }) {
  const m = MASTERY[node.mastery_state];
  const status = mappingStatus(node);
  return (
    <div
      style={{ width: NODE_W, minHeight: NODE_H }}
      className={`box-border space-y-1 rounded-xl border-2 bg-white px-3 py-2 text-sm leading-tight shadow-card transition-shadow ${
        selected ? "border-brand-700 shadow-raised ring-2 ring-brand-300" : "border-slate-400"
      }`}
    >
      <p className="m-0 break-words text-base font-bold leading-snug text-slate-900">{node.name}</p>
      <p className="m-0 flex flex-wrap items-center gap-x-2 text-slate-800">
        <Badge tone={MASTERY_TONE[node.mastery_state]} icon={m.icon}>
          {m.label}
        </Badge>
        <span className="text-xs text-slate-700">{evidenceText(node.observations)}</span>
      </p>
      <p className="m-0 flex flex-wrap gap-1">
        <Badge tone={MAPPING_TONE[status]}>{mappingInfo(status).badge}</Badge>
        {!node.sourced ? <Badge tone="uncertain">Unsourced</Badge> : null}
        {selected ? <Badge tone="brand">Selected</Badge> : null}
      </p>
    </div>
  );
}

/** React Flow node wrapper: the card plus the connection handles for prerequisite arrows. */
export function ConceptNode({ data }: NodeProps<ConceptFlowNode>) {
  return (
    <>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <ConceptCard node={data.node} selected={data.selected} />
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </>
  );
}
