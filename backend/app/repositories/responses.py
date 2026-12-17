"""Response storage. Answers and reasoning are personal data: stored, never logged."""
from __future__ import annotations

import json
import sqlite3
import time
import uuid
from typing import Any, Mapping, Optional

from app.repositories.db import unit_of_work


class ResponseRepository:
    def __init__(self, path):
        self._path = path

    def get_body(self, session_id: str, item_id: str) -> Optional[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            r = c.execute("SELECT body FROM responses WHERE session_id = ? AND item_id = ?",
                          (session_id, item_id)).fetchone()
        return json.loads(r["body"]) if r and r["body"] else None

    def get_text(self, session_id: str, item_id: str) -> Optional[str]:
        """The stored reasoning text of a response, or None."""
        with unit_of_work(self._path) as c:
            r = c.execute("SELECT reasoning FROM responses WHERE session_id = ? AND item_id = ?",
                          (session_id, item_id)).fetchone()
        return r["reasoning"] if r else None

    def exists(self, session_id: str, item_id: str) -> bool:
        with unit_of_work(self._path) as c:
            return c.execute("SELECT 1 FROM responses WHERE session_id = ? AND item_id = ?",
                             (session_id, item_id)).fetchone() is not None

    def create(self, session_id: str, item_id: str, *, answer: Optional[float], dont_know: bool, reasoning: str,
               confidence: int, step_fields: Optional[Mapping[str, Any]], hints_used: int, assistance: str,
               claims: list, conflicts: list, pattern: Optional[str], graded: Mapping[str, Any],
               body: Mapping[str, Any]) -> bool:
        """Insert the response. False when one already exists for this item (idempotent resubmission)."""
        try:
            with unit_of_work(self._path) as c:
                c.execute(
                    "INSERT INTO responses(id, session_id, item_id, answer, dont_know, reasoning, confidence,"
                    " step_fields, hints_used, assistance, claims, graded, conflicts, pattern, body, created_at)"
                    " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (uuid.uuid4().hex, session_id, item_id, None if answer is None else str(answer), int(dont_know),
                     reasoning, confidence, json.dumps(step_fields or {}), hints_used, assistance,
                     json.dumps(claims), json.dumps(dict(graded)), json.dumps(conflicts), json.dumps(pattern),
                     json.dumps(dict(body)), time.time()))
        except sqlite3.IntegrityError:
            return False
        return True

    def set_body(self, session_id: str, item_id: str, body: Mapping[str, Any]) -> None:
        with unit_of_work(self._path) as c:
            c.execute("UPDATE responses SET body = ? WHERE session_id = ? AND item_id = ?",
                      (json.dumps(dict(body)), session_id, item_id))

    def get_answer(self, session_id: str, item_id: str) -> tuple[Optional[float], bool]:
        """The stored numeric answer (or None) and the dont_know flag."""
        with unit_of_work(self._path) as c:
            r = c.execute("SELECT answer, dont_know FROM responses WHERE session_id = ? AND item_id = ?",
                          (session_id, item_id)).fetchone()
        if r is None:
            return None, False
        return (None if r["answer"] is None else float(r["answer"])), bool(r["dont_know"])
