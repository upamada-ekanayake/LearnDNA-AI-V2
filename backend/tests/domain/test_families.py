"""Family abstraction: registry and the gradient descent adapter (behavior must match domain.problems)."""
import pytest

from app.domain import demo, problems
from app.domain.families import all_families, get_family
from app.domain.families.base import REQUIRED_MEMBERS

CAT = {"demo_problem": {"c": 3, "x0": 5, "lr": 0.1}, "worked_example": {"c": 1, "x0": 4, "lr": 0.25}}


def test_registry_resolves_gradient_descent_and_rejects_unknown():
    fam = get_family("gradient_descent")
    assert fam.id == "gradient_descent" and fam in all_families()
    with pytest.raises(KeyError):
        get_family("no_such_family")


def test_family_exposes_the_documented_interface():
    fam = get_family("gradient_descent")
    missing = [m for m in REQUIRED_MEMBERS if not hasattr(fam, m)]
    assert missing == []


def test_module_data():
    fam = get_family("gradient_descent")
    assert fam.template_id == "gd_quadratic"
    assert "{c}" in fam.diagnostic_prompt and "{lr}" in fam.diagnostic_prompt
    assert [f["key"] for f in fam.step_fields] == ["derivative", "operation", "result"]
    assert all({"key", "label", "required", "kind"} <= set(f) for f in fam.step_fields)
    assert fam.subskills == problems.SKILLS


def test_diagnostic_and_expected_match_problems():
    fam = get_family("gradient_descent")
    params = fam.diagnostic_params(CAT)
    assert params == {"c": 3, "x0": 5, "lr": 0.1}
    assert fam.diagnostic_expected(params) == {"answer": problems.next_x(params), "derivative": problems.gradient(params)}


def test_worked_example_distinct_raises_on_shared_values():
    fam = get_family("gradient_descent")
    fam.worked_example_distinct(CAT)
    with pytest.raises(ValueError):
        fam.worked_example_distinct({"demo_problem": CAT["demo_problem"], "worked_example": dict(CAT["demo_problem"])})


def test_generators_delegate_unchanged():
    fam = get_family("gradient_descent")
    assert fam.make_diagnostic(7, []) == problems.make_diagnostic(7, [])
    assert fam.make_transfer(7, []) == problems.make_transfer(7, [])
    assert fam.make_probe_item("update_step", 7, []) == problems.make_probe_item("update_step", 7, [])


def test_classification_and_truth_delegate():
    fam = get_family("gradient_descent")
    p = {"c": 3, "x0": 5, "lr": 0.1}
    assert fam.answer_class(p, 5 + 0.1 * 4) == "uphill"
    assert fam.classify_outcome("derivative_at", {"c": 3, "x0": 5}, -4, False) == "sign_flipped"
    assert fam.truth("derivative_at", {"c": 3, "x0": 5}) == 4


def test_score_transfer_uses_subskills_key():
    fam = get_family("gradient_descent")
    p = {"c": 3, "x0": 1, "lr": 0.5}
    out = fam.score_transfer(p, {"derivative": -4, "operation": "subtract", "result": 3}, [])
    assert out["verdict"] == "shown" and set(out["subskills"]) == set(problems.SKILLS)
    assert fam.verdict_is_correct("shown") and not fam.verdict_is_correct("incomplete")


def test_render_and_persona_delegate():
    fam = get_family("gradient_descent")
    assert fam.render_prompt("x - {c}", {"c": -2}) == "x + 2"
    item = {"kind": "gd_quadratic", "params": {"c": 3, "x0": 5, "lr": 0.1}}
    assert fam.persona_response("A", "before", item) == demo.persona_response("A", "before", item)


def test_practice_prompt_renders_probe_template_from_catalog():
    fam = get_family("gradient_descent")
    cat = {"probes": [{"template": "derivative_at", "prompt": "Derivative of (x - {c})^2 at x = {x0}?"}]}
    assert fam.practice_prompt("derivative_at", {"c": 1, "x0": 4}, cat) == "Derivative of (x - 1)^2 at x = 4?"


def test_analyze_without_params_is_empty_and_with_fake_analyzer_is_used():
    fam = get_family("gradient_descent")
    assert fam.analyze({"g": 2, "lr": 0.1}, "text", {}, None) == {"claims": [], "conflicts": [], "pattern": None,
                                                                 "weights": {}}
