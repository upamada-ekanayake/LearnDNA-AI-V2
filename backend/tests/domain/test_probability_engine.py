"""The shipped probability catalog driven through the real Bayesian engine (no hand-built tables)."""
import copy
import json
import random
import re
from pathlib import Path

import pytest

from app.domain import bayes, probability as pr

CATALOG = json.loads(
    (Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog" / "probability.json").read_text(encoding="utf-8"))
DEMO = CATALOG["demo_problem"]
PRIORS = {h["code"]: h["prior"] for h in CATALOG["hypotheses"]}
CODES = list(PRIORS)


def item(kind, params):
    return {"kind": kind, "params": params}


def first_posteriors(persona, cat=CATALOG):
    priors = {h["code"]: h["prior"] for h in cat["hypotheses"]}
    resp = pr.persona_response(persona, "before", item(pr.TEMPLATE, DEMO))
    post = bayes.update(priors, cat["answer_likelihoods"][pr.answer_class(DEMO, resp["answer"])])
    pattern = pr.claim_pattern(DEMO, resp["step_fields"])
    after_claims = bayes.update(post, cat["claim_likelihoods"][pattern]) if pattern else post
    return resp, post, after_claims


def run_probes(persona, posterior, cat=CATALOG, max_probes=3, seed0=7, answerer=None):
    asked, earlier, answered = [], [DEMO], 0
    while answered < max_probes and not (answered and bayes.should_conclude(posterior, answered)):
        probe = bayes.select_probe(posterior, cat["probes"], asked)
        fresh = pr.make_probe_item(probe["template"], seed0 + answered, earlier)
        if answerer:
            resp = answerer(answered, probe["template"], fresh["params"])
        else:
            resp = pr.persona_response(persona, "before", item(probe["template"], fresh["params"]))
        outcome = pr.classify_outcome(probe["template"], fresh["params"], resp["answer"], resp.get("dont_know", False))
        posterior = bayes.update(posterior, probe["outcomes"][outcome])
        asked.append(probe["id"])
        earlier.append(fresh["params"])
        answered += 1
    return posterior, answered


def test_every_prompt_placeholder_is_a_template_parameter():
    for probe in CATALOG["probes"]:
        fresh = pr.make_probe_item(probe["template"], 1, [])
        rendered = pr.render_prompt(probe["prompt"], fresh["params"])
        assert not re.search(r"\{\w+\}", rendered), (probe["id"], rendered)
    assert not re.search(r"\{\w+\}", pr.render_prompt(pr.DIAGNOSTIC_PROMPT, DEMO))


def test_both_students_give_the_same_wrong_answer_and_answer_evidence_does_not_separate_them():
    ra, post_a, claims_a = first_posteriors("P_REVERSED")
    rb, post_b, claims_b = first_posteriors("P_SAMPLE_SPACE")
    assert ra["answer"] == rb["answer"] == 0.75
    assert post_a == post_b and claims_a == claims_b
    assert abs(post_a["CONDITIONAL_REVERSED"] - post_a["WRONG_SAMPLE_SPACE"]) < 0.05
    assert abs(claims_a["CONDITIONAL_REVERSED"] - claims_a["WRONG_SAMPLE_SPACE"]) < 0.05
    assert not bayes.should_conclude(claims_a, probes_answered=0)


@pytest.mark.parametrize("persona,expected", [("P_REVERSED", "CONDITIONAL_REVERSED"), ("P_SAMPLE_SPACE", "WRONG_SAMPLE_SPACE")])
def test_probes_separate_the_two_students(persona, expected):
    _, _, posterior = first_posteriors(persona)
    final, answered = run_probes(persona, posterior)
    assert 1 <= answered <= 3
    top, _, _ = bayes.top_and_margin(final)
    assert top == expected
    assert bayes.should_conclude(final, answered)


def test_independence_persona_is_identified_without_ties():
    resp, _, posterior = first_posteriors("P_INDEPENDENCE")
    assert resp["answer"] != 0.75
    final, answered = run_probes("P_INDEPENDENCE", posterior)
    assert bayes.top_and_margin(final)[0] == "INDEPENDENCE_EXCLUSIVE_CONFUSION"


def test_dont_know_persona_ends_inconclusive():
    _, _, posterior = first_posteriors("P_DONT_KNOW")
    final, answered = run_probes("P_DONT_KNOW", posterior)
    assert answered == 3
    assert final == posterior  # dont_know carries no information
    assert not bayes.should_conclude(final, answered)


def test_unsystematic_answers_end_inconclusive_with_the_budget_used():
    _, _, posterior = first_posteriors("P_REVERSED")

    def scattered(n, template, params):  # skips one probe, then gives answers that fit no known error
        if n == 0:
            return pr.persona_response("P_DONT_KNOW", "before", item(template, params))
        return {"answer": -999, "dont_know": False}

    final, answered = run_probes(None, posterior, answerer=scattered)
    assert answered == 3
    assert not bayes.should_conclude(final, answered)
    _, top, margin = bayes.top_and_margin(final)
    assert top < bayes.TOP_MIN or margin < bayes.MARGIN_MIN

def _scale(cat, rng, spread=0.30):
    out = copy.deepcopy(cat)

    def jig(row):
        for k in row:
            row[k] = min(1.0, row[k] * (1 + rng.choice((-spread, spread))))

    for row in [*out["answer_likelihoods"].values(), *out["claim_likelihoods"].values()]:
        jig(row)
    for probe in out["probes"]:
        for name, row in probe["outcomes"].items():
            if name != "dont_know":
                jig(row)
    return out


@pytest.mark.parametrize("persona,expected", [("P_REVERSED", "CONDITIONAL_REVERSED"), ("P_SAMPLE_SPACE", "WRONG_SAMPLE_SPACE")])
def test_plus_minus_30_percent_scaling_keeps_the_top_code(persona, expected):
    for seed in range(30):
        cat = _scale(CATALOG, random.Random(seed))
        _, _, posterior = first_posteriors(persona, cat)
        final, _ = run_probes(persona, posterior, cat=cat)
        assert bayes.top_and_margin(final)[0] == expected, seed


def test_post_remediation_persona_that_kept_the_misconception_is_not_yet_shown():
    transfer = pr.make_transfer(21, [DEMO])
    for persona in ("P_REVERSED_RETAINS", "P_SAMPLE_SPACE_RETAINS"):
        r = pr.persona_response(persona, "after", item(pr.TEMPLATE, transfer))
        score = pr.score_transfer(transfer, r["step_fields"], [])
        assert score["verdict"] == "not_yet_shown"
        assert not pr.verdict_is_correct(score["verdict"])
    for persona in ("P_REVERSED", "P_SAMPLE_SPACE", "P_INDEPENDENCE"):
        r = pr.persona_response(persona, "after", item(pr.TEMPLATE, transfer))
        assert pr.score_transfer(transfer, r["step_fields"], [])["verdict"] == "shown"


def test_transfer_item_differs_from_every_lesson_and_demo_item():
    seen = [DEMO, CATALOG["worked_example"]]
    transfer = pr.make_transfer(5, seen)
    for earlier in seen:
        assert all(transfer[k] != earlier[k] for k in ("n_ab", "n_a_nb", "n_na_b", "n_na_nb", "N", "ctx"))

