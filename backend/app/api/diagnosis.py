"""Diagnosis endpoints. HTTP only."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import get_path_session
from app.api.errors import error_response
from app.repositories.sessions import SessionRecord
from app.services.flow import FlowError

router = APIRouter(prefix="/sessions", tags=["diagnosis"])


class DisputeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    note: Optional[str] = Field(default=None, max_length=1000)


@router.get("/{session_id}/diagnosis")
def get_diagnosis(request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return request.app.state.diagnosis.view(record.id)
    except FlowError as exc:
        return error_response(exc.status, exc.code, exc.message)


@router.post("/{session_id}/diagnosis/dispute")
def post_dispute(request: Request, body: Optional[DisputeRequest] = None,
                 record: SessionRecord = Depends(get_path_session)):
    try:
        return request.app.state.diagnosis.dispute(record, body.note if body else None)
    except FlowError as exc:
        return error_response(exc.status, exc.code, exc.message)
