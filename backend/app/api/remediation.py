"""Remediation endpoint. HTTP only."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.api.deps import get_path_session
from app.api.errors import error_response
from app.repositories.sessions import SessionRecord
from app.services.flow import FlowError

router = APIRouter(prefix="/sessions", tags=["remediation"])


@router.get("/{session_id}/remediation")
def get_remediation(request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return request.app.state.remediation.get(record)
    except FlowError as exc:
        return error_response(exc.status, exc.code, exc.message)
