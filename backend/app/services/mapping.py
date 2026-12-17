"""Concept-to-catalog mapping use cases: compute after a graph build, answer support questions, confirm.

No model is called. A concept is diagnosable only when its mapping is `supported`, or `ambiguous` and confirmed by
the student, and the catalog and family it names are both loaded.
"""
from __future__ import annotations

from typing import Any, Mapping, Optional

from app.domain.concept_mapping import AMBIGUOUS, SUPPORTED, map_all
from app.domain.families import find_family
from app.domain.sources import verify_quote
from app.services.errors import MappingError

CONFIRMABLE_STATES = ("GRAPH_READY", "PROFILED")
NO_MAPPING = {"status": "unsupported", "catalog_id": None, "canonical_concept_id": None, "confidence": 0.0,
              "candidates": [], "evidence": [], "reasons": [], "confirmed": False}


class MappingService:
    def __init__(self, mappings, material, sessions, catalogs) -> None:
        self._mappings, self._material, self._sessions, self._catalogs = mappings, material, sessions, catalogs

    # ---- compute ----------------------------------------------------------

    def _rules(self) -> dict[str, Any]:
        """Only families whose catalog and family code are both loaded can ever be mapped to."""
        families = self._catalogs.rules.get("families", {})
        usable = {cid: r for cid, r in families.items()
                  if self._catalogs.get(cid) is not None and find_family(cid) is not None}
        return {**self._catalogs.rules, "families": usable}

    def compute(self, session_id: str) -> list[dict[str, Any]]:
        """Map every concept of the session and store the result. Evidence is limited to verified quotes."""
        chunks = {c.id: c for c in self._material.list_chunks(session_id)}
        concepts = []
        for c in self._material.list_concepts(session_id):
            refs = []
            for ref in c["source_refs"]:
                chunk = chunks.get(ref.get("chunk_id"))
                if chunk is not None and verify_quote(ref.get("quote", ""), chunk.text):
                    refs.append({"page": chunk.page, "quote": ref["quote"]})
            concepts.append({"id": c["id"], "name": c["name"], "definition": c["definition"], "source_refs": refs})
        mappings = map_all(concepts, self._rules())
        self._mappings.replace_all(session_id, mappings)
        return mappings

    # ---- queries ----------------------------------------------------------

    def get(self, session_id: str, concept_id: str) -> dict[str, Any]:
        return self._mappings.get(session_id, concept_id) or {**NO_MAPPING, "concept_id": concept_id}

    def all(self, session_id: str) -> dict[str, dict[str, Any]]:
        return self._mappings.list(session_id)

    def usable_catalog(self, mapping: Optional[Mapping[str, Any]]) -> Optional[str]:
        """The catalog id that may drive diagnosis for this mapping, or None."""
        if not mapping or not mapping.get("catalog_id"):
            return None
        ok = mapping["status"] == SUPPORTED or (mapping["status"] == AMBIGUOUS and mapping.get("confirmed"))
        cid = mapping["catalog_id"]
        if not ok or self._catalogs.get(cid) is None or find_family(cid) is None:
            return None
        return cid

    def catalog_for(self, session_id: str, concept_id: Optional[str]) -> Optional[str]:
        if not concept_id:
            return None
        return self.usable_catalog(self._mappings.get(session_id, concept_id))

    def is_supported(self, session_id: str, concept_id: Optional[str]) -> bool:
        return self.catalog_for(session_id, concept_id) is not None

    def first_supported(self, session_id: str) -> Optional[str]:
        """The first concept (graph order) that can be diagnosed, used by the demo."""
        for cid, mapping in self._mappings.list(session_id).items():
            if self.usable_catalog(mapping):
                return cid
        return None

    # ---- confirm ----------------------------------------------------------

    def confirm(self, session_id: str, concept_id: str, catalog_id: str) -> dict[str, Any]:
        """Student confirms an ambiguous mapping. Only a catalog the mapper itself proposed is accepted."""
        mapping = self._mappings.get(session_id, concept_id)
        if mapping is None:
            raise MappingError(404, "not_found", "Resource not found")
        state = self._sessions.get(session_id).state
        if state not in CONFIRMABLE_STATES:
            raise MappingError(409, "invalid_state", f"A mapping cannot be confirmed in state {state}.")
        if catalog_id not in {c["catalog_id"] for c in mapping["candidates"]}:
            raise MappingError(422, "validation_error", "That catalog is not a candidate for this concept.")
        if mapping["status"] != AMBIGUOUS:
            raise MappingError(409, "invalid_state", "Only an ambiguous mapping needs confirmation.")
        family_rules = self._rules().get("families", {}).get(catalog_id)
        if family_rules is None or self.usable_catalog({**mapping, "catalog_id": catalog_id, "confirmed": True}) is None:
            raise MappingError(422, "validation_error", "That catalog is not available.")
        self._mappings.confirm(session_id, concept_id, catalog_id, family_rules.get("canonical_concept_id"))
        if self._sessions.get(session_id).target_concept_id == concept_id:
            self._sessions.set_catalog(session_id, catalog_id)
        return self._mappings.get(session_id, concept_id) or mapping
