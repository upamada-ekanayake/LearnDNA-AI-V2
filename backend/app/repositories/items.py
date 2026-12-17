"""Item storage. `expected` is kept server side and is never part of a public payload."""
from __future__ import annotations

import json
import uuid
from typing import Any, Mapping, Optional

from app.repositories.db import unit_of_work


def _row(r) -> dict[str, Any]:
    d = dict(r)
    d["params"] = json.loads(d["params"])
    d["expected"] = json.loads(d["expected"])
    d["hints"] = json.loads(d["hints"])
    d["independent"] = bool(d["independent"])
    return d


class ItemRepository:
    def __init__(self, path):
        self._path = path

    def create(self, session_id: str, concept_id: str, kind: str, template_id: Optional[str], prompt: str,
               params: Mapping[str, Any], expected: Mapping[str, Any], independent: bool,
               hints: Optional[list] = None, loop: int = 0) -> dict[str, Any]:
        item_id = uuid.uuid4().hex
        with unit_of_work(self._path) as c:
            c.execute(
                "INSERT INTO items(id, session_id, concept_id, kind, template_id, prompt, params, expected,"
                " independent, hints, loop) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (item_id, session_id, concept_id, kind, template_id, prompt, json.dumps(dict(params)),
                 json.dumps(dict(expected)), int(independent), json.dumps(hints or []), loop),
            )
        with unit_of_work(self._path) as c:
            return _row(c.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone())

    def create_once(self, session_id: str, concept_id: str, kind: str, template_id: Optional[str], prompt: str,
                    params: Mapping[str, Any], expected: Mapping[str, Any], independent: bool,
                    loop: int = 0) -> dict[str, Any]:
        """Create the item only if no unanswered item of this kind and loop exists; return the current one.

        One INSERT ... WHERE NOT EXISTS statement, so concurrent callers (threads or processes) end up
        with the same item instead of two.
        """
        with unit_of_work(self._path) as c:
            c.execute(
                "INSERT INTO items(id, session_id, concept_id, kind, template_id, prompt, params, expected,"
                " independent, hints, loop) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS ("
                "SELECT 1 FROM items i WHERE i.session_id = ? AND i.kind = ? AND i.loop = ?"
                " AND NOT EXISTS (SELECT 1 FROM responses r WHERE r.session_id = i.session_id AND r.item_id = i.id))",
                (uuid.uuid4().hex, session_id, concept_id, kind, template_id, prompt, json.dumps(dict(params)),
                 json.dumps(dict(expected)), int(independent), "[]", loop, session_id, kind, loop),
            )
            r = c.execute(
                "SELECT * FROM items i WHERE i.session_id = ? AND i.kind = ? AND i.loop = ?"
                " AND NOT EXISTS (SELECT 1 FROM responses r WHERE r.session_id = i.session_id AND r.item_id = i.id)"
                " ORDER BY i.rowid LIMIT 1", (session_id, kind, loop),
            ).fetchone()
        return _row(r)

    def get(self, session_id: str, item_id: str) -> Optional[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            r = c.execute("SELECT * FROM items WHERE session_id = ? AND id = ?", (session_id, item_id)).fetchone()
        return _row(r) if r else None

    def list_for_session(self, session_id: str) -> list[dict[str, Any]]:
        """All items in creation order (rowid), so callers can compute 'earlier items'."""
        with unit_of_work(self._path) as c:
            rows = c.execute("SELECT * FROM items WHERE session_id = ? ORDER BY rowid", (session_id,)).fetchall()
        return [_row(r) for r in rows]

    def earlier_params(self, session_id: str) -> list[dict[str, Any]]:
        return [i["params"] for i in self.list_for_session(session_id)]

    def find_unanswered(self, session_id: str, kind: str, loop: int) -> Optional[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            r = c.execute(
                "SELECT * FROM items i WHERE i.session_id = ? AND i.kind = ? AND i.loop = ?"
                " AND NOT EXISTS (SELECT 1 FROM responses r WHERE r.session_id = i.session_id AND r.item_id = i.id)"
                " ORDER BY i.rowid LIMIT 1", (session_id, kind, loop),
            ).fetchone()
        return _row(r) if r else None

    def is_unanswered(self, session_id: str, item_id: str) -> bool:
        with unit_of_work(self._path) as c:
            r = c.execute("SELECT 1 FROM responses WHERE session_id = ? AND item_id = ?",
                          (session_id, item_id)).fetchone()
        return r is None
