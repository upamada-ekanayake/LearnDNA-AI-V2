"""Integration: the shipped catalog JSON driven through the real domain engine (no hand-built dicts)."""
import json
import re
from pathlib import Path

import pytest

from app.domain import bayes, demo, problems

CATALOG = json.loads(
    (Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog" / "gradient_descent.json")
    .read_text(encoding="utf-8")
)
DEMO = CATALOG["demo_problem"]
PRIORS = {h["code"]: h["prior"] for h in CATALOG["hypotheses"]}


def first_answer_posterior(persona):
    resp = demo.persona_response(persona, "before", {"kind": "gd_quadratic", "params": DEMO})
    post = bayes.update(PRIORS, CATALOG["answer_likelihoods"][problems.answer_class(DEMO, resp["answer"])])
    f = resp["step_fields"]
    pattern = problems.claim_pattern(DEMO, f.get("derivative"), f.get("operation"), f.get("result"))
    after_claims = bayes.update(post, CATALOG["claim_likelihoods"][pattern]) if pattern else post
    return resp, post, after_claims


def run_probe(persona, posterior, asked, earlier, seed):
    probe = bayes.select_probe(posterior, CATALOG["probes"], asked)
    item = problems.make_probe_item(probe["template"], seed, earlier)
    resp = demo.persona_response(persona, "before", {"kind": probe["template"], "params": item["params"]})
    outcome = problems.classify_outcome(probe["template"], item["params"], resp["answer"], resp.get("dont_know", False))
    return probe, item, bayes.update(posterior, probe["outcomes"][outcome])


def test_every_prompt_placeholder_is_a_template_parameter():
    for probe in CATALOG["probes"]:
        item = problems.make_probe_item(probe["template"], 1, [])
        rendered = problems.render_prompt(probe["prompt"], item["params"])
        assert not re.search(r"\{\w+\}", rendered), (probe["id"], rendered)


@pytest.mark.parametrize("persona", ["A", "B"])
def test_same_wrong_answer_and_equal_posteriors_from_answer_alone(persona):
    resp, post, _ = first_answer_posterior(persona)
    assert float(resp["answer"]) == pytest.approx(5.4)
    assert post["DERIV_ERROR"] == pytest.approx(post["UPDATE_DIRECTION"])
    assert not bayes.should_conclude(post, probes_answered=0)


@pytest.mark.parametrize("persona,expected", [("A", "DERIV_ERROR"), ("B", "UPDATE_DIRECTION")])
def test_real_catalog_separates_the_two_students(persona, expected):
    resp, _, posterior = first_answer_posterior(persona)
    assert not bayes.should_conclude(posterior, probes_answered=0)
    asked, earlier, answered = [], [DEMO], 0
    while answered < 3 and not (answered and bayes.should_conclude(posterior, answered)):
        probe, item, posterior = run_probe(persona, posterior, asked, earlier, seed=answered + 7)
        asked.append(probe["id"])
        earlier.append(item["params"])
        answered += 1
    top, _, _ = bayes.top_and_margin(posterior)
    assert top == expected
    assert bayes.should_conclude(posterior, answered)


def test_lessons_for_the_two_causes_differ():
    assert CATALOG["lessons"]["DERIV_ERROR"]["body_md"] != CATALOG["lessons"]["UPDATE_DIRECTION"]["body_md"]
