"""Helpers for the material-to-diagnosis mapping tests: rules, pasted gradient descent text, a scripted extraction
reply and a loop driver for a target concept with an arbitrary id. Nothing here calls a model or the network."""
from __future__ import annotations

import json
import shutil
from pathlib import Path

from fastapi.testclient import TestClient

from app.ai.fake import FakeProvider
from app.ai.provider import ModelUnavailable
from app.main import create_app
from tests.conftest import make_settings
from tests.loop_run import BASE, Loop

CATALOG_SRC = Path(__file__).resolve().parents[1] / "app" / "domain" / "catalog"

GD_RULES = {
    "canonical_concept_id": "update_rule",
    "canonical_name": "Gradient descent update rule",
    "aliases": ["gradient descent update", "gradient descent step", "steepest descent step", "gradient descent",
                "parameter update rule"],
    "strong_aliases": ["gradient descent", "steepest descent", "gradient descent update rule"],
    "context_terms": ["learning rate", "gradient", "derivative", "minimum", "loss", "alpha", "theta"],
    "min_context_terms": 2,
    "formula_patterns": [r"theta\s*:?=\s*theta\s*-\s*alpha", r"x_?new\s*=\s*x_?old\s*-\s*lr"],
    "exclude_terms": ["gradient boosting"],
    "variant_terms": ["stochastic", "mini-batch", "momentum"],
    "supported_threshold": 0.7,
    "ambiguous_margin": 0.15,
}
RULES = {"version": 1, "families": {"gradient_descent": GD_RULES}}

SENTENCES = [
    "A function takes an input and returns an output.",
    "The derivative of a function gives the slope of its graph at a point.",
    "The gradient of a loss function points in the direction of steepest increase.",
    "The learning rate alpha is a small positive number that scales each step.",
    "Gradient descent updates a parameter by theta := theta - alpha * gradient, which moves toward a minimum of the loss.",
    "Gradient boosting is an unrelated ensemble method built from decision trees.",
]
TEXT = " ".join(SENTENCES) + " Extra filler sentence for length. " * 4
TARGET_NAME = "Gradient descent parameter update"
TARGET_ID = "gradient-descent-parameter-update"  # the slug the extraction step derives from the name
NAMES = ["Function", "Derivative", "Gradient", "Learning rate", TARGET_NAME, "Gradient boosting"]
DEFINITIONS = {
    TARGET_NAME: "Updates a parameter by subtracting the learning rate alpha times the gradient of the loss.",
    "Gradient boosting": "An ensemble method that adds decision trees one at a time.",
}
PREREQ = {TARGET_NAME: ["Gradient", "Learning rate"], "Derivative": ["Function"], "Gradient": ["Derivative"]}
QUOTE = {TARGET_NAME: "theta := theta - alpha * gradient"}


def extraction_reply(sentences=SENTENCES, names=NAMES) -> str:
    concepts = []
    for name, sentence in zip(names, sentences):
        concepts.append({
            "name": name, "definition": DEFINITIONS.get(name, f"{name} definition."),
            "prerequisites": PREREQ.get(name, []),
            "source_refs": [{"page": 1, "quote": QUOTE.get(name, sentence)}],
        })
    return json.dumps({"concepts": concepts})


def provider(reply: str | None = None) -> FakeProvider:
    """Scripted model: one extraction reply; remediation rewrite is unavailable so the catalog lesson is used."""
    return FakeProvider({"extract_concepts": [reply or extraction_reply()],
                         "remediation": [ModelUnavailable("scripted")] * 4})


def catalog_dir_with_rules(tmp_path: Path, rules=RULES) -> Path:
    d = tmp_path / "cat"
    shutil.copytree(CATALOG_SRC, d, ignore=shutil.ignore_patterns("__pycache__", "*.py"))
    (d / "concept_map.json").write_text(json.dumps(rules), encoding="utf-8")
    return d


def make_app(tmp_path: Path, prov=None, rules=RULES):
    app = create_app(make_settings(), session_limit=1000, catalog_dir=catalog_dir_with_rules(tmp_path, rules))
    app.state.job_runner.provider_factory = lambda: prov
    return app


class MappedLoop(Loop):
    """Loop driver for a session whose graph came from extracted material, not the built-in sample."""

    def __init__(self, app, target=TARGET_ID, text=TEXT, rating=3, pdf=None):
        self.app = app
        self.target = target
        self.client = TestClient(app, raise_server_exceptions=False)
        body = self.client.post(BASE, json={"llm_mode": "model"}).json()
        self.sid, self.h = body["session_id"], {"X-Session-Token": body["token"]}
        if pdf is None:
            r = self.post("material", {"text": text})
        else:
            r = self.client.post(f"{BASE}/{self.sid}/material", files={"file": ("a.pdf", pdf, "application/pdf")},
                                 headers=self.h)
        assert r.status_code == 202, r.text
        self.job = self.get(f"/jobs/{r.json()['job_id']}").json()
        self.rating = rating

    def baseline(self):
        return self.client.put(f"{BASE}/{self.sid}/baseline", headers=self.h, json={
            "ratings": [{"concept_id": self.target, "rating": self.rating}], "target_concept_id": self.target})

    def concept(self):
        return next(c for c in self.profile()["concepts"] if c["concept_id"] == self.target)
