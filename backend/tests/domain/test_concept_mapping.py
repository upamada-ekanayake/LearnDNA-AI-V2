"""Concept-to-catalog mapping rules: pure, deterministic, no model."""
import copy

import pytest

from app.domain.concept_mapping import map_all, map_concept

GD = {
    "canonical_concept_id": "update_rule",
    "canonical_name": "Gradient descent update rule",
    "aliases": ["gradient descent update", "gradient descent step", "steepest descent step",
                "gradient descent", "parameter update rule"],
    "strong_aliases": ["gradient descent", "steepest descent", "gradient descent update rule"],
    "context_terms": ["learning rate", "gradient", "derivative", "minimum", "loss", "alpha", "theta", "step"],
    "min_context_terms": 2,
    "formula_patterns": [r"theta\s*:?=\s*theta\s*-\s*alpha", r"x_?new\s*=\s*x_?old\s*-\s*lr"],
    "exclude_terms": ["gradient boosting"],
    "variant_terms": ["stochastic", "mini-batch", "momentum"],
    "supported_threshold": 0.7,
    "ambiguous_margin": 0.15,
}
PROB = {
    "canonical_concept_id": "conditional_probability",
    "canonical_name": "Conditional probability",
    "aliases": ["conditional probability", "bayes rule", "parameter update rule"],
    "strong_aliases": ["conditional probability"],
    "context_terms": ["probability", "event", "sample space", "given", "denominator"],
    "min_context_terms": 2,
    "formula_patterns": [r"p\(a\s*\|\s*b\)"],
    "exclude_terms": [],
    "variant_terms": [],
    "supported_threshold": 0.7,
    "ambiguous_margin": 0.15,
}
RULES = {"version": 1, "families": {"gradient_descent": GD, "probability": PROB}}


def concept(name, definition, quotes=(), cid="c1"):
    return {"id": cid, "name": name, "definition": definition,
            "source_refs": [{"page": i + 1, "quote": q} for i, q in enumerate(quotes)]}


def test_exact_gradient_descent_is_supported():
    m = map_concept(concept(
        "Gradient descent update rule",
        "x_new = x_old - lr * gradient. Each step moves against the gradient scaled by the learning rate.",
        ["x_new = x_old - lr * gradient"]), RULES)
    assert m["status"] == "supported"
    assert m["catalog_id"] == "gradient_descent" and m["canonical_concept_id"] == "update_rule"
    assert 0.7 <= m["confidence"] <= 1.0
    assert m["candidates"][0]["catalog_id"] == "gradient_descent"


@pytest.mark.parametrize("name,definition", [
    ("Gradient Descent", "Move against the gradient by the learning rate to reach a minimum of the loss."),
    ("gradient-descent update rule", "Subtract the learning rate times the gradient from the parameter."),
    ("Steepest descent step", "Take a step downhill: derivative times learning rate, to reduce the loss."),
    ("GRADIENT DESCENT PARAMETER UPDATE", "Update parameters using the gradient and the learning rate alpha."),
])
def test_terminology_variants_and_capitalization(name, definition):
    m = map_concept(concept(name, definition), RULES)
    assert (m["status"], m["catalog_id"]) == ("supported", "gradient_descent"), m


def test_unicode_formula_with_learning_rate_alpha():
    m = map_concept(concept(
        "Parameter update", "Gradient descent: θ := θ − α∇L(θ), where α is the learning rate.",
        ["θ := θ − α∇L(θ)"]), RULES)
    assert m["status"] == "supported" and m["catalog_id"] == "gradient_descent"


@pytest.mark.parametrize("name,definition", [
    ("Gradient boosting", "An ensemble method that fits trees to the gradient of the loss with a learning rate."),
    ("Convergence", "Points settle near a minimum, where the gradient is close to zero."),
    ("Derivative", "The rate at which a function's output changes with its input."),
    ("Probability density", "A function whose integral over a region gives a probability."),
    ("Learning rate", "A small positive number that scales each step."),
])
def test_unrelated_or_noise_is_unsupported(name, definition):
    m = map_concept(concept(name, definition), RULES)
    assert m["status"] == "unsupported" and m["catalog_id"] is None and m["canonical_concept_id"] is None
    assert m["evidence"] == []


def test_exclude_term_wins_over_alias():
    m = map_concept(concept("Gradient boosting and gradient descent",
                            "Trees fit the gradient of the loss with a learning rate."), RULES)
    assert m["status"] == "unsupported"
    assert any("exclu" in r.lower() for r in m["reasons"])


@pytest.mark.parametrize("name", ["Stochastic gradient descent", "Mini-batch gradient descent", "Gradient descent with momentum"])
def test_variants_are_ambiguous(name):
    m = map_concept(concept(name, "Uses the gradient and a learning rate to reduce the loss."), RULES)
    assert m["status"] == "ambiguous"
    assert any("variant" in r.lower() for r in m["reasons"])
    assert m["candidates"] and m["candidates"][0]["catalog_id"] == "gradient_descent"


def test_alias_without_context_is_ambiguous_never_supported():
    m = map_concept(concept("Gradient descent", "An optimization idea."), RULES)
    assert m["status"] == "ambiguous"
    assert m["confidence"] < 0.7
    assert any("context" in r.lower() for r in m["reasons"])


def test_two_families_within_margin_is_ambiguous_with_both_candidates():
    m = map_concept(concept("Parameter update rule",
                            "Uses the gradient, the learning rate, the probability of an event given data."), RULES)
    assert m["status"] == "ambiguous"
    assert {c["catalog_id"] for c in m["candidates"]} == {"gradient_descent", "probability"}
    assert m["catalog_id"] is None


def test_conditional_probability_maps_to_probability_family():
    m = map_concept(concept("Conditional probability",
                            "P(A | B) is the probability of event A given B, using sample space B."), RULES)
    assert (m["status"], m["catalog_id"]) == ("supported", "probability")


def test_evidence_is_verbatim_and_only_matching_refs():
    quotes = ["x_new = x_old - lr * gradient", "Page footer: all rights reserved."]
    m = map_concept(concept("Gradient descent update rule", "Subtract lr times the gradient, learning rate.",
                            quotes), RULES)
    assert m["status"] == "supported"
    assert m["evidence"] == [{"page": 1, "quote": quotes[0]}]


def test_confidence_range_and_deterministic():
    c = concept("Gradient descent", "Move against the gradient with a small learning rate.", ["gradient descent"])
    first = map_concept(c, RULES)
    again = map_concept(copy.deepcopy(c), copy.deepcopy(RULES))
    assert first == again and 0.0 <= first["confidence"] <= 1.0


def test_map_all_keeps_order_and_ids():
    cs = [concept("Convergence", "x", cid="a"),
          concept("Gradient descent", "Uses the gradient and the learning rate.", cid="b")]
    out = map_all(cs, RULES)
    assert [m["concept_id"] for m in out] == ["a", "b"]
    assert [m["status"] for m in out] == ["unsupported", "supported"]


def test_advisory_cannot_raise_status():
    c = concept("Gradient descent", "An optimization idea.")
    base = map_concept(c, RULES)
    boosted = map_concept(c, RULES, advisory_suggestions=[{"catalog_id": "gradient_descent", "confidence": 1.0}])
    assert base["status"] == boosted["status"] == "ambiguous"
    assert boosted["confidence"] <= base["confidence"]
    unrelated = concept("Convergence", "Points settle near a minimum.")
    out = map_concept(unrelated, RULES, advisory_suggestions=[{"catalog_id": "gradient_descent", "confidence": 1.0}])
    assert out["status"] == "unsupported" and out["catalog_id"] is None


def test_advisory_disagreement_lowers_confidence_and_adds_reason():
    c = concept("Gradient descent update rule", "Subtract the learning rate times the gradient.")
    base = map_concept(c, RULES)
    out = map_concept(c, RULES, advisory_suggestions=[{"catalog_id": "probability", "confidence": 0.9}])
    assert out["confidence"] < base["confidence"]
    assert len(out["reasons"]) > len(base["reasons"])


def test_unknown_rules_shape_does_not_crash():
    assert map_concept(concept("Gradient descent", "x"), {"version": 1, "families": {}})["status"] == "unsupported"
    bad = {"version": 1, "families": {"gd": {**GD, "formula_patterns": ["("]}}}
    assert map_concept(concept("Gradient descent", "learning rate gradient"), bad)["status"] in ("supported", "ambiguous")
