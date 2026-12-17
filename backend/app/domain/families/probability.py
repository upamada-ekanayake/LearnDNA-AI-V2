"""Probability family: an adapter over domain.probability that implements the Family interface.
Claims come from the three step fields. A small pattern parser reads "N out of D" and "divide N by D" from the
reasoning only to detect a disagreement with a field (a conflict). It never supplies evidence on its own.
No model is called: a client is accepted for interface compatibility and ignored.
"""
from __future__ import annotations
import re
from dataclasses import dataclass
from typing import Any, Mapping, Optional, Sequence
from app.domain import probability as pr
_NUM = r"(\d+(?:\.\d+)?)"
_RATIO = (
    re.compile(r"\b" + _NUM + r"\s+out\s+of\s+" + _NUM, re.IGNORECASE),
    re.compile(r"\bdivid(?:e|ing|ed)\s+" + _NUM + r"\s+by\s+" + _NUM, re.IGNORECASE),
)
_SPACE = re.compile(r"\bsample\s+space\s+(?:has|is|of|contains)\s+" + _NUM, re.IGNORECASE)
STUDENTS = {
    "A": "P_REVERSED", "B": "P_SAMPLE_SPACE", "A_retains": "P_REVERSED_RETAINS",
    "B_retains": "P_SAMPLE_SPACE_RETAINS", "DONT_KNOW": "P_DONT_KNOW", "OMIT_FIELD": "P_OMIT_FIELD",
    "CONFLICT": "P_CONFLICT",
}
ANSWER_TEXT = {
    "reversed": "Final answer matched P(B | A), which swaps the given event",
    "whole_sample": "Final answer divided by the whole sample",
    "complement_sample": "Final answer divided by the outcomes where B did not happen",
    "independence_product": "Final answer matched P(A) or P(A) * P(B)",
    "exclusive_sum": "Final answer matched P(A) + P(B)",
    "ambiguous_wrong": "Final answer fits more than one common pattern",
    "other_wrong": "Final answer did not match a common pattern",
}
CLAIM_TEXT = {
    "denominator_event_a": "The denominator entered was the total for event A",
    "denominator_other_group": "The denominator entered was another group, not the outcomes where B happened",
    "denominator_ambiguous": "The denominator entered fits more than one wrong group",
    "marginal_counts": "The counts entered were P(A) and the whole sample",
    "counts_wrong": "The counts entered did not match the table",
    "ratio_slip": "The counts were right but the division was off",
}
@dataclass
class Claim:
    name: str
    value: Any
    consistent: Optional[bool] = None
    conflict: bool = False
    source: str = "field"
def _number(value: Any) -> Optional[float]:
    return None if value == pr.DONT_KNOW else pr._num(value)
def _parsed(reasoning: str) -> dict[str, float]:
    """Numerator and denominator the written reasoning states, first mention wins."""
    out: dict[str, float] = {}
    text = reasoning or ""
    for pattern in _RATIO:
        m = pattern.search(text)
        if m:
            out.setdefault("numerator", float(m.group(1)))
            out.setdefault("denominator", float(m.group(2)))
    m = _SPACE.search(text)
    if m:
        out["denominator"] = float(m.group(1))  # an explicit sample space statement is the clearer claim
    return out
class ProbabilityFamily:
    id = "probability"
    template_id = pr.TEMPLATE
    diagnostic_prompt = pr.DIAGNOSTIC_PROMPT
    step_fields = (
        {"key": "numerator", "label": "Outcomes where both A and B happen", "required": False, "kind": "number"},
        {"key": "denominator", "label": "Outcomes in the sample space you used", "required": False, "kind": "number"},
        {"key": "result", "label": "Your answer P(A | B)", "required": False, "kind": "number"},
    )
    subskills = pr.SUBSKILLS
    tolerance = pr.TOL + 1e-9  # answers are rounded to 3 places
    answer_text = ANSWER_TEXT
    claim_text = CLAIM_TEXT
    # ---- generation ----
    def diagnostic_params(self, catalog: Mapping[str, Any]) -> dict[str, Any]:
        self.worked_example_distinct(catalog)
        demo_problem = catalog["demo_problem"]
        if pr.shared_wrong_answer(demo_problem) is None:
            raise ValueError("demo problem does not give the shared wrong answer for the two scripted students")
        return {k: demo_problem[k] for k in (*pr.TABLE_KEYS, "ctx")}
    def make_diagnostic(self, seed: int, earlier: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        return pr.make_diagnostic(seed, earlier)
    def diagnostic_expected(self, params: Mapping[str, Any]) -> dict[str, Any]:
        return pr.diagnostic_expected(params)
    def make_transfer(self, seed: int, earlier: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        return pr.make_transfer(seed, earlier)
    def make_probe_item(self, template: str, seed: int, earlier: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        if template == pr.TEMPLATE:  # practice items may use the main template
            params = pr.make_diagnostic(seed, earlier)
            return {"template": template, "params": params, "truth": pr.truth(template, params)}
        return pr.make_probe_item(template, seed, earlier)
    def worked_example_distinct(self, catalog: Mapping[str, Any]) -> None:
        worked, demo_problem = catalog["worked_example"], catalog["demo_problem"]
        clash = [k for k in (*pr.COUNT_KEYS, "ctx") if worked.get(k) == demo_problem.get(k)]
        if clash:
            raise ValueError(f"worked example reuses diagnostic parameters: {clash}")
    def worked_example_view(self, worked: Mapping[str, Any]) -> dict[str, Any]:
        """The catalog worked example plus its rendered problem text and table."""
        return {**worked, "problem_md": pr.render_prompt(pr.DIAGNOSTIC_PROMPT, worked)}
    # ---- grading ----
    def truth(self, template: str, params: Mapping[str, Any]) -> Any:
        return pr.truth(template, params)
    def classify_outcome(self, template: str, params: Mapping[str, Any], answer: Any,
                         dont_know: bool = False) -> str:
        return pr.classify_outcome(template, params, answer, dont_know)
    def answer_class(self, params: Mapping[str, Any], answer: Any) -> str:
        return pr.answer_class(params, answer)
    def analyze(self, params: Mapping[str, Any], reasoning: str, step_fields: Mapping[str, Any],
                client: Optional[Any]) -> dict[str, Any]:
        empty = {"claims": [], "conflicts": [], "pattern": None, "weights": {}}
        if not all(k in params for k in pr.COUNT_KEYS):
            return empty
        t = pr._t(params)
        expected = {"numerator": t["ab"], "denominator": t["B"]}
        claims: list[Claim] = []
        for name in pr.STEP_FIELDS:
            value = _number(step_fields.get(name))
            if value is None:
                continue
            if name == "result":
                ok = pr._close(value, pr._ratio(t["ab"], t["B"]))
            else:
                ok = value == expected[name]
            claims.append(Claim(name, value, consistent=ok, source="field"))
        stated = _parsed(reasoning)
        conflicts: list[str] = []
        for name, value in stated.items():
            field = next((c for c in claims if c.name == name and c.source == "field"), None)
            if field is None:
                continue
            parsed = Claim(name, value, consistent=value == expected[name], source="parser")
            claims.append(parsed)
            if value != field.value:
                field.conflict = parsed.conflict = True
                conflicts.append(name)
        usable = {c.name: c.value for c in claims if c.source == "field" and not c.conflict}
        pattern = pr.claim_pattern(params, usable) if usable else None
        return {"claims": claims, "conflicts": conflicts, "pattern": pattern,
                "weights": {"field": 1.0, "parser": 1.0}}
    def score_transfer(self, params: Mapping[str, Any], fields: Mapping[str, Any],
                       conflicts: Sequence[str]) -> dict[str, Any]:
        return pr.score_transfer(params, fields, conflicts)
    def verdict_is_correct(self, verdict: str) -> bool:
        return pr.verdict_is_correct(verdict)
    # ---- text and personas ----
    def render_prompt(self, prompt: str, params: Mapping[str, Any]) -> str:
        return pr.render_prompt(prompt, params)
    def persona_response(self, persona: str, phase: str, item: Mapping[str, Any]) -> dict[str, Any]:
        return pr.persona_response(STUDENTS.get(persona, persona), phase, item)
    def practice_prompt(self, template: str, params: Mapping[str, Any], catalog: Mapping[str, Any]) -> str:
        if template == pr.TEMPLATE:
            return pr.render_prompt(pr.DIAGNOSTIC_PROMPT, params)
        prompts = {p["template"]: p["prompt"] for p in catalog["probes"]}
        return pr.render_prompt(prompts[template], params)
FAMILY = ProbabilityFamily()
