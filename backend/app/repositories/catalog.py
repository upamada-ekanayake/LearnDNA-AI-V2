"""Catalog loader. JSON files are read here and passed to the domain as plain objects."""
from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.domain.families import find_family

log = logging.getLogger("learndna.catalog")

REQUIRED = ("gradient_descent",)
SAMPLE_FILE = "sample_material.json"  # the gradient descent sample; other families use sample_<id>.json
CONCEPT_MAP_FILE = "concept_map.json"
DEFAULT_SAMPLE_CATALOG = "gradient_descent"
TEACHBACK_FILE = "teachback.json"
AUXILIARY_FILES = (CONCEPT_MAP_FILE, TEACHBACK_FILE)  # data files that are not diagnosis catalogs
TOLERANCE = 1e-6
MAX_LESSON_WORDS = 250


class CatalogError(Exception):
    """A required catalog file is missing or invalid. The app must not start."""

    def __init__(self, file: str, check: str) -> None:
        super().__init__(f"catalog {file}: {check}")
        self.file = file
        self.check = check


@dataclass
class CatalogSet:
    catalogs: dict[str, dict[str, Any]] = field(default_factory=dict)
    status: dict[str, str] = field(default_factory=dict)
    sample: dict[str, Any] = field(default_factory=dict)  # the gradient descent sample (kept for older callers)
    samples: dict[str, dict[str, Any]] = field(default_factory=dict)  # catalog id -> sample material
    rules: dict[str, Any] = field(default_factory=lambda: {"version": 1, "families": {}})
    rules_status: str = "missing"
    teachback: dict[str, Any] = field(default_factory=lambda: {"version": 1, "families": {}})
    teachback_status: str = "missing"

    def get(self, catalog_id: str) -> dict[str, Any] | None:
        return self.catalogs.get(catalog_id)


def validate_catalog(data: Any, file: str) -> None:
    """Raise CatalogError naming `file` and the failed check."""
    if not isinstance(data, dict):
        raise CatalogError(file, "top level must be an object")
    hyps = data.get("hypotheses")
    if not isinstance(hyps, list) or not hyps:
        raise CatalogError(file, "hypotheses must be a non-empty list")
    try:
        codes = [h["code"] for h in hyps]
        total = sum(float(h["prior"]) for h in hyps)
    except (KeyError, TypeError, ValueError):
        raise CatalogError(file, "each hypothesis needs code and numeric prior") from None
    if abs(total - 1.0) > TOLERANCE:
        raise CatalogError(file, f"hypothesis priors sum to {total:.6f}, expected 1")
    probes = data.get("probes")
    if not isinstance(probes, list) or not probes:
        raise CatalogError(file, "probes must be a non-empty list")
    for probe in probes:
        pid = probe.get("id", "?") if isinstance(probe, dict) else "?"
        outcomes = probe.get("outcomes") if isinstance(probe, dict) else None
        if not isinstance(outcomes, dict):
            raise CatalogError(file, f"probe {pid}: outcomes missing")
        dk = outcomes.get("dont_know")
        if not isinstance(dk, dict) or any(dk.get(c) != 1.0 for c in codes):
            raise CatalogError(file, f"probe {pid}: dont_know row must be present with 1.0 for every hypothesis")
        for code in codes:
            try:
                col = sum(float(row[code]) for name, row in outcomes.items() if name != "dont_know")
            except (KeyError, TypeError, ValueError):
                raise CatalogError(file, f"probe {pid}: outcome rows must cover hypothesis {code}") from None
            if abs(col - 1.0) > TOLERANCE:
                raise CatalogError(file, f"probe {pid}: outcomes for {code} sum to {col:.6f}, expected 1")
    lessons = data.get("lessons")
    if not isinstance(lessons, dict):
        raise CatalogError(file, "lessons must be an object")
    missing = [c for c in codes if c not in lessons]
    if missing:
        raise CatalogError(file, f"lessons missing for hypotheses {missing}")
    for code in codes:
        body = lessons[code].get("body_md") if isinstance(lessons[code], dict) else None
        if not isinstance(body, str) or len(body.split()) > MAX_LESSON_WORDS:
            raise CatalogError(file, f"lesson {code}: body_md must be text of at most {MAX_LESSON_WORDS} words")
    labels = data.get("labels")
    if labels is not None:  # optional student-facing wording; when present it must cover every hypothesis
        if not isinstance(labels, dict):
            raise CatalogError(file, "labels must be an object")
        for code in codes:
            entry = labels.get(code)
            if not isinstance(entry, dict) or not all(
                    isinstance(entry.get(k), str) and entry[k].strip() for k in ("cause", "description")):
                raise CatalogError(file, f"labels missing cause and description for hypothesis {code}")


def _read(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise CatalogError(path.name, "file is missing") from None
    except (OSError, ValueError):
        raise CatalogError(path.name, "file is not valid JSON") from None


def _check_family(data: dict[str, Any], catalog_id: str, file: str) -> None:
    """The catalog must belong to a registered family and use the template that family generates."""
    family = find_family(catalog_id)
    if family is None:
        raise CatalogError(file, f"no family is registered for catalog {catalog_id!r}")
    if data.get("template") != family.template_id:
        raise CatalogError(file, f"template must be {family.template_id!r}")


def _validate_sample(data: Any, file: str) -> None:
    if not isinstance(data, dict) or not isinstance(data.get("pages"), list) or not isinstance(data.get("concepts"), list):
        raise CatalogError(file, "pages and concepts must be lists")


def _validate_rules(data: Any) -> None:
    if not isinstance(data, dict) or not isinstance(data.get("families"), dict):
        raise CatalogError(CONCEPT_MAP_FILE, "families must be an object")
    for cid, rule in data["families"].items():
        if not isinstance(rule, dict) or not isinstance(rule.get("aliases", []), list):
            raise CatalogError(CONCEPT_MAP_FILE, f"family {cid}: rules must be an object with list fields")


def _validate_teachback(data: Any) -> None:
    if not isinstance(data, dict) or not isinstance(data.get("families"), dict):
        raise CatalogError(TEACHBACK_FILE, "families must be an object")
    for cid, rubric in data["families"].items():
        if not isinstance(rubric, dict) or not isinstance(rubric.get("essential_ideas"), list):
            raise CatalogError(TEACHBACK_FILE, f"family {cid}: essential_ideas must be a list")
        for key in ("misconceptions", "contradictions"):
            if not isinstance(rubric.get(key, []), list):
                raise CatalogError(TEACHBACK_FILE, f"family {cid}: {key} must be a list")
        if not isinstance(rubric.get("next_actions", {}), dict):
            raise CatalogError(TEACHBACK_FILE, f"family {cid}: next_actions must be an object")
        patterns = [p for rule in (*rubric["essential_ideas"], *rubric.get("misconceptions", []))
                    for p in (rule.get("patterns") if isinstance(rule, dict) else None) or []]
        patterns += [p for rule in rubric.get("contradictions", []) if isinstance(rule, dict)
                     for k in ("patterns_a", "patterns_b") for p in rule.get(k, [])]
        for pattern in patterns:
            try:
                re.compile(pattern)
            except (re.error, TypeError):
                raise CatalogError(TEACHBACK_FILE, f"family {cid}: a pattern is not a valid expression") from None
def load_catalogs(directory: str | Path) -> CatalogSet:
    root = Path(directory)
    result = CatalogSet()
    for name in REQUIRED:
        path = root / f"{name}.json"
        data = _read(path)
        validate_catalog(data, path.name)
        _check_family(data, name, path.name)
        result.catalogs[name] = data
        result.status[name] = "ok"
    sample_files = {SAMPLE_FILE} | {p.name for p in root.glob("sample_*.json")}
    for path in sorted(root.glob("*.json")):
        name = path.stem
        if name in REQUIRED or path.name in sample_files or path.name in AUXILIARY_FILES:
            continue
        try:
            data = _read(path)
            validate_catalog(data, path.name)
            _check_family(data, name, path.name)
        except CatalogError as exc:
            log.warning("optional catalog disabled: %s", exc)
            result.status[name] = "disabled"
        else:
            result.catalogs[name] = data
            result.status[name] = "ok"
    for fname in sorted(sample_files):
        required = fname == SAMPLE_FILE
        try:
            data = _read(root / fname)
            _validate_sample(data, fname)
        except CatalogError as exc:
            if required:
                raise
            log.warning("optional sample disabled: %s", exc)
            continue
        catalog_id = data.get("catalog_id") or (DEFAULT_SAMPLE_CATALOG if required else fname[len("sample_"):-len(".json")])
        if catalog_id in result.catalogs:
            result.samples[catalog_id] = data
        elif required:
            raise CatalogError(fname, f"sample catalog {catalog_id!r} is not loaded")
        else:
            log.warning("optional sample disabled: %s has no loaded catalog %s", fname, catalog_id)
    result.sample = result.samples[DEFAULT_SAMPLE_CATALOG]
    rules_path = root / CONCEPT_MAP_FILE
    if rules_path.exists():
        try:
            rules = _read(rules_path)
            _validate_rules(rules)
        except CatalogError as exc:
            log.warning("concept map disabled: %s", exc)
            result.rules_status = "disabled"
        else:
            result.rules, result.rules_status = rules, "ok"
    tb_path = root / TEACHBACK_FILE
    if tb_path.exists():
        try:
            rubrics = _read(tb_path)
            _validate_teachback(rubrics)
        except CatalogError as exc:
            log.warning("teach-back rubrics disabled: %s", exc)
            result.teachback_status = "disabled"
        else:
            result.teachback, result.teachback_status = rubrics, "ok"
    return result
