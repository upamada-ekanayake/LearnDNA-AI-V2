"""The probability catalog, its sample and the teach-back rubrics go through the generic loader and validators."""
import copy
import json
import shutil
from pathlib import Path

import pytest

from app.repositories.catalog import CatalogError, load_catalogs, validate_catalog

SRC = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"
PROB = json.loads((SRC / "probability.json").read_text(encoding="utf-8"))


@pytest.fixture
def cat_dir(tmp_path):
    d = tmp_path / "cat"
    shutil.copytree(SRC, d, ignore=shutil.ignore_patterns("__pycache__", "*.py"))
    return d


def test_shipped_files_load(cat_dir):
    cs = load_catalogs(cat_dir)
    assert cs.status == {"gradient_descent": "ok", "probability": "ok"}
    assert set(cs.samples) == {"gradient_descent", "probability"}
    assert cs.samples["probability"]["catalog_id"] == "probability"
    assert set(cs.teachback["families"]) >= {"gradient_descent", "probability"}
    assert cs.teachback_status == "ok"


def broken(mutate):
    data = copy.deepcopy(PROB)
    mutate(data)
    return data


def test_validate_accepts_the_shipped_catalog():
    validate_catalog(PROB, "probability.json")


@pytest.mark.parametrize("mutate,check", [
    (lambda d: d["probes"][0]["outcomes"].pop("dont_know"), "dont_know"),
    (lambda d: d["probes"][1]["outcomes"]["correct"].update(CONDITIONAL_REVERSED=0.5), "sum"),
    (lambda d: d["hypotheses"][0].update(prior=0.5), "priors"),
    (lambda d: d["lessons"]["OTHER"].update(body_md=" ".join(["word"] * 251)), "250 words"),
    (lambda d: d["labels"].pop("ARITHMETIC_SLIP"), "labels"),
    (lambda d: d["labels"]["OTHER"].pop("cause"), "labels"),
])
def test_validate_rejects(mutate, check):
    with pytest.raises(CatalogError) as err:
        validate_catalog(broken(mutate), "probability.json")
    assert check in err.value.check


def test_exactly_250_words_is_allowed():
    data = broken(lambda d: d["lessons"]["OTHER"].update(body_md=" ".join(["word"] * 250)))
    data["lessons"]["OTHER"]["title"] = ""
    validate_catalog(data, "probability.json")


def test_invalid_optional_probability_catalog_is_disabled_and_sample_dropped(cat_dir, caplog):
    data = copy.deepcopy(PROB)
    data["labels"].pop("OTHER")
    (cat_dir / "probability.json").write_text(json.dumps(data), encoding="utf-8")
    with caplog.at_level("WARNING"):
        cs = load_catalogs(cat_dir)
    assert cs.status["probability"] == "disabled" and cs.get("probability") is None
    assert set(cs.samples) == {"gradient_descent"}


def test_invalid_teachback_file_is_disabled_not_fatal(cat_dir):
    (cat_dir / "teachback.json").write_text(json.dumps({"families": {"gradient_descent": {"essential_ideas": 3}}}),
                                            encoding="utf-8")
    cs = load_catalogs(cat_dir)
    assert cs.teachback_status == "disabled" and cs.teachback == {"version": 1, "families": {}}


def test_teachback_patterns_must_compile(cat_dir):
    data = json.loads((cat_dir / "teachback.json").read_text(encoding="utf-8"))
    data["families"]["probability"]["essential_ideas"][0]["patterns"] = ["(unclosed"]
    (cat_dir / "teachback.json").write_text(json.dumps(data), encoding="utf-8")
    assert load_catalogs(cat_dir).teachback_status == "disabled"


def test_missing_teachback_file_is_tolerated(cat_dir):
    (cat_dir / "teachback.json").unlink()
    cs = load_catalogs(cat_dir)
    assert cs.teachback_status == "missing" and cs.teachback["families"] == {}
