"""Stored remediation, one per (session, loop). Generated once and then reused."""
from __future__ import annotations

import json
import sqlite3
import time
import uuid
from typing import Any, Mapping, Optional

from app.repositories.db import unit_of_work


class RemediationRepository:
    def __init__(self, path):
        self._path = path

    def get(self, session_id: str, loop: int) -> Optional[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            r = c.execute("SELECT id, data FROM remediations WHERE session_id = ? AND loop = ?",
                          (session_id, loop)).fetchone()
        return {"id": r["id"], **json.loads(r["data"])} if r else None

    def create(self, session_id: str, loop: int, data: Mapping[str, Any]) -> Optional[dict[str, Any]]:
        """The stored record, or None when one already exists for this loop (another request won)."""
        rid = uuid.uuid4().hex
        try:
            with unit_of_work(self._path) as c:
                c.execute("INSERT INTO remediations(id, session_id, loop, data, created_at) VALUES (?,?,?,?,?)",
                          (rid, session_id, loop, json.dumps(dict(data)), time.time()))
        except sqlite3.IntegrityError:
            return None
        return {"id": rid, **data}
