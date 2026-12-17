"""Knowledge graph and concept detail endpoints."""
from __future__ import annotations

from typing import Any, Optional

import networkx as nx
from fastapi import APIRouter, Depends, Request

from app.api.deps import get_path_session
from app.api.errors import error_response
from app.domain.bkt import mastery_state
from app.domain.flow import State
from app.domain.graph import assign_layers, build_graph, export_nodes_edges
from app.domain.sources import Chunk, verify_quote
from app.repositories.sessions import SessionRecord

router = APIRouter(prefix="/sessions", tags=["graph"])

_ORDER = [s.value for s in State]


def _graph_ready(record: SessionRecord) -> bool:
    return record.state in _ORDER and _ORDER.index(record.state) >= _ORDER.index(State.GRAPH_READY.value)


def _not_ready(record: SessionRecord):
    return error_response(409, "invalid_state", f"The graph is not ready in state {record.state}.")


def _learner_state(row: Optional[dict[str, Any]]) -> dict[str, Any]:
    if row is None:
        return {"mastery_state": "not_assessed", "mastery": None, "observations": 0,
                "confidence_mean": None, "self_rating": None}
    obs, p = int(row["independent_observations"]), float(row["mastery"])
    state = mastery_state(p, obs, int(row.get("independent_correct", 0)))
    return {"mastery_state": state, "mastery": p, "observations": obs,
            "confidence_mean": row["confidence_mean"], "self_rating": row["self_rating"]}


def _brief_mapping(mapping: dict[str, Any]) -> dict[str, Any]:
    return {"status": mapping["status"], "catalog_id": mapping["catalog_id"], "confidence": mapping["confidence"]}

def _stored_graph(request: Request, session_id: str) -> nx.DiGraph:
    concepts = request.app.state.material.list_concepts(session_id)
    graph = build_graph(concepts)
    assign_layers(graph)
    return graph


@router.get("/{session_id}/graph")
def get_graph(request: Request, record: SessionRecord = Depends(get_path_session)):
    if not _graph_ready(record):
        return _not_ready(record)
    graph = _stored_graph(request, record.id)
    states = request.app.state.material.list_learner_states(record.id)
    mapper = request.app.state.mapper
    mappings = mapper.all(record.id)
    extra = {}
    for n in graph.nodes:
        mapping = mappings.get(n) or mapper.get(record.id, n)
        extra[n] = {**_learner_state(states.get(n)), "supported": mapper.usable_catalog(mapping) is not None,
                    "mapping": _brief_mapping(mapping)}
    nodes, edges = export_nodes_edges(graph, extra)
    for e in edges:
        e["id"] = f"{e['source']}->{e['target']}"
    return {"nodes": nodes, "edges": edges}


@router.get("/{session_id}/concepts/{concept_id}")
def get_concept(concept_id: str, request: Request, record: SessionRecord = Depends(get_path_session)):
    if not _graph_ready(record):
        return _not_ready(record)
    material = request.app.state.material
    by_id = {c["id"]: c for c in material.list_concepts(record.id)}
    concept = by_id.get(concept_id)
    if concept is None:
        return error_response(404, "not_found", "Resource not found")
    chunks = {c.id: c for c in material.list_chunks(record.id)}
    refs = []
    for ref in concept["source_refs"]:
        chunk: Optional[Chunk] = chunks.get(ref.get("chunk_id"))
        if chunk is not None and verify_quote(ref.get("quote", ""), chunk.text):
            refs.append({"page": chunk.page, "quote": ref["quote"]})
    def brief(cid: str) -> dict[str, str]:
        return {"id": cid, "name": by_id[cid]["name"]}

    mapper = request.app.state.mapper
    mapping = mapper.get(record.id, concept_id)
    removed = [e for e in material.list_removed_edges(record.id) if concept_id in (e["source"], e["target"])]
    states = material.list_learner_states(record.id)
    return {
        "id": concept["id"], "name": concept["name"], "definition": concept["definition"],
        "sourced": concept["sourced"], "supported": mapper.usable_catalog(mapping) is not None,
        "source_refs": refs,
        "prerequisites": [brief(p) for p in concept["prerequisite_ids"] if p in by_id],
        "dependents": [brief(c["id"]) for c in by_id.values() if concept_id in c["prerequisite_ids"]],
        "removed_edges": removed,
        "learner_state": _learner_state(states.get(concept_id)),
        "mapping": {k: mapping[k] for k in ("status", "catalog_id", "canonical_concept_id", "confidence", "candidates",
                                            "evidence", "reasons", "confirmed")},
    }
