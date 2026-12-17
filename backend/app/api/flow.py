"""Baseline, teaching, advance and items/next endpoints. HTTP only."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import get_path_session
from app.api.errors import error_response
from app.repositories.sessions import SessionRecord
from app.services.flow import FlowError, FlowService

router = APIRouter(prefix="/sessions", tags=["flow"])


class Rating(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    concept_id: str = Field(min_length=1, max_length=100)
    rating: int = Field(ge=1, le=5)


class BaselineRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    ratings: list[Rating] = Field(min_length=1, max_length=100)
    target_concept_id: str = Field(min_length=1, max_length=100)


class AdvanceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    event: Literal[
        "teaching_done", "start_assessing", "remediation_viewed", "practice_done", "practice_skipped",
        "start_repeat", "finish", "to_remediation",
    ]


def _service(request: Request) -> FlowService:
    return request.app.state.flow


def _fail(exc: FlowError):
    return error_response(exc.status, exc.code, exc.message)


@router.put("/{session_id}/baseline")
def put_baseline(body: BaselineRequest, request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return _service(request).save_baseline(
            record, [(r.concept_id, r.rating) for r in body.ratings], body.target_concept_id)
    except FlowError as exc:
        return _fail(exc)


@router.get("/{session_id}/teaching")
def get_teaching(request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return _service(request).teaching(record)
    except FlowError as exc:
        return _fail(exc)


@router.post("/{session_id}/advance")
def post_advance(body: AdvanceRequest, request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return _service(request).advance(record, body.event)
    except FlowError as exc:
        return _fail(exc)


@router.post("/{session_id}/items/next")
def post_next_item(request: Request, record: SessionRecord = Depends(get_path_session)):
    try:
        return _service(request).next_item(record)
    except FlowError as exc:
        return _fail(exc)
