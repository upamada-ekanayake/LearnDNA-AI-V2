"""Diagnosis storage. One diagnosis per loop (at most two); `get` returns the latest. The state is a JSON document."""
from __future__ import annotations

import json
import time
import uuid
from typing import Any, Mapping, Optional

from app.repositories.db import unit_of_work


class DiagnosisRepository:
    def __init__(self, path):
        self._path = path

    def create(self, session_id: str, item_id: str, status: str, data: Mapping[str, Any]) -> dict[str, Any]:
        diagnosis_id = uuid.uuid4().hex
        with unit_of_work(self._path) as c:
            c.execute("INSERT INTO diagnoses(id, session_id, item_id, status, data, created_at) VALUES (?,?,?,?,?,?)",
                      (diagnosis_id, session_id, item_id, status, json.dumps(dict(data)), time.time()))
        return {"id": diagnosis_id, "item_id": item_id, "status": status, "data": dict(data)}

    def get(self, session_id: str) -> Optional[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            r = c.execute("SELECT * FROM diagnoses WHERE session_id = ? ORDER BY rowid DESC LIMIT 1",
                          (session_id,)).fetchone()
        if r is None:
            return None
        return {"id": r["id"], "item_id": r["item_id"], "status": r["status"], "data": json.loads(r["data"])}

    def save(self, diagnosis_id: str, status: str, data: Mapping[str, Any]) -> None:
        with unit_of_work(self._path) as c:
            c.execute("UPDATE diagnoses SET status = ?, data = ? WHERE id = ?",
                      (status, json.dumps(dict(data)), diagnosis_id))
