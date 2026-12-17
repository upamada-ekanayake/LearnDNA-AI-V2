"""Instruction events: one row per (session, concept, kind, loop). Repeats are no-ops."""
from __future__ import annotations

import sqlite3
import time

from app.repositories.db import unit_of_work


class InstructionEventRepository:
    def __init__(self, path):
        self._path = path

    def record(self, session_id: str, concept_id: str, kind: str, loop: int = 0) -> bool:
        """True when the event was newly stored, False when it already existed (already_applied)."""
        with unit_of_work(self._path) as c:
            try:
                c.execute(
                    "INSERT INTO instruction_events(session_id, concept_id, kind, loop, at) VALUES (?,?,?,?,?)",
                    (session_id, concept_id, kind, loop, time.time()),
                )
            except sqlite3.IntegrityError as exc:
                if "UNIQUE" in str(exc):
                    return False
                raise
            return True

    def exists(self, session_id: str, concept_id: str, kind: str, loop: int = 0) -> bool:
        with unit_of_work(self._path) as c:
            row = c.execute(
                "SELECT 1 FROM instruction_events WHERE session_id = ? AND concept_id = ? AND kind = ? AND loop = ?",
                (session_id, concept_id, kind, loop),
            ).fetchone()
        return row is not None

    def mark_transition_applied(self, session_id: str, concept_id: str, kind: str, loop: int = 0) -> None:
        with unit_of_work(self._path) as c:
            c.execute(
                "UPDATE instruction_events SET transition_applied = 1"
                " WHERE session_id = ? AND concept_id = ? AND kind = ? AND loop = ?",
                (session_id, concept_id, kind, loop),
            )


    REPEAT_MARKER = "repeat_started"

    def current_loop(self, session_id: str) -> int:
        """1 once the repeat loop has started, else 0."""
        with unit_of_work(self._path) as c:
            row = c.execute("SELECT 1 FROM instruction_events WHERE session_id = ? AND kind = ?",
                            (session_id, self.REPEAT_MARKER)).fetchone()
        return 1 if row else 0
