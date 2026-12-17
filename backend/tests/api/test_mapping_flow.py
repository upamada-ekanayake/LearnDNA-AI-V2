"""Uploaded or pasted material -> concept mapping -> diagnosis workflow. No network: FakeProvider and rules only."""
import json

import pytest
from fastapi.testclient import TestClient

from app.domain.sources import verify_quote
from app.main import create_app
from app.services.pdf_worker import PdfExtraction, PdfWorker, WorkerConfig, pdf_upload_supported
from tests.conftest import make_settings
from tests.mapping_support import (
    RULES, SENTENCES, TARGET_ID, TARGET_NAME, TEXT, MappedLoop, catalog_dir_with_rules, extraction_reply, make_app,
    provider)
from tests.services.pdf_factory import build_pdf


def sid_headers(client):
    body = client.post("/api/v1/sessions", json={"llm_mode": "rules_only"}).json()
    return body["session_id"], {"X-Session-Token": body["token"]}


# ---- graph and concept detail expose the mapping --------------------------------------------

def test_extracted_target_is_supported_and_distractors_are_not(tmp_path):
    loop = MappedLoop(make_app(tmp_path, provider()))
    assert (loop.job["status"], loop.job["error_code"]) == ("done", None)
    nodes = {n["id"]: n for n in loop.get("/graph").json()["nodes"]}
    assert nodes[TARGET_ID]["supported"] is True
    assert nodes[TARGET_ID]["mapping"]["status"] == "supported"
    assert nodes[TARGET_ID]["mapping"]["catalog_id"] == "gradient_descent"
    assert 0.7 <= nodes[TARGET_ID]["mapping"]["confidence"] <= 1.0
    for cid in ("function", "derivative", "gradient", "learning-rate", "gradient-boosting"):
        assert nodes[cid]["supported"] is False and nodes[cid]["mapping"]["status"] == "unsupported", cid
        assert nodes[cid]["mapping"]["catalog_id"] is None


def test_concept_detail_has_mapping_with_verbatim_evidence_and_reasons(tmp_path):
    app = make_app(tmp_path, provider())
    loop = MappedLoop(app)
    detail = loop.get(f"/concepts/{TARGET_ID}").json()
    m = detail["mapping"]
    assert m["status"] == "supported" and m["canonical_concept_id"] == "update_rule" and m["reasons"]
    assert m["evidence"], m
    chunks = app.state.material.list_chunks(loop.sid)
    for ev in m["evidence"]:
        assert any(c.page == ev["page"] and verify_quote(ev["quote"], c.text) for c in chunks)
    assert detail["supported"] is True


# ---- full diagnosis loop for an extracted concept with an arbitrary id ----------------------

def run_full_loop(loop):
    assert loop.baseline().json()["supported"] is True
    assert loop.app.state.sessions.get(loop.sid).catalog_id == "gradient_descent"
    assert loop.advance("start_assessing").json()["state"] == "ASSESSING"
    item = loop.post("items/next").json()
    assert "x0" not in json.dumps(item) and item["kind"] == "diagnostic"
    stored = loop.stored(item["id"])
    assert stored["concept_id"] == TARGET_ID and stored["template_id"] == "gd_quadratic"
    loop.diagnose("A")
    assert loop.state == "CONCLUDED"
    loop.to_transfer("A")
    out = loop.transfer("A", "after")
    assert out["graded"]["verdict"] == "shown"
    assert out["next"] == {"state": "PROFILE_UPDATED", "action": "view_progress"}
    assert loop.advance("finish").json()["state"] == "COMPLETE"
    assert loop.concept()["observations"] == 2


def test_pasted_text_full_loop_to_complete(tmp_path):
    loop = MappedLoop(make_app(tmp_path, provider()))
    run_full_loop(loop)


def test_beginner_gets_teaching_for_extracted_concept_with_catalog_worked_example(tmp_path):
    loop = MappedLoop(make_app(tmp_path, provider()), rating=1)
    assert loop.baseline().json()["beginner"] is True
    t = loop.get("/teaching").json()
    assert t["worked_example"] is not None and t["worked_example"]["steps_md"]
    assert t["source_refs"] and all(verify_quote(r["quote"], TEXT) for r in t["source_refs"])
    assert any(r["concept_id"] == TARGET_ID for r in t["source_refs"])
    assert loop.advance("teaching_done").json()["state"] == "ASSESSING"


def test_persona_b_also_completes_with_different_diagnosis_path(tmp_path):
    loop = MappedLoop(make_app(tmp_path, provider()))
    loop.baseline()
    loop.advance("start_assessing")
    loop.diagnose("B")
    loop.to_transfer("B")
    assert loop.transfer("B", "after")["graded"]["verdict"] == "shown"
    assert loop.advance("finish").json()["state"] == "COMPLETE"


class StubPdfWorker:
    def is_supported(self):
        return True

    def extract(self, data):
        return PdfExtraction(pages=[(1, TEXT)])


def test_pdf_upload_full_loop_to_complete(tmp_path):
    lines = [s for s in SENTENCES] + ["Extra filler sentence for length."] * 8
    pdf = build_pdf([lines], font_size=8)
    app = make_app(tmp_path, provider())
    app.state.pdf_upload_ok = True
    if pdf_upload_supported(WorkerConfig(timeout=20), refresh=True):
        app.state.job_runner.pdf_worker = PdfWorker(WorkerConfig(timeout=30))
    else:  # sandbox without the PDF child process: the same bytes go through the endpoint, text comes from a stub
        app.state.job_runner.pdf_worker = StubPdfWorker()
    loop = MappedLoop(app, pdf=pdf)
    assert (loop.job["status"], loop.job["error_code"]) == ("done", None)
    nodes = {n["id"]: n for n in loop.get("/graph").json()["nodes"]}
    assert nodes[TARGET_ID]["mapping"]["status"] == "supported"
    run_full_loop(loop)


# ---- unsupported and ambiguous concepts ------------------------------------------------------

def test_unsupported_concept_is_diagnosis_unavailable_but_source_grounded(tmp_path):
    loop = MappedLoop(make_app(tmp_path, provider()), target="learning-rate")
    out = loop.baseline().json()
    assert out["supported"] is False and out["message"]
    assert loop.app.state.sessions.get(loop.sid).catalog_id is None
    for r in (loop.advance("start_assessing"), loop.post("items/next")):
        assert r.status_code == 409 and r.json()["error"]["code"] == "diagnosis_unavailable"
    detail = loop.get("/concepts/learning-rate").json()
    assert detail["supported"] is False and detail["definition"] and detail["source_refs"]
    assert detail["mapping"]["status"] == "unsupported" and detail["mapping"]["evidence"] == []
    assert loop.get("/graph").status_code == 200


AMBIGUOUS_NAMES = ["Function", "Derivative", "Gradient", "Learning rate", "Stochastic gradient descent",
                   "Gradient boosting"]
AMBIGUOUS_ID = "stochastic-gradient-descent"


def ambiguous_loop(tmp_path):
    reply = extraction_reply(names=AMBIGUOUS_NAMES)
    return MappedLoop(make_app(tmp_path, provider(reply)), target=AMBIGUOUS_ID)


def confirm(loop, catalog_id, cid=AMBIGUOUS_ID):
    return loop.post(f"concepts/{cid}/mapping/confirm", {"catalog_id": catalog_id})


def test_variant_is_ambiguous_and_not_diagnosable_until_confirmed(tmp_path):
    loop = ambiguous_loop(tmp_path)
    node = next(n for n in loop.get("/graph").json()["nodes"] if n["id"] == AMBIGUOUS_ID)
    assert node["mapping"]["status"] == "ambiguous" and node["supported"] is False
    assert loop.baseline().json()["supported"] is False
    assert loop.advance("start_assessing").json()["error"]["code"] == "diagnosis_unavailable"


def test_confirming_a_candidate_enables_diagnosis(tmp_path):
    loop = ambiguous_loop(tmp_path)
    r = confirm(loop, "gradient_descent")
    assert r.status_code == 200, r.text
    assert r.json()["mapping"]["confirmed"] is True and r.json()["supported"] is True
    node = next(n for n in loop.get("/graph").json()["nodes"] if n["id"] == AMBIGUOUS_ID)
    assert node["supported"] is True and node["mapping"]["status"] == "ambiguous"
    assert loop.baseline().json()["supported"] is True
    assert loop.app.state.sessions.get(loop.sid).catalog_id == "gradient_descent"
    assert loop.advance("start_assessing").json()["state"] == "ASSESSING"
    assert loop.post("items/next").status_code == 200


def test_confirm_after_baseline_on_same_target_unlocks_it(tmp_path):
    loop = ambiguous_loop(tmp_path)
    loop.baseline()
    assert confirm(loop, "gradient_descent").status_code == 200
    assert loop.app.state.sessions.get(loop.sid).catalog_id == "gradient_descent"
    assert loop.advance("start_assessing").json()["state"] == "ASSESSING"


@pytest.mark.parametrize("catalog_id", ["probability", "not_a_catalog", "", "../x"])
def test_confirm_rejects_a_catalog_that_is_not_a_candidate(tmp_path, catalog_id):
    loop = ambiguous_loop(tmp_path)
    r = confirm(loop, catalog_id)
    assert r.status_code in (409, 422), r.text
    node = next(n for n in loop.get("/graph").json()["nodes"] if n["id"] == AMBIGUOUS_ID)
    assert node["supported"] is False


def test_confirm_on_unsupported_concept_is_rejected(tmp_path):
    loop = ambiguous_loop(tmp_path)
    r = confirm(loop, "gradient_descent", cid="gradient-boosting")
    assert r.status_code in (409, 422)
    assert confirm(loop, "gradient_descent", cid="no-such-concept").status_code == 404


def test_confirm_requires_session_token_and_rejects_extra_fields(tmp_path):
    loop = ambiguous_loop(tmp_path)
    url = f"/api/v1/sessions/{loop.sid}/concepts/{AMBIGUOUS_ID}/mapping/confirm"
    assert loop.client.post(url, json={"catalog_id": "gradient_descent"}).status_code == 401
    r = loop.client.post(url, json={"catalog_id": "gradient_descent", "status": "supported"}, headers=loop.h)
    assert r.status_code == 422


def test_confirm_is_rejected_once_assessment_started(tmp_path):
    loop = MappedLoop(make_app(tmp_path, provider()))
    loop.baseline()
    loop.advance("start_assessing")
    assert confirm(loop, "gradient_descent", cid=TARGET_ID).status_code == 409


# ---- sample sessions and the material endpoint ------------------------------------------------

def test_sample_maps_only_update_rule(tmp_path):
    app = create_app(make_settings(), session_limit=1000, catalog_dir=catalog_dir_with_rules(tmp_path))
    client = TestClient(app)
    sid, h = sid_headers(client)
    assert client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "gradient_descent"}, headers=h).status_code == 202
    nodes = client.get(f"/api/v1/sessions/{sid}/graph", headers=h).json()["nodes"]
    assert [n["id"] for n in nodes if n["supported"]] == ["update_rule"]
    assert {n["id"]: n["mapping"]["status"] for n in nodes if n["id"] != "update_rule"} == {
        k: "unsupported" for k in ("function", "derivative", "power_rule", "gradient", "learning_rate", "convergence")}


@pytest.mark.parametrize("body", [{"sample": "algebra"}, {"sample": "probability", "text": "x"}, {"sample": 3}])
def test_material_rejects_unknown_samples(tmp_path, body):
    app = make_app(tmp_path)
    client = TestClient(app)
    sid, h = sid_headers(client)
    r = client.post(f"/api/v1/sessions/{sid}/material", json=body, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"


def test_probability_sample_not_yet_available_is_validation_error(tmp_path):
    d = catalog_dir_with_rules(tmp_path)
    for f in d.glob("*probability*.json"):
        f.unlink()
    app = create_app(make_settings(), session_limit=1000, catalog_dir=d)
    client = TestClient(app)
    sid, h = sid_headers(client)
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "probability"}, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"


def test_demo_session_still_runs_on_the_mapped_target(tmp_path):
    app = create_app(make_settings(), session_limit=1000, catalog_dir=catalog_dir_with_rules(tmp_path))
    client = TestClient(app)
    body = client.post("/api/v1/demo/sessions", json={"student": "A"}).json()
    sid, h = body["session_id"], {"X-Session-Token": body["token"]}
    assert body["state"] == "ASSESSING"
    assert app.state.sessions.get(sid).target_concept_id == "update_rule"
    assert app.state.sessions.get(sid).catalog_id == "gradient_descent"
    r = client.post(f"/api/v1/demo/sessions/{sid}/script-step", json={"submit": True}, headers=h)
    assert r.status_code == 200
