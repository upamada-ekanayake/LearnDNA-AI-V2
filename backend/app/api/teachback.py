"""Teach-back endpoint. HTTP only."""
from __future__ import annotations
from typing import Literal
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.api.deps import get_path_session
from app.api.errors import error_response
from app.repositories.sessions import SessionRecord
from app.services.flow import FlowError
router = APIRouter(prefix="/sessions", tags=["teachback"])
MIN_CHARS, MAX_CHARS = 20, 2000
class TeachbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    text: str = Field(max_length=20_000)
    @field_validator("text")
    @classmethod
    def _trimmed_length(cls, value: str) -> str:
        value = value.strip()
        if not MIN_CHARS <= len(value) <= MAX_CHARS:
            raise ValueError(f"text must have {MIN_CHARS} to {MAX_CHARS} characters")
        return value
class Claim(BaseModel):
    id: str
    label: str
    evidence_excerpt: str
class MissingIdea(BaseModel):
    id: str
    label: str
class Misconception(BaseModel):
    code: str
    message: str
    evidence_excerpt: str
class Contradiction(BaseModel):
    id: str
    message: str
class TeachbackFeedback(BaseModel):
    correct_claims: list[Claim]
    missing_ideas: list[MissingIdea]
    remaining_misconceptions: list[Misconception]
    contradictions: list[Contradiction]
    suggested_next_action: str
    coverage: float
    confidence: Literal["low", "medium", "high"]
    uncertain: bool
    counts_as_mastery: Literal[False]
    notes: list[str]
    method: Literal["rules", "rules+model"]
@router.post("/{session_id}/teachback", response_model=TeachbackFeedback)
def post_teachback(body: TeachbackRequest, request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return request.app.state.teachback.submit(record, body.text)
    except FlowError as exc:
        return error_response(exc.status, exc.code, exc.message)
