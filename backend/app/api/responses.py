"""Responses endpoints. HTTP only."""
from __future__ import annotations

from typing import Literal, Optional, Union

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.api.deps import get_path_session
from app.api.errors import error_response
from app.repositories.sessions import SessionRecord
from app.services.flow import FlowError
from app.services.responses import ResponseService

router = APIRouter(prefix="/sessions", tags=["responses"])

MIN_REASONING = 10
DontKnow = Literal["dont_know"]


class StepFields(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    # gradient descent fields
    derivative: Optional[Union[float, DontKnow]] = None
    operation: Optional[Literal["subtract", "add", "dont_know"]] = None
    # probability fields
    numerator: Optional[Union[float, DontKnow]] = None
    denominator: Optional[Union[float, DontKnow]] = None
    result: Optional[Union[float, DontKnow]] = None


class ResponseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    item_id: str = Field(min_length=1, max_length=100)
    answer: Optional[float] = None
    dont_know: bool = False
    reasoning: str = Field(default="", max_length=4000)
    confidence: int = Field(ge=1, le=5)
    step_fields: Optional[StepFields] = None
    hints_used: int = Field(default=0, ge=0, le=100)

    @model_validator(mode="after")
    def _reasoning_needed(self):
        if not self.dont_know and len(self.reasoning.strip()) < MIN_REASONING:
            raise ValueError("reasoning must have at least 10 characters")
        return self


def _service(request: Request) -> ResponseService:
    return request.app.state.responses


@router.post("/{session_id}/responses/preview")
def preview(body: ResponseRequest, request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return _service(request).preview(record, body)
    except FlowError as exc:
        return error_response(exc.status, exc.code, exc.message)


@router.post("/{session_id}/responses")
def submit(body: ResponseRequest, request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return _service(request).submit(record, body)
    except FlowError as exc:
        return error_response(exc.status, exc.code, exc.message)
