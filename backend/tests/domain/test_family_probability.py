"""The probability Family adapter: interface coverage and delegation to domain.probability."""
import json
from pathlib import Path

import pytest

from app.domain import probability as pr
from app.domain.families import Family, all_families, find_family, get_family
from app.domain.families.base import REQUIRED_MEMBERS

CATALOG = json.loads((Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog" / "probability.json")
                     .read_text(encoding="utf-8"))
DEMO = CATALOG["demo_problem"]


@pytest.fixture
def fam():
    return get_family("probability")


def test_registered_and_complete(fam):
    assert find_family("probability") is fam and fam in all_families()
    assert fam.id == "probability" and fam.template_id == "cond_prob_table" == CATALOG["template"]
    assert isinstance(fam, Family)
    assert all(hasattr(fam, m) for m in REQUIRED_MEMBERS)
    assert fam.diagnostic_prompt == pr.DIAGNOSTIC_PROMPT
    assert tuple(fam.subskills) == pr.SUBSKILLS


def test_step_fields_have_the_plain_labels(fam):
    assert [f["key"] for f in fam.step_fields] == list(pr.STEP_FIELDS)
    assert [f["label"] for f in fam.step_fields] == [
        "Outcomes where both A and B happen", "Outcomes in the sample space you used", "Your answer P(A | B)"]
    assert all(f["kind"] == "number" and f["required"] is False for f in fam.step_fields)


def test_generators_and_grading_delegate(fam):
    assert fam.diagnostic_params(CATALOG) == {k: DEMO[k] for k in (*pr.TABLE_KEYS, "ctx")}
    assert fam.diagnostic_expected(DEMO) == pr.diagnostic_expected(DEMO)
    t = fam.make_transfer(3, [DEMO])
    assert t != DEMO and fam.truth(fam.template_id, t) == pr.truth(pr.TEMPLATE, t)
    assert fam.answer_class(DEMO, 0.75) == pr.answer_class(DEMO, 0.75)
    assert fam.classify_outcome("reduced_space", fam.make_probe_item("reduced_space", 1, [DEMO])["params"], None, True) == "dont_know"
    assert fam.verdict_is_correct("shown") and not fam.verdict_is_correct("not_yet_shown")


def test_practice_templates_include_the_main_template(fam):
    made = fam.make_probe_item(pr.TEMPLATE, 4, [DEMO])
    assert set(made) == {"template", "params", "truth"} and made["truth"] == pr.truth(pr.TEMPLATE, made["params"])
    prompt = fam.practice_prompt(pr.TEMPLATE, made["params"], CATALOG)
    assert "P(A | B)" in prompt and "{" not in prompt
    probe = fam.make_probe_item("ratio_arithmetic", 5, [])
    assert "/" in fam.practice_prompt("ratio_arithmetic", probe["params"], CATALOG)


def test_score_transfer_shape(fam):
    t = fam.make_transfer(3, [DEMO])
    good = fam.diagnostic_expected(t)
    out = fam.score_transfer(t, good, [])
    assert out["verdict"] == "shown" and set(out["subskills"]) == set(pr.SUBSKILLS)


def test_worked_example_must_differ_from_the_demo_table(fam):
    fam.worked_example_distinct(CATALOG)
    bad = json.loads(json.dumps(CATALOG))
    bad["worked_example"].update({k: DEMO[k] for k in pr.COUNT_KEYS})
    with pytest.raises(ValueError):
        fam.worked_example_distinct(bad)


def test_student_labels_map_to_probability_personas(fam):
    item = {"kind": fam.template_id, "params": DEMO}
    a, b = fam.persona_response("A", "before", item), fam.persona_response("B", "before", item)
    assert a["answer"] == b["answer"] == 0.75
    assert a == fam.persona_response("P_REVERSED", "before", item)
    assert fam.persona_response("DONT_KNOW", "before", item)["dont_know"] is True
    with pytest.raises(ValueError):
        fam.persona_response("nobody", "before", item)


# ---- analyze ---------------------------------------------------------------
def test_analyze_consistent_fields_have_no_pattern(fam):
    out = fam.analyze(DEMO, "I count 15 out of 30.", fam.diagnostic_expected(DEMO), None)
    assert out["pattern"] is None and out["conflicts"] == []
    assert {c.name for c in out["claims"]} >= {"numerator", "denominator", "result"}
    assert all(c.consistent for c in out["claims"] if c.source == "field")


def test_analyze_reversed_denominator_gives_the_event_a_pattern(fam):
    resp = fam.persona_response("P_REVERSED", "before", {"kind": fam.template_id, "params": DEMO})
    out = fam.analyze(DEMO, resp["reasoning"], resp["step_fields"], None)
    assert out["pattern"] == pr.claim_pattern(DEMO, resp["step_fields"])
    assert out["pattern"] in ("denominator_event_a", "denominator_ambiguous")


def test_analyze_detects_a_reasoning_that_disagrees_with_the_field(fam):
    resp = fam.persona_response("P_CONFLICT", "before", {"kind": fam.template_id, "params": DEMO})
    out = fam.analyze(DEMO, resp["reasoning"], resp["step_fields"], None)
    assert out["conflicts"] == ["denominator"]
    flagged = [c for c in out["claims"] if c.conflict]
    assert {c.source for c in flagged} == {"field", "parser"}
    assert out["pattern"] is None  # a conflicting field is not used as evidence


def test_analyze_ignores_dont_know_and_non_table_params(fam):
    out = fam.analyze(DEMO, "I don't know.", {k: "dont_know" for k in pr.STEP_FIELDS}, None)
    assert out["claims"] == [] and out["pattern"] is None
    empty = fam.analyze({"a": 3, "b": 4}, "some reasoning here", {}, None)
    assert empty["claims"] == [] and empty["pattern"] is None


def test_analyze_never_calls_a_client(fam):
    class Boom:
        def call(self, *a, **k):
            raise AssertionError("no model call expected")
    fam.analyze(DEMO, "I use 15 out of 20.", {"numerator": 15}, Boom())
