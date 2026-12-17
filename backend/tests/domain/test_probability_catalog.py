import json
import re
from fractions import Fraction
from pathlib import Path

import pytest

from app.domain import probability as pr

CATALOG = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"
CODES = ["CONDITIONAL_REVERSED", "WRONG_SAMPLE_SPACE", "INDEPENDENCE_EXCLUSIVE_CONFUSION", "ARITHMETIC_SLIP", "OTHER"]
BANNED = re.compile(r"\b(diagnosed|proven|certain|guaranteed)\b", re.IGNORECASE)
PROBE_IDS = ["P_SPACE", "P_REVERSE", "P_INDEP", "P_ARITH"]


@pytest.fixture(scope="module")
def cat():
    return json.loads((CATALOG / "probability.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def sample():
    return json.loads((CATALOG / "sample_probability.json").read_text(encoding="utf-8"))


def _strings(obj):
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from _strings(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _strings(v)


def test_schema_keys_present(cat):
    for key in ["id", "version", "author_estimated", "note", "template", "concept_keywords", "demo_problem",
                "worked_example", "hypotheses", "answer_likelihoods", "claim_likelihoods", "probes", "lessons", "labels"]:
        assert key in cat
    assert cat["id"] == "probability" and cat["template"] == pr.TEMPLATE
    assert cat["author_estimated"] is True and "author-estimated" in cat["note"]
    assert [p["id"] for p in cat["probes"]] == PROBE_IDS
    assert len(cat["probes"]) >= 4


def test_priors_sum_to_one_in_order(cat):
    assert [h["code"] for h in cat["hypotheses"]] == CODES
    assert sum(h["prior"] for h in cat["hypotheses"]) == pytest.approx(1.0, abs=1e-9)
    for h in cat["hypotheses"]:
        assert h["label"].strip() and h["description"].strip()


def test_probe_columns_sum_to_one_excluding_dont_know(cat):
    for probe in cat["probes"]:
        rows = {k: v for k, v in probe["outcomes"].items() if k != "dont_know"}
        for code in CODES:
            assert sum(r[code] for r in rows.values()) == pytest.approx(1.0, abs=1e-9), (probe["id"], code)


def test_every_probe_has_dont_know_row_of_ones(cat):
    for probe in cat["probes"]:
        assert probe["outcomes"]["dont_know"] == {c: 1.0 for c in CODES}


def test_all_hypothesis_codes_present_everywhere(cat):
    tables = list(cat["answer_likelihoods"].values()) + list(cat["claim_likelihoods"].values())
    for probe in cat["probes"]:
        tables += list(probe["outcomes"].values())
    for t in tables:
        assert set(t) == set(CODES)
    assert set(cat["lessons"]) == set(CODES)
    assert set(cat["labels"]) == set(CODES)


def test_every_outcome_class_is_one_the_code_can_produce(cat):
    produced = {
        "P_SPACE": {"correct", "whole_group", "complement_group", "other_wrong"},
        "P_REVERSE": {"correct", "reversed", "whole_sample", "complement_sample", "marginal", "other_wrong"},
        "P_INDEP": {"correct", "zero", "product_only", "other_wrong"},
        "P_ARITH": {"correct", "other_wrong"},
    }
    for probe in cat["probes"]:
        assert set(probe["outcomes"]) - {"dont_know"} == produced[probe["id"]]
    assert set(cat["answer_likelihoods"]) == {"reversed", "whole_sample", "complement_sample", "independence_product",
                                              "exclusive_sum", "ambiguous_wrong", "other_wrong"}
    assert set(cat["claim_likelihoods"]) == {"denominator_event_a", "denominator_other_group", "denominator_ambiguous",
                                             "marginal_counts", "counts_wrong", "ratio_slip"}


def test_each_hypothesis_is_the_favoured_cause_of_some_evidence(cat):
    for code in CODES[:3]:
        favoured = [k for k, row in {**cat["answer_likelihoods"], **cat["claim_likelihoods"]}.items()
                    if max(row, key=row.get) == code]
        assert favoured, code


def test_demo_problem_math(cat):
    d = cat["demo_problem"]
    assert d["N"] == sum(d[k] for k in ("n_ab", "n_a_nb", "n_na_b", "n_na_nb"))
    assert pr.truth(pr.TEMPLATE, d) == 0.5
    # the two misconceptions give the same wrong value
    a, b = d["n_ab"] + d["n_a_nb"], d["n_ab"] + d["n_na_b"]
    not_b = d["n_a_nb"] + d["n_na_nb"]
    assert Fraction(d["n_ab"], a) == Fraction(d["n_ab"], not_b) == Fraction(3, 4)
    assert Fraction(d["n_ab"], b) == Fraction(1, 2)


def test_worked_example_math_and_differs_from_demo(cat):
    w, d = cat["worked_example"], cat["demo_problem"]
    for k in ("n_ab", "n_a_nb", "n_na_b", "n_na_nb", "N", "ctx"):
        assert w[k] != d[k], k
    assert w["N"] == sum(w[k] for k in ("n_ab", "n_a_nb", "n_na_b", "n_na_nb"))
    assert pr.truth(pr.TEMPLATE, w) == pytest.approx(0.6)
    assert w["steps_md"].strip()
    assert "0.6" in w["steps_md"]


def test_lessons_differ_and_are_within_word_limit(cat):
    bodies = [cat["lessons"][c]["body_md"] for c in CODES]
    assert len(set(bodies)) == 5
    assert len({cat["lessons"][c]["title"] for c in CODES}) == 5
    for c in CODES:
        lesson = cat["lessons"][c]
        body = lesson["body_md"]
        assert len(body.split()) <= 250, c
        assert "<" not in body and "$" not in body and "\\" not in body
        assert len(lesson["practice"]) == 3
        for it in lesson["practice"]:
            assert it["template"] in {pr.TEMPLATE, *pr.PROBE_TEMPLATES}
            assert it["hint"].strip()


def test_lessons_teach_different_things(cat):
    rev = cat["lessons"]["CONDITIONAL_REVERSED"]["body_md"].lower()
    ss = cat["lessons"]["WRONG_SAMPLE_SPACE"]["body_md"].lower()
    ind = cat["lessons"]["INDEPENDENCE_EXCLUSIVE_CONFUSION"]["body_md"].lower()
    assert "order" in rev and "order" not in ss
    assert "reduced sample space" in ss
    assert "mutually exclusive" in ind and "independent" in ind
    for body in (rev, ss, ind):
        assert "P(A | B) = P(A and B) / P(B)".lower() in body or "p(a | b)" in body


def test_labels_are_student_friendly(cat):
    for code, lab in cat["labels"].items():
        assert lab["cause"].strip() and lab["description"].strip()
        assert "_" not in lab["cause"]
        assert lab["description"].strip().endswith(".")


def test_practice_items_render_for_every_template(cat):
    for code in CODES:
        for it in cat["lessons"][code]["practice"]:
            item = pr.make_probe_item(it["template"], 11, [cat["worked_example"]]) if it["template"] != pr.TEMPLATE \
                else {"params": pr.make_diagnostic(11, [cat["worked_example"]])}
            assert pr.truth(it["template"], item["params"]) is not None


def test_no_banned_words_in_any_text(cat, sample):
    for doc in (cat, sample):
        for s in _strings(doc):
            assert not BANNED.search(s), s


def test_sample_quotes_are_verbatim_substrings(sample):
    pages = {p["page"]: p["text"] for p in sample["pages"]}
    assert len(pages) == 3
    for concept in sample["concepts"]:
        assert concept["source_refs"]
        for ref in concept["source_refs"]:
            assert ref["quote"] in pages[ref["page"]], concept["id"]


def test_sample_has_valid_concepts_and_target(sample):
    ids = [c["id"] for c in sample["concepts"]]
    assert 6 <= len(ids) <= 8 and len(set(ids)) == len(ids)
    assert sample["target_concept_id"] in ids
    assert sample["target_concept_id"] == "conditional_probability"
    assert sample["catalog_id"] == "probability"
    assert sample["title"].strip()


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
