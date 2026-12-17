"""The Family interface: everything a service needs to run the diagnosis workflow for one concept family.

A family bundles the problem generators, grading, claim analysis and persona responses of one catalog.
Services resolve a family from the session's catalog id and never import a family module directly.
Implementations are pure domain code (no framework, model SDK or database imports).
"""
from __future__ import annotations

from typing import Any, Mapping, Optional, Protocol, Sequence, runtime_checkable

Params = Mapping[str, Any]

REQUIRED_MEMBERS = (
    "id", "template_id", "diagnostic_prompt", "step_fields", "subskills",
    "diagnostic_params", "make_diagnostic", "diagnostic_expected", "make_transfer", "make_probe_item",
    "truth", "classify_outcome", "answer_class", "analyze", "score_transfer", "verdict_is_correct",
    "render_prompt", "persona_response", "worked_example_distinct", "practice_prompt",
)


@runtime_checkable
class Family(Protocol):
    id: str  # catalog id, for example "gradient_descent"
    template_id: str  # template of the diagnostic and transfer items
    diagnostic_prompt: str  # text with {placeholders} filled from item params
    step_fields: Sequence[Mapping[str, Any]]  # [{key, label, required, kind}]
    subskills: Sequence[str]

    def diagnostic_params(self, catalog: Mapping[str, Any]) -> dict[str, Any]: ...

    def make_diagnostic(self, seed: int, earlier: Sequence[Params]) -> dict[str, Any]: ...

    def diagnostic_expected(self, params: Params) -> dict[str, Any]: ...

    def make_transfer(self, seed: int, earlier: Sequence[Params]) -> dict[str, Any]: ...

    def make_probe_item(self, template: str, seed: int, earlier: Sequence[Params]) -> dict[str, Any]: ...

    def truth(self, template: str, params: Params) -> Any: ...

    def classify_outcome(self, template: str, params: Params, answer: Any, dont_know: bool = False) -> str: ...

    def answer_class(self, params: Params, answer: Any) -> str: ...

    def analyze(self, params: Params, reasoning: str, step_fields: Mapping[str, Any],
                client: Optional[Any]) -> dict[str, Any]:
        """Return {claims, conflicts, pattern, weights}. `client` is None in rules-only mode."""
        ...

    def score_transfer(self, params: Params, fields: Mapping[str, Any], conflicts: Sequence[str]) -> dict[str, Any]:
        """Return {subskills, verdict}."""
        ...

    def verdict_is_correct(self, verdict: str) -> bool: ...

    def render_prompt(self, prompt: str, params: Params) -> str: ...

    def persona_response(self, persona: str, phase: str, item: Mapping[str, Any]) -> dict[str, Any]: ...

    def worked_example_distinct(self, catalog: Mapping[str, Any]) -> None:
        """Raise ValueError when the worked example shares parameters with the diagnostic problem."""
        ...

    def practice_prompt(self, template: str, params: Params, catalog: Mapping[str, Any]) -> str: ...
