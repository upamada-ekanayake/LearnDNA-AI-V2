"""Session storage. Only the SHA-256 of the token is stored; the token is returned once."""
from __future__ import annotations

import hashlib
import hmac
import secrets
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional

from app.repositories.db import unit_of_work

DAY_ROW_RETENTION_DAYS = 7


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class SessionRecord:
    id: str
    state: str
    target_concept_id: Optional[str]
    llm_mode: str
    created_at: float
    last_active_at: float
    catalog_id: Optional[str] = None  # catalog of the target concept's mapping; None until a baseline is saved


def _record(row) -> SessionRecord:
    return SessionRecord(
        id=row["id"], state=row["state"], target_concept_id=row["target_concept_id"],
        llm_mode=row["llm_mode"], created_at=row["created_at"], last_active_at=row["last_active_at"],
        catalog_id=row["catalog_id"],
    )


class SessionRepository:
    def __init__(self, path, ttl_hours: int = 24, clock: Callable[[], float] = time.time):
        self._path = path
        self._ttl = ttl_hours * 3600
        self._clock = clock

    def create(self, llm_mode: str) -> tuple[str, str]:
        """Return (session_id, token). The token is not recoverable afterwards."""
        session_id = str(uuid.uuid4())
        token = secrets.token_urlsafe(32)
        now = self._clock()
        with unit_of_work(self._path) as c:
            c.execute(
                "INSERT INTO sessions(id, token_hash, created_at, last_active_at, llm_mode, state)"
                " VALUES (?, ?, ?, ?, ?, 'CREATED')",
                (session_id, hash_token(token), now, now, llm_mode),
            )
        return session_id, token

    def get(self, session_id: str) -> Optional[SessionRecord]:
        with unit_of_work(self._path) as c:
            row = c.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        return _record(row) if row else None

    def get_by_token(self, token: str) -> Optional[SessionRecord]:
        """None when the token is unknown or the session has been idle past the TTL."""
        wanted = hash_token(token)
        with unit_of_work(self._path) as c:
            row = c.execute("SELECT * FROM sessions WHERE token_hash = ?", (wanted,)).fetchone()
        if row is None or not hmac.compare_digest(row["token_hash"], wanted):
            return None
        if row["last_active_at"] < self._clock() - self._ttl:
            return None
        return _record(row)

    def set_persona(self, session_id: str, persona: str) -> None:
        with unit_of_work(self._path) as c:
            c.execute("UPDATE sessions SET persona = ? WHERE id = ?", (persona, session_id))

    def get_persona(self, session_id: str) -> Optional[str]:
        with unit_of_work(self._path) as c:
            row = c.execute("SELECT persona FROM sessions WHERE id = ?", (session_id,)).fetchone()
        return row["persona"] if row else None

    def touch(self, session_id: str) -> None:
        with unit_of_work(self._path) as c:
            c.execute("UPDATE sessions SET last_active_at = ? WHERE id = ?", (self._clock(), session_id))

    def set_state(self, session_id: str, state: str) -> None:
        with unit_of_work(self._path) as c:
            c.execute("UPDATE sessions SET state = ? WHERE id = ?", (state, session_id))

    def set_target(self, session_id: str, concept_id: Optional[str]) -> None:
        with unit_of_work(self._path) as c:
            c.execute("UPDATE sessions SET target_concept_id = ? WHERE id = ?", (concept_id, session_id))

    def set_catalog(self, session_id: str, catalog_id: Optional[str]) -> None:
        with unit_of_work(self._path) as c:
            c.execute("UPDATE sessions SET catalog_id = ? WHERE id = ?", (catalog_id, session_id))

    def model_calls_used(self, session_id: str) -> int:
        with unit_of_work(self._path) as c:
            row = c.execute("SELECT count FROM model_usage WHERE scope = ?", (f"session:{session_id}",)).fetchone()
        return int(row["count"]) if row else 0

    def delete(self, session_id: str) -> bool:
        with unit_of_work(self._path) as c:
            c.execute("DELETE FROM model_usage WHERE scope = ?", (f"session:{session_id}",))
            cur = c.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
            return cur.rowcount == 1

    def purge_expired(self) -> int:
        """Delete sessions idle past the TTL (with their usage rows) and day usage rows older than 7 days."""
        now = self._clock()
        cutoff_day = (datetime.fromtimestamp(now, timezone.utc) - timedelta(days=DAY_ROW_RETENTION_DAYS)).date()
        with unit_of_work(self._path) as c:
            ids = [r["id"] for r in c.execute("SELECT id FROM sessions WHERE last_active_at < ?", (now - self._ttl,))]
            for sid in ids:
                c.execute("DELETE FROM model_usage WHERE scope = ?", (f"session:{sid}",))
                c.execute("DELETE FROM sessions WHERE id = ?", (sid,))
            c.execute("DELETE FROM model_usage WHERE scope LIKE 'day:%' AND scope < ?", (f"day:{cutoff_day.isoformat()}",))
        return len(ids)
