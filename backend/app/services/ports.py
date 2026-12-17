"""Interfaces for external systems. `ai` and `repositories` implement them; tests use fakes."""
from __future__ import annotations

from typing import Any, Mapping, Optional, Protocol, Sequence, runtime_checkable


@runtime_checkable
class UsageReserver(Protocol):
    def reserve(self, session_id: str) -> bool:
        """Reserve one model call for the session. False when the quota is used up."""
        ...


@runtime_checkable
class ExtractionPort(Protocol):
    def extract(self, material_text: str) -> Mapping[str, Any]:
        """Return concepts and prerequisite edges parsed from the material (untrusted data)."""
        ...


@runtime_checkable
class RemediationGenerator(Protocol):
    def generate(self, hypothesis_codes: "str | Sequence[str]", catalog: Mapping[str, Any],
                 context: Mapping[str, Any]) -> Mapping[str, Any]:
        """Return a micro-lesson and assisted practice for the code(s). Falls back to catalog text on failure.
        A single str is accepted for hypothesis_codes (older callers)."""
        ...


@runtime_checkable
class DiagnosisHook(Protocol):
    def after_response(self, session: Any, item: Mapping[str, Any], response: Mapping[str, Any]) -> Mapping[str, Any]:
        """Called by the responses endpoint after grading. Returns {state, action, item_id?}."""
        ...

