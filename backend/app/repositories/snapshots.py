"""Mastery snapshots (baseline, after_diagnosis, after_transfer) for the before and after cards."""
from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any, Iterable

from app.repositories.db import unit_of_work


class SnapshotRepository:
    def __init__(self, path):
        self._path = path

    def add(self, session_id: str, kind: str, rows: Iterable[tuple[str, float, int]]) -> None:
        """rows: (concept_id, mastery, observations). A baseline replaces the earlier one."""
        now = time.time()
        with unit_of_work(self._path) as c:
            if kind == "baseline":
                c.execute("DELETE FROM mastery_snapshots WHERE session_id = ? AND kind = ?", (session_id, kind))
            for concept_id, mastery, obs in rows:
                c.execute("INSERT INTO mastery_snapshots(session_id, kind, concept_id, mastery, observations, at)"
                          " VALUES (?,?,?,?,?,?)", (session_id, kind, concept_id, mastery, obs, now))

    def list(self, session_id: str) -> list[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            rows = c.execute("SELECT * FROM mastery_snapshots WHERE session_id = ? ORDER BY id",
                             (session_id,)).fetchall()
        return [{"kind": r["kind"], "concept_id": r["concept_id"], "mastery": r["mastery"],
                 "observations": r["observations"],
                 "at": datetime.fromtimestamp(r["at"], timezone.utc).isoformat(timespec="seconds")} for r in rows]
