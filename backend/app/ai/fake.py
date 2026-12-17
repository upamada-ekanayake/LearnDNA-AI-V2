"""Test and fallback providers."""
from __future__ import annotations

from typing import Mapping, Sequence, Union

from app.ai.provider import LLMRequest, LLMResponse, ModelUnavailable

Scripted = Union[str, Exception]


class FakeProvider:
    """Scripted responses per purpose, consumed in order. An Exception item is raised."""

    def __init__(self, scripts: Mapping[str, Sequence[Scripted]]) -> None:
        self._scripts = {k: list(v) for k, v in scripts.items()}
        self.calls: list[LLMRequest] = []

    def complete(self, req: LLMRequest) -> LLMResponse:
        self.calls.append(req)
        queue = self._scripts.get(req.purpose)
        if not queue:
            raise RuntimeError(f"FakeProvider has no scripted response for purpose {req.purpose!r}")
        item = queue.pop(0)
        if isinstance(item, Exception):
            raise item
        return LLMResponse(text=item, latency_ms=1)


class RulesOnlyProvider:
    def complete(self, req: LLMRequest) -> LLMResponse:
        raise ModelUnavailable("rules-only mode")
