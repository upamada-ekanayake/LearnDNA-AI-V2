"""Pure knowledge-graph functions. Edge direction: prerequisite -> dependent."""
from __future__ import annotations

from typing import Any, Mapping, Sequence

import networkx as nx

MIN_CONCEPTS = 4
MAX_CONCEPTS = 30
LAYER_WIDTH = 260
ROW_HEIGHT = 120

Concept = Mapping[str, Any]


class GraphRangeError(ValueError):
    """The concept count is outside 4..30."""


def reject_if_out_of_range(concepts: Sequence[Concept]) -> None:
    if not MIN_CONCEPTS <= len(concepts) <= MAX_CONCEPTS:
        raise GraphRangeError(f"expected {MIN_CONCEPTS}-{MAX_CONCEPTS} concepts, got {len(concepts)}")


def drop_invalid_prerequisites(
    concepts: Sequence[Concept],
) -> tuple[list[dict[str, Any]], list[tuple[str, str]]]:
    """Remove unknown prerequisite ids and self loops. Returns (cleaned, dropped (concept, prereq))."""
    known = {c["id"] for c in concepts}
    cleaned: list[dict[str, Any]] = []
    dropped: list[tuple[str, str]] = []
    for c in concepts:
        keep: list[str] = []
        for pid in c.get("prerequisite_ids", []):
            if pid == c["id"] or pid not in known:
                dropped.append((c["id"], pid))
            elif pid not in keep:
                keep.append(pid)
        item = dict(c)
        item["prerequisite_ids"] = keep
        cleaned.append(item)
    return cleaned, dropped


def build_graph(concepts: Sequence[Concept]) -> nx.DiGraph:
    ids = [c["id"] for c in concepts]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate concept ids")
    cleaned, _ = drop_invalid_prerequisites(concepts)
    graph = nx.DiGraph()
    for c in cleaned:
        graph.add_node(
            c["id"], name=c.get("name", ""), definition=c.get("definition", ""), sourced=bool(c.get("sourced", False))
        )
    for c in cleaned:
        weights = c.get("prerequisite_weights") or {}
        for pid in c["prerequisite_ids"]:
            graph.add_edge(pid, c["id"], weight=float(weights.get(pid, 1.0)))
    return graph


def break_cycles(graph: nx.DiGraph) -> list[tuple[str, str, float]]:
    """Remove the lowest-weight edge of a cycle until acyclic. Returns removed (u, v, weight)."""
    removed: list[tuple[str, str, float]] = []
    while True:
        try:
            cycle = nx.find_cycle(graph)
        except nx.NetworkXNoCycle:
            return removed
        u, v = min(((a, b) for a, b, *_ in cycle), key=lambda e: (graph.edges[e]["weight"], e))
        weight = graph.edges[u, v]["weight"]
        graph.remove_edge(u, v)
        removed.append((u, v, weight))


def assign_layers(graph: nx.DiGraph) -> dict[str, int]:
    """Layer = longest path from any root. Stores it as node attribute `layer`."""
    layers: dict[str, int] = {}
    for node in nx.topological_sort(graph):  # raises NetworkXUnfeasible on a cycle
        preds = list(graph.predecessors(node))
        layers[node] = 1 + max(layers[p] for p in preds) if preds else 0
    nx.set_node_attributes(graph, layers, "layer")
    return layers


def export_nodes_edges(
    graph: nx.DiGraph, node_extra: Mapping[str, Mapping[str, Any]] | None = None
) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """Nodes with x = layer * 260 and y = stable index within the layer * 120."""
    extra = node_extra or {}
    row_in_layer: dict[int, int] = {}
    nodes: list[dict[str, Any]] = []
    for node_id, attrs in graph.nodes(data=True):
        layer = attrs["layer"]
        row = row_in_layer.get(layer, 0)
        row_in_layer[layer] = row + 1
        item = {"id": node_id, **attrs, "x": layer * LAYER_WIDTH, "y": row * ROW_HEIGHT}
        item.update(extra.get(node_id, {}))
        nodes.append(item)
    edges = [{"source": u, "target": v} for u, v in graph.edges]
    return nodes, edges
