"""Demo endpoints (scripted personas and side-by-side comparison). HTTP only."""
from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel, ConfigDict

from app.api.deps import get_path_session
from app.api.errors import error_response
from app.api.responses import ResponseRequest
from app.core.limiter import session_creation_limit
from app.repositories.sessions import SessionRecord
from app.services.flow import FlowError

router = APIRouter(prefix="/demo", tags=["demo"])


class CreateDemoRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    student: Literal["A", "B", "A_retains", "B_retains", "DONT_KNOW", "OMIT_FIELD", "CONFLICT"]
    family: Literal["gradient_descent", "probability"] = "gradient_descent"


class ScriptStepRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    submit: bool = False


@router.post("/sessions", status_code=201, dependencies=[Depends(session_creation_limit)])
def create_demo_session(body: CreateDemoRequest, request: Request):
    try:
        return request.app.state.demo.create(body.student, body.family)
    except FlowError as exc:
        return error_response(exc.status, exc.code, exc.message)


@router.post("/sessions/{session_id}/script-step")
def script_step(body: ScriptStepRequest, request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return request.app.state.demo.script_step(record, body.submit, lambda d: ResponseRequest(**d))
    except FlowError as exc:
        return error_response(exc.status, exc.code, exc.message)


@router.get("/compare")
def compare(request: Request, a: str = Query(min_length=1, max_length=100), b: str = Query(min_length=1, max_length=100),
            x_session_token_a: Optional[str] = Header(default=None),
            x_session_token_b: Optional[str] = Header(default=None)):
    sessions = request.app.state.sessions
    rec_a = sessions.get_by_token(x_session_token_a) if x_session_token_a else None
    rec_b = sessions.get_by_token(x_session_token_b) if x_session_token_b else None
    if rec_a is None or rec_b is None:
        return error_response(401, "unauthorized", "Missing, invalid or expired session token.")
    if rec_a.id != a or rec_b.id != b:
        return error_response(404, "not_found", "Resource not found")
    sessions.touch(a)
    sessions.touch(b)
    demo = request.app.state.demo
    return {"a": demo.summary(a), "b": demo.summary(b)}
