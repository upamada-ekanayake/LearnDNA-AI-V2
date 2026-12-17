import type { Graph, GraphNode, MappingStatus, NodeMapping } from "@/lib/api/types";

export const UNSUPPORTED_BASELINE_TEXT =
  "We can show you what your material says about this concept, but we cannot check your understanding of it yet.";

export const AMBIGUOUS_BASELINE_TEXT =
  "This concept could match more than one built-in topic. Open it in the concept list above and confirm which topic it is to get a diagnosis.";

const INFO: Record<MappingStatus, { badge: string; reason: string; group: string }> = {
  supported: {
    badge: "Diagnosis available",
    reason: "Matches a built-in topic that the app can check.",
    group: "Diagnosis available",
  },
  ambiguous: {
    badge: "Needs your confirmation",
    reason: "Could match a built-in topic. Confirm it to get a diagnosis.",
    group: "Needs your confirmation",
  },
  unsupported: {
    badge: "Source-based learning only",
    reason: "No built-in check for this topic yet. You can still read what your material says.",
    group: "Source-based learning only",
  },
};

export function mappingStatus(node: GraphNode): MappingStatus {
  const m = node.mapping;
  if (m?.status === "ambiguous" && m.confirmed) return "supported";
  return m?.status ?? (node.supported ? "supported" : "unsupported");
}

/** Overlays confirmed mappings (by concept id) on a graph, so every view agrees without waiting for a reload. */
export function applyConfirmedMapping(graph: Graph, confirmed: Record<string, NodeMapping>): Graph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      const m = confirmed[n.id];
      if (!m?.confirmed) return n;
      return { ...n, mapping: { status: m.status, confirmed: true, catalog_id: m.catalog_id, confidence: m.confidence } };
    }),
  };
}

export function mappingInfo(status: MappingStatus | undefined) {
  return (status && INFO[status]) || INFO.unsupported;
}

/** Badge text for a mapping. A confirmed ambiguous mapping can be diagnosed, so it reads as available. */
export function mappingBadge(mapping: { status?: MappingStatus; confirmed?: boolean } | undefined): string {
  if (mapping?.status === "ambiguous" && mapping.confirmed) return INFO.supported.badge;
  return mappingInfo(mapping?.status).badge;
}

/** Plain name of a catalog topic for buttons such as "Confirm this is gradient descent". */
export function catalogName(catalogId: string): string {
  const id = catalogId.toLowerCase();
  if (id.includes("gradient")) return "gradient descent";
  if (id.includes("prob")) return "conditional probability";
  return id.replace(/_/g, " ");
}

const ORDER: MappingStatus[] = ["supported", "ambiguous", "unsupported"];

export function groupForSelect(nodes: GraphNode[]): Array<{ status: MappingStatus; label: string; nodes: GraphNode[] }> {
  return ORDER.map((status) => ({
    status,
    label: INFO[status].group,
    nodes: nodes.filter((n) => mappingStatus(n) === status),
  })).filter((g) => g.nodes.length > 0);
}
