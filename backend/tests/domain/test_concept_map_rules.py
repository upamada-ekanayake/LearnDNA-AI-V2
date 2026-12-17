"""Structure and content checks for catalog/concept_map.json (rules consumed by the backend mapper)."""
import json
import re
import unicodedata
from pathlib import Path

import pytest

CATALOG = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"
LIST_KEYS = ("aliases", "strong_aliases", "context_terms", "formula_patterns", "exclude_terms", "variant_terms")
CHAR_MAP = {"\u2212": "-", "\u2013": "-", "\u2014": "-", "\u2010": "-", "\u2011": "-",
            "\u03b1": " alpha ", "\u03b7": " eta ", "\u03b8": " theta ", "\u2207": " grad ", "\u2254": ":="}


def light(text: str) -> str:
    """Same light normalisation the mapper applies to source text before formula patterns."""
    out = text.casefold()
    for src, dst in CHAR_MAP.items():
        out = out.replace(src, dst)
    return re.sub(r"\s+", " ", out).strip()


def words(text: str) -> str:
    return re.sub(r"[^0-9a-z]+", " ", light(text)).strip()


@pytest.fixture(scope="module")
def rules():
    return json.loads((CATALOG / "concept_map.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def fam(rules):
    return rules["families"]


def test_top_level_shape(rules):
    assert rules["version"] == 1
    assert set(rules["families"]) == {"gradient_descent", "probability"}


def test_family_shape(fam):
    expect_id = {"gradient_descent": "update_rule", "probability": "conditional_probability"}
    for name, f in fam.items():
        assert f["canonical_concept_id"] == expect_id[name]
        assert f["canonical_name"].strip()
        for k in LIST_KEYS:
            assert isinstance(f[k], list), (name, k)
            assert all(isinstance(v, str) and v.strip() for v in f[k]), (name, k)
        assert f["aliases"] and f["strong_aliases"] and f["context_terms"] and f["variant_terms"] and f["exclude_terms"]
        assert f["formula_patterns"]
        assert f["min_context_terms"] == 2
        assert 0 < f["supported_threshold"] <= 1 and f["supported_threshold"] == 0.7
        assert 0 < f["ambiguous_margin"] < 0.5 and f["ambiguous_margin"] == 0.15


def test_catalog_ids_match_the_catalog_files(fam):
    for name in fam:
        cat = json.loads((CATALOG / f"{name}.json").read_text(encoding="utf-8"))
        assert cat["id"] == name


def test_regexes_compile_and_are_not_empty_matchers(fam):
    for name, f in fam.items():
        for p in f["formula_patterns"]:
            rx = re.compile(p, re.IGNORECASE)
            assert not rx.search(""), (name, p)
            assert not rx.search("the weather is sunny today"), (name, p)


def test_formula_patterns_match_real_notation(fam):
    gd = [re.compile(p, re.IGNORECASE) for p in fam["gradient_descent"]["formula_patterns"]]
    positives = ["x_new = x_old - lr * gradient", "θ ← θ − α ∇J(θ)", "theta := theta - alpha * grad",
                 "w = w - eta * dL/dw", "x_{t+1} = x_t - α ∇f(x_t)", "x ← x − η∇f(x)", "θ ≔ θ − α∇θ J(θ)",
                 "w_new = w_old - learning rate * gradient"]
    for text in positives:
        assert any(r.search(light(text)) for r in gd), text
    for text in ["x = 5 - 3 * 2", "f(x) = (x - 3)^2", "the gradient of a vector field", "a = b - c"]:
        assert not any(r.search(light(text)) for r in gd), text
    pr = [re.compile(p, re.IGNORECASE) for p in fam["probability"]["formula_patterns"]]
    positives = ["P(A|B) = P(A and B) / P(B)", "P(A | B)", "p(a∣b)", "P(A ∩ B) / P(B)", "the probability of rain given that it is cloudy",
                 "probability of A given B"]
    for text in positives:
        assert any(r.search(light(text).replace("\u2223", "|")) for r in pr), text
    for text in ["P(A) = 0.4", "the probability is high", "x | y in bash"]:
        assert not any(r.search(light(text)) for r in pr), text


def test_terms_are_lowercase_and_normalisation_is_stable(fam):
    for name, f in fam.items():
        for k in ("aliases", "strong_aliases", "context_terms", "exclude_terms", "variant_terms"):
            for term in f[k]:
                assert term == term.casefold(), (name, k, term)
                assert term == unicodedata.normalize("NFKC", term), (name, k, term)
                assert light(term) == term or "\u2212" in term or any(c in term for c in CHAR_MAP), (name, k, term)
                assert words(term), (name, k, term)  # still has letters or digits after normalisation


def test_strong_aliases_are_aliases(fam):
    for name, f in fam.items():
        assert set(f["strong_aliases"]) <= set(f["aliases"]), name


def test_no_duplicates_within_a_family(fam):
    for name, f in fam.items():
        for k in ("aliases", "strong_aliases", "context_terms", "exclude_terms", "variant_terms"):
            normalised = [words(t) for t in f[k]]
            assert len(normalised) == len(set(normalised)), (name, k)


def test_no_alias_or_variant_is_shared_between_families(fam):
    def bag(f):
        return {words(t) for k in ("aliases", "variant_terms") for t in f[k]}
    assert not (bag(fam["gradient_descent"]) & bag(fam["probability"]))
    gd, pr = fam["gradient_descent"], fam["probability"]
    assert not ({words(t) for t in gd["exclude_terms"]} & {words(t) for t in pr["aliases"]})
    assert not ({words(t) for t in pr["exclude_terms"]} & {words(t) for t in gd["aliases"]})


def test_variants_are_not_also_aliases_of_the_same_family(fam):
    for name, f in fam.items():
        assert not ({words(t) for t in f["aliases"]} & {words(t) for t in f["variant_terms"]}), name


def test_required_vocabulary_is_covered(fam):
    gd = {words(t) for t in fam["gradient_descent"]["aliases"]}
    for term in ("gradient descent", "steepest descent", "parameter update", "weight update", "update rule"):
        assert term in gd, term
    assert "learning rate" in {words(t) for t in fam["gradient_descent"]["context_terms"]}
    ctx = {words(t) for t in fam["gradient_descent"]["context_terms"]}
    assert {"alpha", "eta", "theta"} <= ctx  # greek letters survive normalisation as words
    pr = {words(t) for t in fam["probability"]["aliases"]}
    for term in ("conditional probability", "given that", "p a b"):
        assert term in pr, term
    # Prerequisite ideas count as context evidence only; they must not be aliases that map supported.
    pctx = {words(t) for t in fam["probability"]["context_terms"]}
    for term in ("reduced sample space", "joint"):
        assert term in pctx, term
    for term in ("reduced sample space", "joint probability"):
        assert term not in pr, term
    variants = {words(t) for t in fam["probability"]["variant_terms"]}
    assert "bayes theorem" in variants  # related but different: ambiguous, not supported
    assert "bayes theorem" not in pr
    assert {"stochastic gradient descent"} <= {words(t) for t in fam["gradient_descent"]["variant_terms"]}


def test_exclusions_cover_common_false_friends(fam):
    gd = {words(t) for t in fam["gradient_descent"]["exclude_terms"]}
    assert {"gradient boosting", "css gradient"} <= gd
    pr = {words(t) for t in fam["probability"]["exclude_terms"]}
    assert {"probability density", "conditional statement"} <= pr


def test_strong_alias_never_hides_inside_an_exclude_term(fam):
    for name, f in fam.items():
        for strong in f["strong_aliases"]:
            for ex in f["exclude_terms"]:
                assert f" {words(strong)} " not in f" {words(ex)} ", (name, strong, ex)
