import math

import pytest

from app.domain import bayes
from tests.domain.conftest import CODES, make_catalog, row


def top(p):
    return max(p, key=p.get)


def test_normalize_sums_to_one():
    assert sum(bayes.normalize({"a": 2.0, "b": 6.0}).values()) == pytest.approx(1.0)


def test_normalize_rejects_zero_total():
    with pytest.raises(ValueError):
        bayes.normalize({"a": 0.0})


def test_answer_alone_gives_equal_468(after_answer):
    assert after_answer["DERIV_ERROR"] == pytest.approx(0.468, abs=5e-3)
    assert after_answer["UPDATE_DIRECTION"] == pytest.approx(0.468, abs=5e-3)
    assert after_answer["DERIV_ERROR"] == after_answer["UPDATE_DIRECTION"]


def test_posteriors_sum_to_one_at_every_step(after_answer, post_a, post_b):
    for p in (after_answer, post_a, post_b):
        assert sum(p.values()) == pytest.approx(1.0)


def test_student_a_after_claims(post_a):
    assert post_a["DERIV_ERROR"] == pytest.approx(0.746, abs=5e-3)
    assert post_a["UPDATE_DIRECTION"] == pytest.approx(0.224, abs=5e-3)


def test_student_b_after_claims(post_b):
    assert post_b["UPDATE_DIRECTION"] == pytest.approx(0.825, abs=5e-3)
    assert post_b["DERIV_ERROR"] == pytest.approx(0.150, abs=5e-3)


def test_floor_prevents_zero_posterior():
    out = bayes.update({"a": 0.5, "b": 0.5}, {"a": 1.0, "b": 0.0}, floor=0.02)
    assert out["b"] > 0


def test_dont_know_leaves_posterior_bit_identical(post_a, probes):
    dk = probes[0]["outcomes"]["dont_know"]
    assert bayes.update(post_a, dk) == post_a


def test_entropy_uniform_two_is_one_bit():
    assert bayes.entropy({"a": 0.5, "b": 0.5}) == pytest.approx(1.0)


def test_entropy_certain_is_zero():
    assert bayes.entropy({"a": 1.0, "b": 0.0}) == 0.0


def test_eig_matches_design_values_for_a(post_a, probes):
    assert bayes.eig(post_a, probes[0]["outcomes"]) == pytest.approx(0.543, abs=0.01)
    assert bayes.eig(post_a, probes[1]["outcomes"]) == pytest.approx(0.551, abs=0.01)


def test_eig_matches_design_values_for_b(post_b, probes):
    assert bayes.eig(post_b, probes[0]["outcomes"]) == pytest.approx(0.424, abs=0.01)
    assert bayes.eig(post_b, probes[1]["outcomes"]) == pytest.approx(0.429, abs=0.01)


def test_eig_ignores_dont_know_outcome(post_a, probes):
    outcomes = probes[0]["outcomes"]
    without = {k: v for k, v in outcomes.items() if k != "dont_know"}
    assert bayes.eig(post_a, outcomes) == bayes.eig(post_a, without)


def test_tie_rule_picks_first_catalog_probe_for_both(post_a, post_b, probes):
    assert bayes.select_probe(post_a, probes, set())["id"] == "P_DERIV"
    assert bayes.select_probe(post_b, probes, set())["id"] == "P_DERIV"


def test_select_probe_skips_asked_ids(post_a, probes):
    assert bayes.select_probe(post_a, probes, {"P_DERIV"})["id"] != "P_DERIV"


def test_select_probe_none_when_all_asked(post_a, probes):
    assert bayes.select_probe(post_a, probes, {p["id"] for p in probes}) is None


def test_select_probe_prefers_clearly_higher_eig():
    post = {"x": 0.5, "y": 0.5}
    weak = {"id": "W", "outcomes": {"o": {"x": 0.5, "y": 0.5}, "dont_know": {"x": 1.0, "y": 1.0}}}
    strong = {"id": "S", "outcomes": {"p": {"x": 0.9, "y": 0.1}, "q": {"x": 0.1, "y": 0.9},
                                       "dont_know": {"x": 1.0, "y": 1.0}}}
    assert bayes.select_probe(post, [weak, strong], set())["id"] == "S"


def test_a_reaches_deriv_error_after_one_probe(post_a, probes):
    out = bayes.update(post_a, probes[0]["outcomes"]["sign_flipped"])
    assert top(out) == "DERIV_ERROR"
    assert out["DERIV_ERROR"] == pytest.approx(0.985, abs=5e-3)


def test_b_reaches_update_direction_after_one_probe(post_b, probes):
    out = bayes.update(post_b, probes[0]["outcomes"]["correct"])
    assert top(out) == "UPDATE_DIRECTION"
    assert out["UPDATE_DIRECTION"] == pytest.approx(0.973, abs=5e-3)


def test_no_conclusion_with_zero_probes(post_b):
    assert post_b["UPDATE_DIRECTION"] >= 0.75
    assert bayes.should_conclude(post_b, probes_answered=0) is False


def test_conclusion_after_one_probe(post_a, probes):
    out = bayes.update(post_a, probes[0]["outcomes"]["sign_flipped"])
    assert bayes.should_conclude(out, probes_answered=1) is True


def test_conclusion_needs_margin_and_top():
    assert bayes.should_conclude({"a": 0.76, "b": 0.74}, 1) is False
    assert bayes.should_conclude({"a": 0.70, "b": 0.10, "c": 0.20}, 1) is False


@pytest.mark.parametrize("scale", [0.7, 1.3])
def test_scaling_all_likelihoods_keeps_top_codes(scale):
    def scaled(r):
        return {k: min(1.0, v * scale) for k, v in r.items()}

    def run(claim, probe_outcome):
        cat = make_catalog()
        p = {h["code"]: h["prior"] for h in cat["hypotheses"]}
        p = bayes.update(p, scaled(cat["answer_likelihoods"]["uphill"]))
        p = bayes.update(p, scaled(cat["claim_likelihoods"][claim]))
        p = bayes.update(p, scaled(cat["probes"][0]["outcomes"][probe_outcome]))
        return p

    assert top(run("deriv_wrong", "sign_flipped")) == "DERIV_ERROR"
    assert top(run("deriv_right_add", "correct")) == "UPDATE_DIRECTION"


def test_restricted_selection_uses_two_hypothesis_subproblem(post_a, probes):
    chosen = bayes.select_probe_restricted(post_a, probes, set(), disputed="DERIV_ERROR")
    assert chosen["id"] in {"P_DERIV", "P_DIRECTION"}


def test_disputed_pair_picks_strongest_alternative(post_a):
    assert bayes.disputed_pair(post_a, "DERIV_ERROR") == ("DERIV_ERROR", "UPDATE_DIRECTION")


def test_restricted_eig_is_zero_for_probe_that_cannot_separate_pair():
    post = {"x": 0.5, "y": 0.4, "z": 0.1}
    outcomes = {"o": {"x": 0.5, "y": 0.5, "z": 0.1}, "p": {"x": 0.5, "y": 0.5, "z": 0.9}}
    assert bayes.eig_restricted(post, outcomes, "x", "y") == pytest.approx(0.0, abs=1e-9)
    assert bayes.eig(post, outcomes) > 0


def test_eig_is_non_negative(post_a, probes):
    for p in probes:
        assert bayes.eig(post_a, p["outcomes"]) >= -1e-12
