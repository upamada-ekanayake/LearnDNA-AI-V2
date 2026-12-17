import ast
import inspect
import sys
from pathlib import Path

import pytest

from app.domain import demo, problems, wording

DEMO = {"c": 3, "x0": 5, "lr": 0.1}
TRANSFER = {"c": -2, "x0": -4, "lr": 0.25}


# ---- wording ----
@pytest.mark.parametrize("word", ["diagnosed", "proven", "certain", "guaranteed"])
def test_banned_words_found_case_insensitive(word):
    assert wording.find_banned(f"You were {word.upper()} here.") == [word]


def test_banned_words_are_whole_words_only():
    assert wording.find_banned("uncertainty and certainty are fine") == []


def test_clean_text_passes():
    wording.assert_clean("Most supported cause: derivative error (72 percent, based on 2 answers).")


def test_assert_clean_raises_on_banned():
    with pytest.raises(ValueError):
        wording.assert_clean("This is guaranteed.")


# ---- demo personas ----
def gd_item():
    return {"kind": "gd_quadratic", "params": dict(TRANSFER)}


def test_persona_a_before_sign_flips_derivative():
    r = demo.persona_response("A", "before", gd_item())
    assert r["step_fields"]["derivative"] == 4
    assert r["step_fields"]["operation"] == "subtract"
    assert r["step_fields"]["result"] == -5
    assert r["dont_know"] is False


def test_persona_b_before_adds_gradient():
    r = demo.persona_response("B", "before", gd_item())
    assert r["step_fields"] == {"derivative": -4, "operation": "add", "result": -5}


def test_personas_correct_after_remediation_score_shown():
    for persona in ("A", "B"):
        r = demo.persona_response(persona, "after", gd_item())
        s = problems.score_transfer(TRANSFER, r["step_fields"])
        assert s["verdict"] == "shown"


def test_personas_before_score_not_yet_shown():
    for persona in ("A", "B"):
        r = demo.persona_response(persona, "before", gd_item())
        assert problems.score_transfer(TRANSFER, r["step_fields"])["verdict"] == "not_yet_shown"


@pytest.mark.parametrize("persona", ["A_retains", "B_retains"])
def test_retaining_personas_end_not_yet_shown(persona):
    r = demo.persona_response(persona, "after", gd_item())
    assert problems.score_transfer(TRANSFER, r["step_fields"])["verdict"] == "not_yet_shown"


def test_dont_know_persona_is_incomplete():
    r = demo.persona_response("DONT_KNOW", "after", gd_item())
    assert r["dont_know"] is True
    assert problems.score_transfer(TRANSFER, r["step_fields"])["verdict"] == "incomplete"


def test_omit_field_persona_is_incomplete():
    r = demo.persona_response("OMIT_FIELD", "after", gd_item())
    assert problems.score_transfer(TRANSFER, r["step_fields"])["verdict"] == "incomplete"


def test_conflict_persona_reasoning_contradicts_field():
    r = demo.persona_response("CONFLICT", "after", gd_item())
    assert r["step_fields"]["derivative"] == -4  # the true gradient
    assert "derivative is 4" in r["reasoning"]  # the text says the opposite


def test_persona_a_probe_answers_sign_flipped():
    item = {"kind": "derivative_at", "params": {"c": 1, "x0": 4}}
    r = demo.persona_response("A", "before", item)
    assert problems.classify_outcome("derivative_at", item["params"], r["answer"]) == "sign_flipped"


def test_persona_b_probe_answers_correctly_on_derivative_and_uphill_on_update():
    d = {"kind": "derivative_at", "params": {"c": 1, "x0": 4}}
    u = {"kind": "update_step", "params": {"x0": 2, "g": 3, "lr": 0.5}}
    rb = demo.persona_response("B", "before", d)
    assert problems.classify_outcome("derivative_at", d["params"], rb["answer"]) == "correct"
    ru = demo.persona_response("B", "before", u)
    assert problems.classify_outcome("update_step", u["params"], ru["answer"]) == "moved_uphill"


def test_persona_simulator_cannot_read_diagnosis_state():
    params = list(inspect.signature(demo.persona_response).parameters)
    assert params == ["persona", "phase", "item"]


def test_unknown_persona_rejected():
    with pytest.raises(ValueError):
        demo.persona_response("Z", "before", gd_item())


# ---- architecture ----
def test_domain_imports_only_stdlib_networkx_and_itself():
    domain = Path(__file__).resolve().parents[2] / "app" / "domain"
    allowed = set(sys.stdlib_module_names) | {"networkx"}
    bad = []
    for path in domain.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom):
                if node.level > 0:
                    continue
                names = [node.module or ""]
            else:
                continue
            for n in names:
                root = n.split(".")[0]
                if root == "app" and n.startswith("app.domain"):
                    continue
                if root not in allowed:
                    bad.append((path.name, n))
    assert bad == []


def test_domain_never_opens_files():
    domain = Path(__file__).resolve().parents[2] / "app" / "domain"
    for path in domain.glob("*.py"):
        src = path.read_text(encoding="utf-8")
        assert "open(" not in src and "read_text" not in src, path.name
