"""Session endpoints."""
from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict

from app.api.deps import get_path_session
from app.core.limiter import session_creation_limit
from app.repositories.sessions import SessionRecord

router = APIRouter(prefix="/sessions", tags=["sessions"])


class CreateSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    llm_mode: Optional[Literal["model", "rules_only"]] = None


class CreateSessionResponse(BaseModel):
    session_id: str
    token: str
    state: str


class SessionSummary(BaseModel):
    state: str
    target_concept_id: Optional[str]
    llm_mode: str
    model_calls_used: int
    catalog_id: Optional[str] = None


def default_llm_mode(settings) -> str:
    if settings.llm_mode == "auto":
        return "model" if settings.llm_base_url and settings.llm_api_key.get_secret_value() else "rules_only"
    return settings.llm_mode


@router.post("", status_code=201, response_model=CreateSessionResponse, dependencies=[Depends(session_creation_limit)])
def create_session(request: Request, body: Optional[CreateSessionRequest] = None) -> CreateSessionResponse:
    mode = (body.llm_mode if body else None) or default_llm_mode(request.app.state.settings)
    session_id, token = request.app.state.sessions.create(mode)
    return CreateSessionResponse(session_id=session_id, token=token, state="CREATED")


@router.get("/{session_id}", response_model=SessionSummary)
def get_session_summary(request: Request, record: SessionRecord = Depends(get_path_session)) -> SessionSummary:
    return SessionSummary(
        state=record.state, target_concept_id=record.target_concept_id, llm_mode=record.llm_mode,
        model_calls_used=request.app.state.sessions.model_calls_used(record.id),
        catalog_id=request.app.state.sessions.get(record.id).catalog_id,
    )


@router.delete("/{session_id}", status_code=204)
def delete_session(request: Request, record: SessionRecord = Depends(get_path_session)) -> Response:
    request.app.state.sessions.delete(record.id)
    return Response(status_code=204)
