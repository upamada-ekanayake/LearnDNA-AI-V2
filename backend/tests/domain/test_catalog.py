import json
import re
from pathlib import Path

import pytest

CATALOG = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"
CODES = ["DERIV_ERROR", "UPDATE_DIRECTION", "LR_MISUSE", "ARITHMETIC_SLIP", "OTHER"]
BANNED = re.compile(r"\b(diagnosed|proven|certain|guaranteed)\b", re.IGNORECASE)


@pytest.fixture(scope="module")
def gd():
    return json.loads((CATALOG / "gradient_descent.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def sample():
    return json.loads((CATALOG / "sample_material.json").read_text(encoding="utf-8"))


def _strings(obj):
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from _strings(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _strings(v)


def test_schema_keys_present(gd):
    for key in ["id", "version", "author_estimated", "note", "template", "concept_keywords",
                "demo_problem", "worked_example", "hypotheses", "answer_likelihoods",
                "claim_likelihoods", "probes", "lessons"]:
        assert key in gd
    assert gd["author_estimated"] is True
    assert "author-estimated" in gd["note"]
    assert [p["id"] for p in gd["probes"]] == ["P_DERIV", "P_DIRECTION", "P_LR", "P_ARITH"]


def test_priors_sum_to_one_in_order(gd):
    assert [h["code"] for h in gd["hypotheses"]] == CODES
    assert sum(h["prior"] for h in gd["hypotheses"]) == pytest.approx(1.0, abs=1e-9)


def test_probe_columns_sum_to_one_excluding_dont_know(gd):
    for probe in gd["probes"]:
        rows = {k: v for k, v in probe["outcomes"].items() if k != "dont_know"}
        for code in CODES:
            assert sum(r[code] for r in rows.values()) == pytest.approx(1.0, abs=1e-9), (probe["id"], code)


def test_every_probe_has_dont_know_row_of_ones(gd):
    for probe in gd["probes"]:
        assert probe["outcomes"]["dont_know"] == {c: 1.0 for c in CODES}


def test_all_hypothesis_codes_present_everywhere(gd):
    tables = list(gd["answer_likelihoods"].values()) + list(gd["claim_likelihoods"].values())
    for probe in gd["probes"]:
        tables += list(probe["outcomes"].values())
    for t in tables:
        assert set(t) == set(CODES)
    assert set(gd["lessons"]) == set(CODES)


def test_demo_problem_math(gd):
    d = gd["demo_problem"]
    grad = 2 * (d["x0"] - d["c"])
    assert grad == 4
    assert d["x0"] - d["lr"] * grad == pytest.approx(4.6)


def test_worked_example_math_and_differs_from_demo(gd):
    w, d = gd["worked_example"], gd["demo_problem"]
    assert w["c"] != d["c"] and w["x0"] != d["x0"] and w["lr"] != d["lr"]
    g = 2 * (w["x0"] - w["c"])
    assert g == 6
    assert w["x0"] - w["lr"] * g == pytest.approx(2.5)
    assert w["steps_md"].strip()


def test_lessons_differ_and_are_within_word_limit(gd):
    bodies = [gd["lessons"][c]["body_md"] for c in CODES]
    assert len(set(bodies)) == 5
    assert len({gd["lessons"][c]["title"] for c in CODES}) == 5
    for c in CODES:
        lesson = gd["lessons"][c]
        assert len(lesson["body_md"].split()) <= 250, c
        assert "<" not in lesson["body_md"]
        assert len(lesson["practice"]) == 3
        for item in lesson["practice"]:
            assert item["template"] in {"derivative_at", "update_step", "step_size", "arithmetic"}
            assert item["hint"].strip()


def test_deriv_and_direction_lessons_teach_different_things(gd):
    deriv = gd["lessons"]["DERIV_ERROR"]["body_md"].lower()
    direction = gd["lessons"]["UPDATE_DIRECTION"]["body_md"].lower()
    assert "chain rule" in deriv and "chain rule" not in direction
    assert "opposite" in direction and "opposite" not in deriv


def test_no_banned_words_in_any_text(gd, sample):
    for doc in (gd, sample):
        for s in _strings(doc):
            assert not BANNED.search(s), s


def test_sample_quotes_are_verbatim_substrings(sample):
    pages = {p["page"]: p["text"] for p in sample["pages"]}
    assert len(pages) == 3
    for concept in sample["concepts"]:
        assert concept["source_refs"]
        for ref in concept["source_refs"]:
            assert ref["quote"] in pages[ref["page"]], concept["id"]


def test_sample_has_at_least_four_concepts_and_valid_target(sample):
    ids = [c["id"] for c in sample["concepts"]]
    assert 4 <= len(ids) <= 8
    assert len(set(ids)) == len(ids)
    assert sample["target_concept_id"] in ids


def test_sample_graph_acyclic_with_existing_prerequisites(sample):
    graph = {c["id"]: c["prerequisite_ids"] for c in sample["concepts"]}
    for prereqs in graph.values():
        for p in prereqs:
            assert p in graph
    state = {}

    def visit(n):
        assert state.get(n) != "active", f"cycle at {n}"
        if state.get(n) == "done":
            return
        state[n] = "active"
        for p in graph[n]:
            visit(p)
        state[n] = "done"

    for n in graph:
        visit(n)
