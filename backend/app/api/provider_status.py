"""Provider status. Never exposes the base URL or key."""
from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.api.sessions import default_llm_mode

router = APIRouter(prefix="/provider", tags=["provider"])


class ProviderStatus(BaseModel):
    configured: bool
    reachable: Optional[bool]
    mode: Literal["model", "rules_only"]


@router.get("/status", response_model=ProviderStatus)
def provider_status(request: Request) -> ProviderStatus:
    s = request.app.state.settings
    configured = bool(s.llm_base_url and s.llm_model and s.llm_api_key.get_secret_value())
    mode = default_llm_mode(s)
    # Reachability is not probed here: rules_only needs no network, and a probe belongs to T3.
    return ProviderStatus(configured=configured, reachable=None, mode=mode)
