"""The mapper run against the shipped catalog/concept_map.json (the rules the app really uses)."""
import json
from pathlib import Path

import pytest

from app.domain.concept_mapping import map_all, map_concept

RULES = json.loads((Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog" / "concept_map.json")
                   .read_text(encoding="utf-8"))


def c(name, definition, quotes=(), cid="x"):
    return {"id": cid, "name": name, "definition": definition,
            "source_refs": [{"page": 1, "quote": q} for q in quotes]}


@pytest.mark.parametrize("name,definition,quotes", [
    ("Gradient descent update rule", "x_new = x_old - lr * gradient. Each step moves against the gradient by the "
     "learning rate.", ["x_new = x_old - lr * gradient"]),
    ("Gradient Descent", "Repeatedly move against the gradient, scaled by the learning rate, to reach a minimum.", []),
    ("gradient-descent update rule", "Subtract the learning rate times the gradient from the parameter.", []),
    ("Steepest descent step", "Take a step against the derivative, sized by the learning rate, to reduce the loss.", []),
    ("Gradient descent parameter update", "Updates a parameter by subtracting the learning rate alpha times the "
     "gradient of the loss.", []),
    ("Parameter update", "θ := θ − α∇L(θ), where α is the learning rate.", ["θ := θ − α∇L(θ)"]),
])
def test_gradient_descent_wordings_are_supported(name, definition, quotes):
    m = map_concept(c(name, definition, quotes), RULES)
    assert (m["status"], m["catalog_id"], m["canonical_concept_id"]) == ("supported", "gradient_descent", "update_rule"), m


@pytest.mark.parametrize("name,definition", [
    ("Gradient boosting", "An ensemble method that fits trees to the gradient of the loss."),
    ("Convergence", "Points settle near a minimum, where the gradient is close to zero."),
    ("Derivative", "The rate at which a function's output changes with its input."),
    ("Probability density", "A function whose integral over a region gives a probability."),
    ("Learning rate", "A small positive number that scales each step."),
    ("Gradient", "The collection of derivatives with respect to each input."),
    ("Power rule and chain rule", "The derivative of u^2 is 2u."),
    ("CSS linear gradient", "A background that fades between colors."),
])
def test_noise_is_unsupported(name, definition):
    m = map_concept(c(name, definition), RULES)
    assert m["status"] == "unsupported" and m["catalog_id"] is None, m


@pytest.mark.parametrize("name", ["Stochastic gradient descent", "Gradient descent with momentum",
                                  "Mini-batch gradient descent"])
def test_variants_are_ambiguous_when_listed_by_the_rules(name):
    m = map_concept(c(name, "Uses the gradient and a learning rate to reduce the loss."), RULES)
    assert m["status"] in ("ambiguous", "unsupported")
    assert m["status"] != "supported"


def test_sample_material_maps_only_update_rule():
    sample = json.loads((Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"
                         / "sample_material.json").read_text(encoding="utf-8"))
    concepts = [{"id": k["id"], "name": k["name"], "definition": k["definition"],
                 "source_refs": [{"page": r["page"], "quote": r["quote"]} for r in k["source_refs"]]}
                for k in sample["concepts"]]
    got = {m["concept_id"]: m["status"] for m in map_all(concepts, RULES)}
    assert [k for k, v in got.items() if v == "supported"] == ["update_rule"]
    assert set(got.values()) == {"supported", "unsupported"}
