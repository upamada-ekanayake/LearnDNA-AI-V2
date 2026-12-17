"""Generic catalog loading by registered family, sample files, concept rules and the sessions.catalog_id migration."""
import json
import shutil
import sqlite3
from pathlib import Path

import pytest

from app.domain.families import registry
from app.repositories.catalog import CatalogError, load_catalogs
from app.repositories.concept_mappings import ConceptMappingRepository
from app.repositories.db import migrate
from app.repositories.sessions import SessionRepository

SRC = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"


class FakeFamily:
    id = "fake_family"
    template_id = "fake_template"


@pytest.fixture
def cat_dir(tmp_path):
    d = tmp_path / "cat"
    shutil.copytree(SRC, d, ignore=shutil.ignore_patterns("__pycache__", "*.py"))
    for extra in d.glob("*probability*.json"):
        extra.unlink()
    return d


@pytest.fixture
def fake_family():
    registry.register(FakeFamily())
    yield
    registry._REGISTERED.pop("fake_family", None)


def write_fake_catalog(d: Path, template="fake_template"):
    data = json.loads((d / "gradient_descent.json").read_text(encoding="utf-8"))
    data["id"], data["template"] = "fake_family", template
    (d / "fake_family.json").write_text(json.dumps(data), encoding="utf-8")
    sample = json.loads((d / "sample_material.json").read_text(encoding="utf-8"))
    sample["catalog_id"] = "fake_family"
    (d / "sample_fake_family.json").write_text(json.dumps(sample), encoding="utf-8")


def test_optional_catalog_with_registered_family_loads_with_its_sample(cat_dir, fake_family):
    write_fake_catalog(cat_dir)
    cs = load_catalogs(cat_dir)
    assert cs.status["fake_family"] == "ok" and cs.get("fake_family") is not None
    assert set(cs.samples) == {"gradient_descent", "fake_family"}


def test_catalog_without_registered_family_is_disabled(cat_dir):
    write_fake_catalog(cat_dir)
    cs = load_catalogs(cat_dir)
    assert cs.status["fake_family"] == "disabled" and cs.get("fake_family") is None
    assert set(cs.samples) == {"gradient_descent"}  # its sample is dropped with it


def test_catalog_template_must_match_the_family(cat_dir, fake_family, caplog):
    write_fake_catalog(cat_dir, template="gd_quadratic")
    with caplog.at_level("WARNING"):
        cs = load_catalogs(cat_dir)
    assert cs.status["fake_family"] == "disabled" and "template" in caplog.text


def test_missing_concept_map_is_tolerated_and_reported(cat_dir):
    (cat_dir / "concept_map.json").unlink()
    cs = load_catalogs(cat_dir)
    assert cs.rules_status == "missing" and cs.rules["families"] == {}


def test_invalid_concept_map_is_disabled_not_fatal(cat_dir):
    (cat_dir / "concept_map.json").write_text(json.dumps({"families": []}), encoding="utf-8")
    cs = load_catalogs(cat_dir)
    assert cs.rules_status == "disabled" and cs.rules["families"] == {}


def test_required_sample_missing_refuses_start(cat_dir):
    (cat_dir / "sample_material.json").unlink()
    with pytest.raises(CatalogError):
        load_catalogs(cat_dir)


def test_migration_adds_catalog_id_to_an_old_sessions_table(tmp_path):
    db = tmp_path / "old.sqlite3"
    conn = sqlite3.connect(db)
    conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, created_at REAL NOT NULL,"
                 " last_active_at REAL NOT NULL, mode TEXT NOT NULL DEFAULT 'diagnose', llm_mode TEXT NOT NULL,"
                 " state TEXT NOT NULL, target_concept_id TEXT, language TEXT NOT NULL DEFAULT 'en', persona TEXT)")
    conn.execute("INSERT INTO sessions VALUES ('s','h',1,1,'diagnose','rules_only','CREATED',NULL,'en',NULL)")
    conn.commit()
    conn.close()
    migrate(db)
    repo = SessionRepository(db)
    assert repo.get("s").catalog_id is None
    repo.set_catalog("s", "gradient_descent")
    assert repo.get("s").catalog_id == "gradient_descent"


def test_mapping_repository_roundtrip_replace_and_confirm(tmp_path):
    db = str(tmp_path / "m.sqlite3")
    migrate(db)
    sid, _ = SessionRepository(db).create("rules_only")
    repo = ConceptMappingRepository(db)
    first = {"concept_id": "a", "status": "ambiguous", "catalog_id": None, "canonical_concept_id": None,
             "confidence": 0.5, "candidates": [{"catalog_id": "gradient_descent", "confidence": 0.5}],
             "evidence": [{"page": 1, "quote": "q"}], "reasons": ["r"]}
    repo.replace_all(sid, [first])
    got = repo.get(sid, "a")
    assert got["confirmed"] is False and got["evidence"] == [{"page": 1, "quote": "q"}]
    repo.confirm(sid, "a", "gradient_descent", "update_rule")
    assert repo.get(sid, "a")["confirmed"] is True and repo.get(sid, "a")["catalog_id"] == "gradient_descent"
    repo.replace_all(sid, [{**first, "concept_id": "b"}])
    assert list(repo.list(sid)) == ["b"] and repo.get(sid, "a") is None
    assert repo.get(sid, "zzz") is None


def test_auxiliary_data_files_are_not_treated_as_catalogs(cat_dir):
    (cat_dir / "teachback.json").write_text(json.dumps({"rubric": []}), encoding="utf-8")
    cs = load_catalogs(cat_dir)
    assert "teachback" not in cs.status and "concept_map" not in cs.status
