"""Only the canonical concept of each sample may map to a diagnosis catalog.

Prerequisite concepts (joint probability, reduced sample space, derivative, learning rate...) stay
source-based: the diagnosis checks conditional probability / the gradient descent update rule,
so claiming diagnosis support for a related concept would overstate what is validated.
"""
import json
from pathlib import Path

import pytest

from app.domain.concept_mapping import map_concept

CATALOG = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"


def load(name):
    return json.loads((CATALOG / name).read_text(encoding="utf-8"))


@pytest.mark.parametrize("sample,supported,family", [
    ("sample_material.json", {"update_rule"}, "gradient_descent"),
    ("sample_probability.json", {"conditional_probability"}, "probability"),
])
def test_only_the_canonical_concept_is_supported(sample, supported, family):
    rules = load("concept_map.json")
    got = {}
    for c in load(sample)["concepts"]:
        m = map_concept({k: c[k] for k in ("id", "name", "definition", "source_refs")}, rules)
        got[c["id"]] = m
    assert {cid for cid, m in got.items() if m["status"] == "supported"} == supported
    assert all(m["catalog_id"] == family for m in got.values() if m["status"] == "supported")
    for m in got.values():
        if m["status"] == "unsupported":
            assert m["catalog_id"] is None
