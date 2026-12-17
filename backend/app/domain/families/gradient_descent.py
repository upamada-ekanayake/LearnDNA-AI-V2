"""Gradient descent family: an adapter over domain.problems and domain.demo with unchanged behavior.

Claim analysis lives in the ai layer, which the domain may not import. The composition root injects it with
`configure_analyzer`; until then `analyze` returns no claims.
"""
from __future__ import annotations

from typing import Any, Callable, Mapping, Optional, Sequence

from app.domain import demo, problems

Analyzer = Callable[[Mapping[str, Any], str, Mapping[str, Any], Optional[Any]], dict]


class GradientDescentFamily:
    id = "gradient_descent"
    template_id = "gd_quadratic"
    diagnostic_prompt = (
        "f(x) = (x - {c})^2, x = {x0}, learning rate = {lr}. Compute one gradient descent step: what is the new x?"
    )
    step_fields = (
        {"key": "derivative", "label": "Gradient f'(x)", "required": False, "kind": "number"},
        {"key": "operation", "label": "Operation (subtract or add)", "required": False, "kind": "choice"},
        {"key": "result", "label": "New x", "required": False, "kind": "number"},
    )
    subskills = problems.SKILLS

    def __init__(self, analyzer: Optional[Analyzer] = None) -> None:
        self._analyzer = analyzer

    def configure_analyzer(self, analyzer: Optional[Analyzer]) -> None:
        self._analyzer = analyzer

    # ---- generation ----
    def diagnostic_params(self, catalog: Mapping[str, Any]) -> dict[str, Any]:
        self.worked_example_distinct(catalog)
        demo_problem = catalog["demo_problem"]
        return {"c": demo_problem["c"], "x0": demo_problem["x0"], "lr": demo_problem["lr"]}

    def make_diagnostic(self, seed: int, earlier: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        return problems.make_diagnostic(seed, earlier)

    def diagnostic_expected(self, params: Mapping[str, Any]) -> dict[str, Any]:
        return {"answer": problems.next_x(params), "derivative": problems.gradient(params)}

    def make_transfer(self, seed: int, earlier: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        return problems.make_transfer(seed, earlier)

    def make_probe_item(self, template: str, seed: int, earlier: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        return problems.make_probe_item(template, seed, earlier)

    def worked_example_distinct(self, catalog: Mapping[str, Any]) -> None:
        worked, demo_problem = catalog["worked_example"], catalog["demo_problem"]
        clash = [k for k in ("c", "x0", "lr") if worked.get(k) == demo_problem.get(k)]
        if clash:
            raise ValueError(f"worked example reuses diagnostic parameters: {clash}")

    # ---- grading ----
    def truth(self, template: str, params: Mapping[str, Any]) -> Any:
        return problems.truth(template, params)

    def classify_outcome(self, template: str, params: Mapping[str, Any], answer: Any,
                         dont_know: bool = False) -> str:
        return problems.classify_outcome(template, params, answer, dont_know)

    def answer_class(self, params: Mapping[str, Any], answer: Any) -> str:
        return problems.answer_class(params, answer)

    def analyze(self, params: Mapping[str, Any], reasoning: str, step_fields: Mapping[str, Any],
                client: Optional[Any]) -> dict[str, Any]:
        if self._analyzer is None or not {"x0", "lr"} <= set(params):
            return {"claims": [], "conflicts": [], "pattern": None, "weights": {}}
        return self._analyzer(params, reasoning, step_fields, client)

    def score_transfer(self, params: Mapping[str, Any], fields: Mapping[str, Any],
                       conflicts: Sequence[str]) -> dict[str, Any]:
        scored = problems.score_transfer(params, fields, conflicts)
        return {"subskills": scored["skills"], "verdict": scored["verdict"]}

    def verdict_is_correct(self, verdict: str) -> bool:
        return problems.verdict_is_correct(verdict)

    # ---- text and personas ----
    def render_prompt(self, prompt: str, params: Mapping[str, Any]) -> str:
        return problems.render_prompt(prompt, params)

    def persona_response(self, persona: str, phase: str, item: Mapping[str, Any]) -> dict[str, Any]:
        return demo.persona_response(persona, phase, item)

    def practice_prompt(self, template: str, params: Mapping[str, Any], catalog: Mapping[str, Any]) -> str:
        prompts = {p["template"]: p["prompt"] for p in catalog["probes"]}
        return problems.render_prompt(prompts[template], params)


FAMILY = GradientDescentFamily()
