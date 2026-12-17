"""Atomic model-call reservation (design section 5). Implements ports.UsageReserver."""
from __future__ import annotations

import logging
import sqlite3
from datetime import datetime, timezone
from typing import Callable

from app.repositories.db import BUSY_TIMEOUT_MS

log = logging.getLogger("learndna.usage")

_UPSERT = (
    "INSERT INTO model_usage(scope, count) VALUES (:scope, 1) "
    "ON CONFLICT(scope) DO UPDATE SET count = count + 1 WHERE count < :cap"
)


def _utc_today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


class SqliteUsageReserver:
    def __init__(
        self,
        path,
        session_cap: int,
        day_cap: int,
        busy_timeout_ms: int = BUSY_TIMEOUT_MS,
        today: Callable[[], str] = _utc_today,
    ):
        self._path = str(path)
        self._session_cap = session_cap
        self._day_cap = day_cap
        self._busy_ms = busy_timeout_ms
        self._today = today

    def reserve(self, session_id: str) -> bool:
        if self._session_cap <= 0 or self._day_cap <= 0:
            return False
        scopes = ((f"day:{self._today()}", self._day_cap), (f"session:{session_id}", self._session_cap))
        conn = sqlite3.connect(self._path, timeout=self._busy_ms / 1000, isolation_level=None)
        try:
            conn.execute(f"PRAGMA busy_timeout = {int(self._busy_ms)}")
            try:
                conn.execute("BEGIN IMMEDIATE")
            except sqlite3.OperationalError as exc:
                if "locked" in str(exc) or "busy" in str(exc):
                    log.warning("usage reservation refused: database locked")
                    return False
                raise
            try:
                for scope, cap in scopes:
                    if conn.execute(_UPSERT, {"scope": scope, "cap": cap}).rowcount != 1:
                        conn.execute("ROLLBACK")
                        return False
                conn.execute("COMMIT")
                return True
            except sqlite3.OperationalError as exc:
                self._rollback(conn)
                if "locked" in str(exc) or "busy" in str(exc):
                    log.warning("usage reservation refused: database locked")
                    return False
                raise
            except BaseException:
                self._rollback(conn)
                raise
        finally:
            conn.close()

    @staticmethod
    def _rollback(conn: sqlite3.Connection) -> None:
        try:
            conn.execute("ROLLBACK")
        except sqlite3.Error:
            pass
