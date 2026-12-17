"""Stored concept-to-catalog mappings, one row per concept of a session. Parameterized queries only."""
from __future__ import annotations

import json
from typing import Any, Iterable, Mapping, Optional

from app.repositories.db import unit_of_work


def _row(r) -> dict[str, Any]:
    return {
        "concept_id": r["concept_id"], "status": r["status"], "catalog_id": r["catalog_id"],
        "canonical_concept_id": r["canonical_concept_id"], "confidence": r["confidence"],
        "candidates": json.loads(r["candidates"]), "evidence": json.loads(r["evidence"]),
        "reasons": json.loads(r["reasons"]), "confirmed": bool(r["confirmed"]),
    }


class ConceptMappingRepository:
    def __init__(self, path):
        self._path = path

    def replace_all(self, session_id: str, mappings: Iterable[Mapping[str, Any]]) -> None:
        with unit_of_work(self._path) as c:
            c.execute("DELETE FROM concept_mappings WHERE session_id = ?", (session_id,))
            c.executemany(
                "INSERT INTO concept_mappings(session_id, concept_id, status, catalog_id, canonical_concept_id,"
                " confidence, candidates, evidence, reasons, confirmed) VALUES (?,?,?,?,?,?,?,?,?,0)",
                [(session_id, m["concept_id"], m["status"], m.get("catalog_id"), m.get("canonical_concept_id"),
                  float(m["confidence"]), json.dumps(m.get("candidates", [])), json.dumps(m.get("evidence", [])),
                  json.dumps(m.get("reasons", []))) for m in mappings],
            )

    def get(self, session_id: str, concept_id: str) -> Optional[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            r = c.execute("SELECT * FROM concept_mappings WHERE session_id = ? AND concept_id = ?",
                          (session_id, concept_id)).fetchone()
        return _row(r) if r else None

    def list(self, session_id: str) -> dict[str, dict[str, Any]]:
        with unit_of_work(self._path) as c:
            rows = c.execute("SELECT * FROM concept_mappings WHERE session_id = ? ORDER BY rowid",
                             (session_id,)).fetchall()
        return {r["concept_id"]: _row(r) for r in rows}

    def confirm(self, session_id: str, concept_id: str, catalog_id: str, canonical_concept_id: Optional[str]) -> None:
        with unit_of_work(self._path) as c:
            c.execute(
                "UPDATE concept_mappings SET confirmed = 1, catalog_id = ?, canonical_concept_id = ?"
                " WHERE session_id = ? AND concept_id = ?",
                (catalog_id, canonical_concept_id, session_id, concept_id))
