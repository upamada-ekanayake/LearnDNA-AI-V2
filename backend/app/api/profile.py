"""Profile endpoint. HTTP only."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.api.deps import get_path_session
from app.repositories.sessions import SessionRecord

router = APIRouter(prefix="/sessions", tags=["profile"])


@router.get("/{session_id}/profile")
def get_profile(request: Request, record: SessionRecord = Depends(get_path_session)):
    return request.app.state.mastery.profile(record.id)
