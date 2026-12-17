"""Shared FastAPI dependencies."""
from __future__ import annotations

from fastapi import Header, HTTPException, Request

from app.repositories.sessions import SessionRecord, SessionRepository


def session_repo(request: Request) -> SessionRepository:
    return request.app.state.sessions


def get_session(request: Request, x_session_token: str | None = Header(default=None)) -> SessionRecord:
    """Resolve the session from X-Session-Token. 401 when missing, wrong or expired."""
    record = request.app.state.sessions.get_by_token(x_session_token) if x_session_token else None
    if record is None:
        raise HTTPException(status_code=401, detail="Missing, invalid or expired session token.")
    request.app.state.sessions.touch(record.id)
    return record


def get_path_session(session_id: str, request: Request, x_session_token: str | None = Header(default=None)) -> SessionRecord:
    """Like get_session, and the id in the path must match the token's session (404 otherwise, no leak)."""
    record = get_session(request, x_session_token)
    if record.id != session_id:
        raise HTTPException(status_code=404, detail="Resource not found")
    return record
