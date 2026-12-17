"""Chunk and concept storage for a session's material."""
from __future__ import annotations

import json
from typing import Any, Iterable, Mapping

from app.domain.sources import Chunk
from app.repositories.db import unit_of_work


class MaterialRepository:
    def __init__(self, path):
        self._path = path

    def replace_chunks(self, session_id: str, chunks: Iterable[Chunk]) -> None:
        with unit_of_work(self._path) as c:
            c.execute("DELETE FROM chunks WHERE session_id = ?", (session_id,))
            c.executemany(
                "INSERT INTO chunks(session_id, id, page, char_start, char_end, text) VALUES (?,?,?,?,?,?)",
                [(session_id, k.id, k.page, k.char_start, k.char_end, k.text) for k in chunks],
            )

    def list_chunks(self, session_id: str) -> list[Chunk]:
        with unit_of_work(self._path) as c:
            rows = c.execute("SELECT * FROM chunks WHERE session_id = ? ORDER BY page, char_start", (session_id,)).fetchall()
        return [Chunk(r["id"], r["page"], r["char_start"], r["char_end"], r["text"]) for r in rows]

    def replace_concepts(self, session_id: str, concepts: Iterable[Mapping[str, Any]]) -> None:
        with unit_of_work(self._path) as c:
            c.execute("DELETE FROM concepts WHERE session_id = ?", (session_id,))
            c.executemany(
                "INSERT INTO concepts(session_id, id, name, definition, prerequisite_ids, source_refs, sourced, origin, ai_generated)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                [
                    (
                        session_id, k["id"], k["name"], k["definition"],
                        json.dumps(list(k.get("prerequisite_ids", []))), json.dumps(list(k.get("source_refs", []))),
                        int(bool(k.get("sourced", False))), k.get("origin", "material"), int(bool(k.get("ai_generated", False))),
                    )
                    for k in concepts
                ],
            )

    def list_concepts(self, session_id: str) -> list[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            rows = c.execute("SELECT * FROM concepts WHERE session_id = ? ORDER BY rowid", (session_id,)).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["prerequisite_ids"] = json.loads(d["prerequisite_ids"])
            d["source_refs"] = json.loads(d["source_refs"])
            d["sourced"] = bool(d["sourced"])
            d["ai_generated"] = bool(d["ai_generated"])
            out.append(d)
        return out

    def replace_removed_edges(self, session_id: str, edges: Iterable[Mapping[str, str]]) -> None:
        with unit_of_work(self._path) as c:
            c.execute("DELETE FROM removed_edges WHERE session_id = ?", (session_id,))
            c.executemany(
                "INSERT OR IGNORE INTO removed_edges(session_id, source, target, reason) VALUES (?,?,?,?)",
                [(session_id, e["source"], e["target"], e["reason"]) for e in edges],
            )

    def list_removed_edges(self, session_id: str) -> list[dict[str, str]]:
        with unit_of_work(self._path) as c:
            rows = c.execute(
                "SELECT source, target, reason FROM removed_edges WHERE session_id = ? ORDER BY rowid", (session_id,)
            ).fetchall()
        return [dict(r) for r in rows]

    def list_learner_states(self, session_id: str) -> dict[str, dict[str, Any]]:
        with unit_of_work(self._path) as c:
            rows = c.execute("SELECT * FROM learner_concept_state WHERE session_id = ?", (session_id,)).fetchall()
        return {r["concept_id"]: dict(r) for r in rows}
