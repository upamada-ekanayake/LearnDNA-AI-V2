"""Probability family: deterministic math, answer classes, claims, scoring, personas (Fraction oracle)."""
import random
import re
from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction

import pytest

from app.domain import probability as pr

DEMO = {"n_ab": 15, "n_a_nb": 5, "n_na_b": 15, "n_na_nb": 15, "N": 50, "ctx": 0}
T1 = {"n_ab": 12, "n_a_nb": 18, "n_na_b": 8, "n_na_nb": 22, "N": 60, "ctx": 1}
COUNT_KEYS = ("n_ab", "n_a_nb", "n_na_b", "n_na_nb")


def r3(fr: Fraction) -> float:
    d = (Decimal(fr.numerator) / Decimal(fr.denominator)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    return float(d)


def sizes(p):
    a = p["n_ab"] + p["n_a_nb"]
    b = p["n_ab"] + p["n_na_b"]
    n = sum(p[k] for k in COUNT_KEYS)
    return a, b, n


def oracle_values(p):
    a, b, n = sizes(p)
    nb_c = p["n_a_nb"] + p["n_na_nb"]
    return {
        "correct": Fraction(p["n_ab"], b),
        "reversed": Fraction(p["n_ab"], a),
        "whole_sample": Fraction(p["n_ab"], n),
        "complement_sample": Fraction(p["n_ab"], nb_c),
        "independence_product": Fraction(a, n),
        "exclusive_sum": Fraction(a, n) + Fraction(b, n),
    }


def check_table(p):
    assert p["N"] == sum(p[k] for k in COUNT_KEYS)
    assert all(isinstance(p[k], int) and p[k] >= 1 for k in COUNT_KEYS)


def test_constants():
    assert pr.TEMPLATE == "cond_prob_table"
    assert pr.STEP_FIELDS == ("numerator", "denominator", "result")
    assert pr.SUBSKILLS == ("sample_space", "conditioning_direction", "arithmetic")
    assert "{table}" in pr.DIAGNOSTIC_PROMPT and "P(A | B)" in pr.DIAGNOSTIC_PROMPT


def test_demo_table_and_truth():
    check_table(DEMO)
    assert pr.truth(pr.TEMPLATE, DEMO) == 0.5
    assert pr.diagnostic_expected(DEMO) == {"numerator": 15, "denominator": 30, "result": 0.5}


def test_demo_two_misconceptions_share_the_same_wrong_value():
    v = oracle_values(DEMO)
    assert v["reversed"] == v["complement_sample"] == Fraction(3, 4)
    assert v["reversed"] != v["correct"]
    assert pr.answer_class(DEMO, 0.75) == "ambiguous_wrong"


def test_answer_classes_on_a_clean_table():
    check_table(T1)
    assert pr.truth(pr.TEMPLATE, T1) == 0.6
    expect = {0.6: "correct", 0.4: "reversed", 0.2: "whole_sample", 0.3: "complement_sample",
              0.5: "independence_product", 0.833: "exclusive_sum", 0.9: "other_wrong"}
    for ans, cls in expect.items():
        assert pr.answer_class(T1, ans) == cls, ans
    assert pr.answer_class(T1, 0.1667) == "independence_product"  # P(A) * P(B)


def test_answer_tolerance_and_bad_input():
    assert pr.answer_class(T1, 0.6004) == "correct"
    assert pr.answer_class(T1, "0.6") == "correct"
    assert pr.answer_class(T1, 0.601) == "other_wrong"
    for bad in (None, "abc", True, float("nan")):
        assert pr.answer_class(T1, bad) == "other_wrong"
    assert pr.answer_class(T1, 2 / 3) == "other_wrong"


@pytest.mark.parametrize("seed", range(500))
def test_diagnostic_and_transfer_generators(seed):
    diag = pr.make_diagnostic(seed, [DEMO])
    check_table(diag)
    assert diag["ctx"] != DEMO["ctx"]
    for k in (*COUNT_KEYS, "N"):
        assert diag[k] != DEMO[k]
    transfer = pr.make_transfer(seed, [DEMO, diag])
    check_table(transfer)
    for earlier in (DEMO, diag):
        assert transfer["ctx"] != earlier["ctx"]
        for k in (*COUNT_KEYS, "N"):
            assert transfer[k] != earlier[k]
    for p in (diag, transfer):
        vals = oracle_values(p)
        assert len({round(float(v), 2) for v in vals.values()}) == len(vals)  # every error class is distinguishable
        assert pr.truth(pr.TEMPLATE, p) == r3(vals["correct"])
        exp = pr.diagnostic_expected(p)
        assert exp["result"] == r3(vals["correct"])
        assert exp["numerator"] == p["n_ab"] and exp["denominator"] == p["n_ab"] + p["n_na_b"]
        for cls, fr in vals.items():
            if cls != "correct":
                assert pr.answer_class(p, r3(fr)) == cls


def test_generators_are_deterministic_for_a_seed():
    assert pr.make_transfer(7, [DEMO]) == pr.make_transfer(7, [DEMO])
    assert pr.make_transfer(7, [DEMO]) != pr.make_transfer(8, [DEMO])


def test_generator_fails_clearly_when_nothing_fresh_is_possible():
    with pytest.raises(RuntimeError):
        pr.make_transfer(1, [DEMO], attempts=0)


@pytest.mark.parametrize("template", ["reduced_space", "reverse_cond", "independence_gap", "ratio_arithmetic"])
def test_probe_items_are_exact_and_fresh(template):
    assert template in pr.PROBE_TEMPLATES
    for seed in range(500):
        item = pr.make_probe_item(template, seed, [DEMO])
        p = item["params"]
        assert item["template"] == template
        if template == "ratio_arithmetic":
            assert p["a"] > 0 and p["b"] > 0
            exp = r3(Fraction(p["a"], p["a"] + p["b"]))
        else:
            check_table(p)
            for k in (*COUNT_KEYS, "N"):
                assert p[k] != DEMO[k]
            a, b, n = sizes(p)
            exp = {
                "reduced_space": float(b),
                "reverse_cond": r3(Fraction(p["n_ab"], a)),
                "independence_gap": r3(Fraction(a * b, n * n) - Fraction(p["n_ab"], n)),
            }[template]
        assert item["truth"] == exp == pr.truth(template, p)
        assert pr.classify_outcome(template, p, exp) == "correct"


def test_probe_independence_gap_values_are_discriminating():
    for seed in range(200):
        p = pr.make_probe_item("independence_gap", seed, [])["params"]
        a, b, n = sizes(p)
        gap = Fraction(a * b, n * n) - Fraction(p["n_ab"], n)
        assert abs(gap) >= Fraction(1, 100)
        assert pr.classify_outcome("independence_gap", p, 0) == "zero"
        assert pr.classify_outcome("independence_gap", p, r3(Fraction(a * b, n * n))) == "product_only"
        assert pr.classify_outcome("independence_gap", p, 5) == "other_wrong"


def test_classify_outcome_per_template():
    a, b, n = sizes(T1)
    assert pr.classify_outcome("reduced_space", T1, b) == "correct"
    assert pr.classify_outcome("reduced_space", T1, n) == "whole_group"
    assert pr.classify_outcome("reduced_space", T1, T1["n_a_nb"] + T1["n_na_nb"]) == "complement_group"
    assert pr.classify_outcome("reduced_space", T1, 7) == "other_wrong"
    # P(B | A): correct 12/30, reversed 12/20, whole 12/60, complement 12/30? complement of A is 30 -> not A total
    assert pr.classify_outcome("reverse_cond", T1, 0.4) == "correct"
    assert pr.classify_outcome("reverse_cond", T1, 0.6) == "reversed"
    assert pr.classify_outcome("reverse_cond", T1, 0.2) == "whole_sample"
    assert pr.classify_outcome("reverse_cond", T1, 0.9) == "other_wrong"
    assert pr.classify_outcome("ratio_arithmetic", {"a": 3, "b": 5}, 0.375) == "correct"
    assert pr.classify_outcome("ratio_arithmetic", {"a": 3, "b": 5}, 0.6) == "other_wrong"
    for t, p in (("reduced_space", T1), ("ratio_arithmetic", {"a": 3, "b": 5})):
        assert pr.classify_outcome(t, p, None, dont_know=True) == "dont_know"
        assert pr.classify_outcome(t, p, "x") == "other_wrong"
    with pytest.raises(ValueError):
        pr.classify_outcome("nope", T1, 1)
    with pytest.raises(ValueError):
        pr.truth("nope", T1)


def test_render_prompt_fills_table_and_keeps_unknown_placeholders():
    text = pr.render_prompt(pr.DIAGNOSTIC_PROMPT, DEMO)
    assert not re.search(r"\{\w+\}", text)
    assert "50" in text and "15" in text and "P(A | B)" in text
    assert pr.render_prompt("x {unknown} {n_ab}", DEMO) == "x {unknown} 15"


# ---- claims ---------------------------------------------------------------

def test_claim_patterns():
    f = pr.claim_pattern
    assert f(T1, {"numerator": 12, "denominator": 20, "result": 0.6}) is None
    assert f(T1, {}) is None
    assert f(T1, {"numerator": 12, "denominator": 30, "result": 0.4}) == "denominator_event_a"
    assert f(T1, {"numerator": 12, "denominator": 60, "result": 0.2}) == "denominator_other_group"
    assert f(T1, {"numerator": 12, "denominator": 40, "result": 0.3}) == "denominator_other_group"
    assert f(DEMO, {"numerator": 15, "denominator": 20, "result": 0.75}) == "denominator_ambiguous"
    assert f(T1, {"numerator": 30, "denominator": 60, "result": 0.5}) == "marginal_counts"
    assert f(T1, {"numerator": 8, "denominator": 20, "result": 0.4}) == "counts_wrong"
    assert f(T1, {"numerator": 12, "denominator": 20, "result": 0.06}) == "ratio_slip"
    assert f(T1, {"numerator": 12, "denominator": 20, "result": "dont_know"}) is None
    assert f(T1, {"denominator": 99}) == "counts_wrong"


# ---- transfer scoring -----------------------------------------------------

@pytest.fixture
def tr():
    return pr.make_transfer(3, [DEMO])


def good(p):
    return pr.diagnostic_expected(p)


def test_score_all_correct_is_shown(tr):
    s = pr.score_transfer(tr, good(tr), [])
    assert s == {"subskills": {k: "correct" for k in pr.SUBSKILLS}, "verdict": "shown"}
    assert pr.verdict_is_correct("shown") and not pr.verdict_is_correct("incomplete")
    assert not pr.verdict_is_correct("not_yet_shown")


def test_score_reversed_denominator(tr):
    a = tr["n_ab"] + tr["n_a_nb"]
    f = {"numerator": tr["n_ab"], "denominator": a, "result": r3(Fraction(tr["n_ab"], a))}
    s = pr.score_transfer(tr, f, [])
    assert s["subskills"] == {"sample_space": "incorrect", "conditioning_direction": "incorrect", "arithmetic": "correct"}
    assert s["verdict"] == "not_yet_shown"


def test_score_whole_group_denominator_hits_only_sample_space(tr):
    n = tr["N"]
    f = {"numerator": tr["n_ab"], "denominator": n, "result": r3(Fraction(tr["n_ab"], n))}
    s = pr.score_transfer(tr, f, [])
    assert s["subskills"]["sample_space"] == "incorrect"
    assert s["subskills"]["conditioning_direction"] == "not_scored"
    assert s["verdict"] == "not_yet_shown"


def test_score_wrong_numerator_with_right_denominator_is_not_shown(tr):
    f = good(tr) | {"numerator": tr["n_ab"] + 1}
    s = pr.score_transfer(tr, f, [])
    assert s["subskills"]["sample_space"] == "incorrect" and s["verdict"] == "not_yet_shown"


def test_score_arithmetic_uses_the_students_own_ratio(tr):
    f = good(tr) | {"result": good(tr)["result"] + 0.1}
    s = pr.score_transfer(tr, f, [])
    assert s["subskills"] == {"sample_space": "correct", "conditioning_direction": "correct", "arithmetic": "incorrect"}
    assert s["verdict"] == "not_yet_shown"


@pytest.mark.parametrize("missing", ["numerator", "denominator", "result"])
def test_score_missing_or_dont_know_is_incomplete_never_shown(tr, missing):
    for mode in ("omit", "dont_know", "none"):
        f = good(tr)
        if mode == "omit":
            del f[missing]
        else:
            f[missing] = "dont_know" if mode == "dont_know" else None
        s = pr.score_transfer(tr, f, [])
        assert s["verdict"] in ("incomplete", "not_yet_shown")
        assert s["verdict"] != "shown"
        assert "not_scored" in s["subskills"].values()


def test_score_missing_result_only_is_incomplete(tr):
    f = good(tr)
    del f["result"]
    s = pr.score_transfer(tr, f, [])
    assert s["subskills"]["arithmetic"] == "not_scored" and s["verdict"] == "incomplete"


def test_score_conflict_makes_subskill_not_scored(tr):
    s = pr.score_transfer(tr, good(tr), ["denominator"])
    assert s["subskills"]["sample_space"] == "not_scored"
    assert s["subskills"]["arithmetic"] == "not_scored"
    assert s["verdict"] == "incomplete"


# ---- personas -------------------------------------------------------------

def item(kind, params):
    return {"kind": kind, "params": params}


def transfer_verdict(persona, phase, p):
    r = pr.persona_response(persona, phase, item(pr.TEMPLATE, p))
    return pr.score_transfer(p, r["step_fields"], [])["verdict"], r


def test_personas_share_the_same_wrong_answer_on_the_demo_problem():
    a = pr.persona_response("P_REVERSED", "before", item(pr.TEMPLATE, DEMO))
    b = pr.persona_response("P_SAMPLE_SPACE", "before", item(pr.TEMPLATE, DEMO))
    assert a["answer"] == b["answer"] == 0.75
    assert a["step_fields"] == b["step_fields"]
    assert a["answer"] != pr.truth(pr.TEMPLATE, DEMO)


@pytest.mark.parametrize("persona", ["P_REVERSED", "P_SAMPLE_SPACE", "P_INDEPENDENCE"])
def test_personas_err_before_and_answer_correctly_after_remediation(persona):
    for seed in range(40):
        p = pr.make_transfer(seed, [DEMO])
        v_before, r = transfer_verdict(persona, "before", p)
        assert v_before == "not_yet_shown"
        assert pr.answer_class(p, r["answer"]) != "correct"
        v_after, r2 = transfer_verdict(persona, "after", p)
        assert v_after == "shown" and r2["answer"] == pr.truth(pr.TEMPLATE, p)


@pytest.mark.parametrize("persona,cls", [("P_REVERSED_RETAINS", "reversed"), ("P_SAMPLE_SPACE_RETAINS", "complement_sample")])
def test_retaining_personas_stay_wrong_after_remediation(persona, cls):
    for seed in range(40):
        p = pr.make_transfer(seed, [DEMO])
        verdict, r = transfer_verdict(persona, "after", p)
        assert verdict == "not_yet_shown"
        assert pr.answer_class(p, r["answer"]) == cls
        assert not pr.verdict_is_correct(verdict)


def test_persona_probe_answers_follow_the_misconception():
    p = pr.make_probe_item("reduced_space", 1, [DEMO])["params"]
    rev = pr.persona_response("P_REVERSED", "before", item("reduced_space", p))
    ss = pr.persona_response("P_SAMPLE_SPACE", "before", item("reduced_space", p))
    assert pr.classify_outcome("reduced_space", p, rev["answer"]) == "correct"
    assert pr.classify_outcome("reduced_space", p, ss["answer"]) == "complement_group"
    q = pr.make_probe_item("reverse_cond", 2, [DEMO])["params"]
    rev = pr.persona_response("P_REVERSED", "before", item("reverse_cond", q))
    ss = pr.persona_response("P_SAMPLE_SPACE", "before", item("reverse_cond", q))
    assert pr.classify_outcome("reverse_cond", q, rev["answer"]) == "reversed"
    assert pr.classify_outcome("reverse_cond", q, ss["answer"]) == "complement_sample"
    ind = pr.persona_response("P_INDEPENDENCE", "before", item("independence_gap", pr.make_probe_item("independence_gap", 3, [])["params"]))
    assert ind["answer"] == 0
    for kind in ("ratio_arithmetic",):
        ap = pr.make_probe_item(kind, 4, [])["params"]
        for persona in ("P_REVERSED", "P_SAMPLE_SPACE", "P_INDEPENDENCE"):
            r = pr.persona_response(persona, "before", item(kind, ap))
            assert pr.classify_outcome(kind, ap, r["answer"]) == "correct"


def test_dont_know_omit_and_conflict_personas(tr_seed=5):
    p = pr.make_transfer(tr_seed, [DEMO])
    dk = pr.persona_response("P_DONT_KNOW", "before", item(pr.TEMPLATE, p))
    assert dk["dont_know"] is True and dk["answer"] is None
    assert set(dk["step_fields"].values()) == {"dont_know"}
    assert pr.persona_response("P_DONT_KNOW", "before", item("reduced_space", p))["dont_know"] is True
    om = pr.persona_response("P_OMIT_FIELD", "before", item(pr.TEMPLATE, p))
    assert "result" not in om["step_fields"]
    assert pr.score_transfer(p, om["step_fields"], [])["verdict"] == "incomplete"
    cf = pr.persona_response("P_CONFLICT", "before", item(pr.TEMPLATE, p))
    a = p["n_ab"] + p["n_a_nb"]
    assert cf["step_fields"]["denominator"] == p["n_ab"] + p["n_na_b"]
    assert str(a) in cf["reasoning"]  # the written reasoning disagrees with the field


def test_persona_validation():
    with pytest.raises(ValueError):
        pr.persona_response("nobody", "before", item(pr.TEMPLATE, DEMO))
    with pytest.raises(ValueError):
        pr.persona_response("P_REVERSED", "later", item(pr.TEMPLATE, DEMO))
    with pytest.raises(ValueError):
        pr.persona_response("P_REVERSED", "before", item("mystery", DEMO))


def test_personas_do_not_depend_on_anything_but_their_inputs():
    r1 = pr.persona_response("P_REVERSED", "before", item(pr.TEMPLATE, T1))
    r2 = pr.persona_response("P_REVERSED", "before", item(pr.TEMPLATE, dict(T1)))
    assert r1 == r2
    assert random.Random(1)  # no global randomness is needed
