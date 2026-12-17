"""Concept mapping confirmation. HTTP only: the rules live in domain.concept_mapping and services.mapping."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import get_path_session
from app.api.errors import error_response
from app.repositories.sessions import SessionRecord
from app.services.errors import MappingError

router = APIRouter(prefix="/sessions", tags=["mapping"])


class ConfirmMappingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    catalog_id: str = Field(min_length=1, max_length=100, pattern=r"^[a-z0-9_]+$")


@router.post("/{session_id}/concepts/{concept_id}/mapping/confirm")
def confirm_mapping(concept_id: str, body: ConfirmMappingRequest, request: Request,
                    record: SessionRecord = Depends(get_path_session)):
    mapper = request.app.state.mapper
    try:
        mapping = mapper.confirm(record.id, concept_id, body.catalog_id)
    except MappingError as exc:
        return error_response(exc.status, exc.code, exc.message)
    return {"concept_id": concept_id, "supported": mapper.is_supported(record.id, concept_id),
            "mapping": mapping}
