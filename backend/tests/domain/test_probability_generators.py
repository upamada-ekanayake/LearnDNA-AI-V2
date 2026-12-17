"""Property-style checks of the probability generators over hundreds of seeds (task T51, P5-9).

Oracles are independent of app code: Decimal half-up rounding and plain integer arithmetic.
"""
import json
from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction
from pathlib import Path

import pytest

from app.domain import bayes, probability as pr
from app.domain.families.probability import FAMILY

CATALOG = json.loads(
    (Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog" / "probability.json").read_text(encoding="utf-8"))
DEMO = CATALOG["demo_problem"]
WORKED = CATALOG["worked_example"]
PRIORS = {h["code"]: h["prior"] for h in CATALOG["hypotheses"]}
SEEDS = range(300)
GAP = 0.02


def r3(num: int, den: int) -> float:
    return float((Decimal(num) / Decimal(den)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP))


def cells(p):
    return p["n_ab"], p["n_a_nb"], p["n_na_b"], p["n_na_nb"]


def totals(p):
    ab, a_nb, na_b, na_nb = cells(p)
    return {"A": ab + a_nb, "B": ab + na_b, "notA": na_b + na_nb, "notB": a_nb + na_nb, "N": ab + a_nb + na_b + na_nb}


def item(kind, params):
    return {"kind": kind, "params": params}


def assert_valid_table(p):
    assert all(isinstance(p[k], int) and p[k] >= 1 for k in (*pr.COUNT_KEYS, "N")), p
    t = totals(p)
    assert p["N"] == t["N"]
    assert 0 <= p["ctx"] < len(pr.CONTEXTS)
    assert t["A"] > 0 and t["B"] > 0 and t["notA"] > 0 and t["notB"] > 0  # every denominator is positive


def wrong_candidates(p):
    """Every wrong answer the classifier knows for the main item, computed independently."""
    t, ab = totals(p), p["n_ab"]
    return {"reversed": Fraction(ab, t["A"]), "whole_sample": Fraction(ab, t["N"]),
            "complement_sample": Fraction(ab, t["notB"]), "p_a": Fraction(t["A"], t["N"]),
            "p_a_p_b": Fraction(t["A"] * t["B"], t["N"] ** 2),
            "exclusive_sum": Fraction(t["A"], t["N"]) + Fraction(t["B"], t["N"])}


@pytest.mark.parametrize("make", [pr.make_diagnostic, pr.make_transfer])
def test_generated_main_tables_are_valid_and_the_correct_answer_is_unique(make):
    earlier = [DEMO, WORKED]
    for seed in SEEDS:
        p = make(seed, earlier)
        assert_valid_table(p)
        t = totals(p)
        correct = Fraction(p["n_ab"], t["B"])
        assert pr.truth(pr.TEMPLATE, p) == r3(p["n_ab"], t["B"])
        assert pr.diagnostic_expected(p) == {"numerator": p["n_ab"], "denominator": t["B"], "result": r3(p["n_ab"], t["B"])}
        assert pr.answer_class(p, r3(p["n_ab"], t["B"])) == "correct"
        for name, wrong in wrong_candidates(p).items():
            assert abs(float(wrong) - float(correct)) >= GAP, (seed, name, p)
            assert pr.answer_class(p, r3(wrong.numerator, wrong.denominator)) != "correct", (seed, name)
        values = [correct, *wrong_candidates(p).values()]
        assert all(abs(float(a) - float(b)) >= GAP for i, a in enumerate(values) for b in values[i + 1:]), (seed, p)
        for cls, key in (("reversed", "reversed"), ("whole_sample", "whole_sample"), ("complement_sample", "complement_sample")):
            w = wrong_candidates(p)[key]
            assert pr.answer_class(p, r3(w.numerator, w.denominator)) == cls, (seed, cls)


def test_transfer_and_diagnostic_tables_differ_from_every_earlier_table_in_counts_and_context():
    for seed in SEEDS:
        diag = pr.make_diagnostic(seed, [DEMO, WORKED])
        transfer = pr.make_transfer(seed, [DEMO, WORKED, diag])
        for earlier in (DEMO, WORKED, diag):
            for k in (*pr.TABLE_KEYS, "ctx"):
                assert transfer[k] != earlier[k], (seed, k)
        for earlier in (DEMO, WORKED):
            for k in (*pr.TABLE_KEYS, "ctx"):
                assert diag[k] != earlier[k], (seed, k)


def test_generators_are_deterministic_per_seed():
    for seed in range(50):
        assert pr.make_transfer(seed, [DEMO]) == pr.make_transfer(seed, [DEMO])
        assert pr.make_diagnostic(seed, [DEMO]) == pr.make_diagnostic(seed, [DEMO])


@pytest.mark.parametrize("template", ["reduced_space", "reverse_cond", "independence_gap"])
def test_table_probes_are_valid_with_a_unique_correct_outcome(template):
    for seed in SEEDS:
        probe = pr.make_probe_item(template, seed, [DEMO])
        p = probe["params"]
        assert_valid_table(p)
        t = totals(p)
        if template == "reduced_space":
            assert probe["truth"] == float(t["B"])
            assert len({t["B"], t["N"], t["notB"]}) == 3
            for cls, v in (("correct", t["B"]), ("whole_group", t["N"]), ("complement_group", t["notB"])):
                assert pr.classify_outcome(template, p, v) == cls
        elif template == "reverse_cond":
            assert probe["truth"] == r3(p["n_ab"], t["A"])
            options = {"correct": Fraction(p["n_ab"], t["A"]), "reversed": Fraction(p["n_ab"], t["B"]),
                       "whole_sample": Fraction(p["n_ab"], t["N"]), "complement_sample": Fraction(p["n_ab"], t["notA"]),
                       "marginal": Fraction(t["B"], t["N"])}
            vals = list(options.values())
            assert all(abs(float(a) - float(b)) >= GAP for i, a in enumerate(vals) for b in vals[i + 1:]), (seed, p)
            for cls, v in options.items():
                assert pr.classify_outcome(template, p, r3(v.numerator, v.denominator)) == cls, (seed, cls)
        else:
            pa_pb = Fraction(t["A"] * t["B"], t["N"] ** 2)
            gap = pa_pb - Fraction(p["n_ab"], t["N"])
            assert abs(probe["truth"] - float(gap)) <= 0.0005 + 1e-9
            assert abs(float(gap)) >= GAP and abs(float(pa_pb)) >= GAP and abs(float(pa_pb - gap)) >= GAP
            assert pr.classify_outcome(template, p, 0) == "zero"
            assert pr.classify_outcome(template, p, probe["truth"]) == "correct"


def test_ratio_arithmetic_probe_is_valid_and_correctly_rounded():
    for seed in SEEDS:
        probe = pr.make_probe_item("ratio_arithmetic", seed, [{"a": 3, "b": 4}])
        a, b = probe["params"]["a"], probe["params"]["b"]
        assert a >= 1 and b >= 1 and a != b and (a, b) != (3, 4)
        assert probe["truth"] == r3(a, a + b)
        assert pr.classify_outcome("ratio_arithmetic", probe["params"], probe["truth"]) == "correct"
        assert pr.classify_outcome("ratio_arithmetic", probe["params"], r3(a, b)) == "other_wrong"


def test_rounding_is_half_up_not_bankers():
    assert pr.truth("ratio_arithmetic", {"a": 1, "b": 7}) == 0.125  # exact 3 places
    assert pr._round3(Fraction(1, 2000)) == 0.001  # 0.0005 rounds up
    assert pr._round3(Fraction(3, 2000)) == 0.002
    assert pr._round3(Fraction(5, 2000)) == 0.003  # banker's rounding would give 0.002


def test_generated_counts_are_never_zero_so_no_denominator_is_zero():
    for seed in SEEDS:
        assert min(cells(pr.make_diagnostic(seed, []))) >= 2
        assert min(cells(pr.make_transfer(seed, []))) >= 2


# ---- the demo pairing ------------------------------------------------------

def test_demo_table_makes_reversed_and_wrong_space_answers_identical_by_construction():
    t = totals(DEMO)
    assert t["A"] == t["notB"]  # same numerator n_ab over equal denominators
    assert DEMO["n_ab"] == DEMO["n_na_nb"]  # the equivalent cell condition
    a = pr.persona_response("P_REVERSED", "before", item(pr.TEMPLATE, DEMO))
    b = pr.persona_response("P_SAMPLE_SPACE", "before", item(pr.TEMPLATE, DEMO))
    assert a["answer"] == b["answer"] == r3(DEMO["n_ab"], t["A"]) == 0.75
    assert a["answer"] != pr.truth(pr.TEMPLATE, DEMO)
    assert a["step_fields"]["denominator"] != b["step_fields"]["denominator"] or t["A"] == t["notB"]


def test_shared_wrong_answer_helper_tells_the_truth():
    assert pr.shared_wrong_answer(DEMO) == 0.75
    for seed in SEEDS:
        p = pr.make_diagnostic(seed, [DEMO, WORKED])
        a = pr.persona_response("P_REVERSED", "before", item(pr.TEMPLATE, p))["answer"]
        b = pr.persona_response("P_SAMPLE_SPACE", "before", item(pr.TEMPLATE, p))["answer"]
        assert (pr.shared_wrong_answer(p) is not None) == (a == b)
        assert pr.shared_wrong_answer(p) is None  # generated tables are spread, so they never coincide


def test_make_shared_wrong_table_is_valid_and_forces_the_coincidence():
    for seed in range(100):
        p = pr.make_shared_wrong_table(seed, [DEMO, WORKED])
        assert_valid_table(p)
        t = totals(p)
        assert t["A"] == t["notB"] and p["n_ab"] == p["n_na_nb"]
        shared = pr.shared_wrong_answer(p)
        assert shared == r3(p["n_ab"], t["A"])
        assert shared != pr.truth(pr.TEMPLATE, p)
        assert abs(shared - pr.truth(pr.TEMPLATE, p)) >= GAP
        a = pr.persona_response("P_REVERSED", "before", item(pr.TEMPLATE, p))["answer"]
        b = pr.persona_response("P_SAMPLE_SPACE", "before", item(pr.TEMPLATE, p))["answer"]
        assert a == b == shared
        for earlier in (DEMO, WORKED):
            assert p["ctx"] != earlier["ctx"] and p["N"] != earlier["N"]


def test_family_rejects_a_demo_table_that_does_not_give_the_shared_wrong_answer():
    broken = {**CATALOG, "demo_problem": {**DEMO, "n_na_nb": 14, "N": 49}}
    with pytest.raises(ValueError, match="shared wrong answer"):
        FAMILY.diagnostic_params(broken)
    assert FAMILY.diagnostic_params(CATALOG) == {k: DEMO[k] for k in (*pr.TABLE_KEYS, "ctx")}


# ---- discrimination on generated (non-demo) tables --------------------------

def _run(persona, table, seed0=11, max_probes=3):
    resp = pr.persona_response(persona, "before", item(pr.TEMPLATE, table))
    post = bayes.update(PRIORS, CATALOG["answer_likelihoods"][pr.answer_class(table, resp["answer"])])
    pattern = pr.claim_pattern(table, resp["step_fields"])
    if pattern:
        post = bayes.update(post, CATALOG["claim_likelihoods"][pattern])
    asked, earlier, answered = [], [table], 0
    while answered < max_probes and not (answered and bayes.should_conclude(post, answered)):
        probe = bayes.select_probe(post, CATALOG["probes"], asked)
        fresh = pr.make_probe_item(probe["template"], seed0 + answered, earlier)
        r = pr.persona_response(persona, "before", item(probe["template"], fresh["params"]))
        outcome = pr.classify_outcome(probe["template"], fresh["params"], r["answer"], r.get("dont_know", False))
        post = bayes.update(post, probe["outcomes"][outcome])
        asked.append(probe["id"])
        earlier.append(fresh["params"])
        answered += 1
    return resp, post, answered


def test_on_generated_tables_the_two_personas_answer_differently_and_probes_pick_their_own_cause():
    for seed in range(60):
        table = pr.make_diagnostic(seed, [DEMO, WORKED])
        ra, pa, na = _run("P_REVERSED", table, seed0=seed * 5)
        rb, pb, nb = _run("P_SAMPLE_SPACE", table, seed0=seed * 5)
        assert ra["answer"] != rb["answer"], seed
        assert pr.answer_class(table, ra["answer"]) == "reversed"
        assert pr.answer_class(table, rb["answer"]) == "complement_sample"
        assert bayes.top_and_margin(pa)[0] == "CONDITIONAL_REVERSED", seed
        assert bayes.top_and_margin(pb)[0] == "WRONG_SAMPLE_SPACE", seed


def test_probe_outcomes_discriminate_the_personas_on_every_probe_template():
    for seed in SEEDS:
        for template in ("reduced_space", "reverse_cond", "independence_gap"):
            p = pr.make_probe_item(template, seed, [DEMO])["params"]
            outcomes = {persona: pr.classify_outcome(template, p, pr.persona_response(persona, "before", item(template, p))["answer"])
                        for persona in ("P_REVERSED", "P_SAMPLE_SPACE", "P_INDEPENDENCE")}
            if template == "reduced_space":
                assert outcomes["P_SAMPLE_SPACE"] == "complement_group"
                assert outcomes["P_REVERSED"] == outcomes["P_INDEPENDENCE"] == "correct"
            elif template == "reverse_cond":
                assert outcomes["P_REVERSED"] == "reversed"
                assert outcomes["P_SAMPLE_SPACE"] == "complement_sample"
                assert outcomes["P_INDEPENDENCE"] == "marginal"
            else:
                assert outcomes["P_INDEPENDENCE"] == "zero"
                assert outcomes["P_REVERSED"] == outcomes["P_SAMPLE_SPACE"] == "correct"


def test_negative_controls_keep_failing_transfer_on_every_generated_transfer_table():
    for seed in SEEDS:
        t = pr.make_transfer(seed, [DEMO, WORKED])
        for persona in ("P_REVERSED_RETAINS", "P_SAMPLE_SPACE_RETAINS"):
            r = pr.persona_response(persona, "after", item(pr.TEMPLATE, t))
            assert pr.score_transfer(t, r["step_fields"], [])["verdict"] == "not_yet_shown", (seed, persona)
        for persona in ("P_REVERSED", "P_SAMPLE_SPACE", "P_INDEPENDENCE"):
            r = pr.persona_response(persona, "after", item(pr.TEMPLATE, t))
            assert pr.score_transfer(t, r["step_fields"], [])["verdict"] == "shown", (seed, persona)
        dk = pr.persona_response("P_DONT_KNOW", "after", item(pr.TEMPLATE, t))
        assert pr.score_transfer(t, dk["step_fields"], [])["verdict"] == "incomplete"
        omit = pr.persona_response("P_OMIT_FIELD", "after", item(pr.TEMPLATE, t))
        assert pr.score_transfer(t, omit["step_fields"], [])["verdict"] == "incomplete"
