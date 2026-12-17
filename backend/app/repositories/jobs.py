"""Extraction job rows."""
from __future__ import annotations

import time
import uuid
from typing import Any, Optional

from app.repositories.db import unit_of_work

_UPDATABLE = {"status", "stage", "progress", "error_code", "fallback_used", "truncated", "used_chars"}


class JobRepository:
    def __init__(self, path):
        self._path = path

    def create(self, session_id: str, status: str = "queued", stage: Optional[str] = None) -> str:
        job_id = uuid.uuid4().hex
        now = time.time()
        with unit_of_work(self._path) as c:
            c.execute(
                "INSERT INTO jobs(id, session_id, status, stage, created_at, updated_at) VALUES (?,?,?,?,?,?)",
                (job_id, session_id, status, stage, now, now),
            )
        return job_id

    def update(self, job_id: str, **fields: Any) -> None:
        bad = set(fields) - _UPDATABLE
        if bad:
            raise ValueError(f"cannot update job fields: {sorted(bad)}")
        for flag in ("fallback_used", "truncated"):
            if flag in fields:
                fields[flag] = int(bool(fields[flag]))
        cols = ", ".join(f"{k} = ?" for k in fields)
        with unit_of_work(self._path) as c:
            c.execute(
                f"UPDATE jobs SET {cols}{', ' if cols else ''}updated_at = ? WHERE id = ?",
                (*fields.values(), time.time(), job_id),
            )

    def get(self, job_id: str, session_id: Optional[str] = None) -> Optional[dict]:
        with unit_of_work(self._path) as c:
            row = c.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if row is None or (session_id is not None and row["session_id"] != session_id):
            return None
        d = dict(row)
        d["fallback_used"] = bool(d["fallback_used"])
        d["truncated"] = bool(d["truncated"])
        return d

    def mark_stale_running_failed(self) -> int:
        with unit_of_work(self._path) as c:
            cur = c.execute(
                "UPDATE jobs SET status = 'failed', error_code = 'interrupted', updated_at = ? WHERE status = 'running'",
                (time.time(),),
            )
            return cur.rowcount
