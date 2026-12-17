"""Teach-back storage: the learner's text and the feedback shown, deleted with the session (cascade)."""
from __future__ import annotations
import json
import time
import uuid
from typing import Any, Mapping
from app.repositories.db import unit_of_work
class TeachbackRepository:
    def __init__(self, path) -> None:
        self._path = path
    def count(self, session_id: str) -> int:
        with unit_of_work(self._path) as c:
            return int(c.execute("SELECT COUNT(*) FROM teachbacks WHERE session_id = ?", (session_id,)).fetchone()[0])
    def add(self, session_id: str, text: str, feedback: Mapping[str, Any], limit: int) -> bool:
        """Store one teach-back unless the session already has `limit`. The check and insert are one statement."""
        with unit_of_work(self._path) as c:
            cur = c.execute(
                "INSERT INTO teachbacks(id, session_id, text, feedback, created_at) "
                "SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM teachbacks WHERE session_id = ?) < ?",
                (uuid.uuid4().hex, session_id, text, json.dumps(dict(feedback)), time.time(), session_id, limit))
            return cur.rowcount == 1
