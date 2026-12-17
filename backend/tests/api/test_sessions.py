import json

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.repositories.db import connect
from tests.conftest import make_settings


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


def new_session(client):
    r = client.post("/api/v1/sessions", json={})
    assert r.status_code == 201
    body = r.json()
    return body["session_id"], {"X-Session-Token": body["token"]}


def assert_error(r, status, code):
    assert r.status_code == status
    assert r.json()["error"]["code"] == code


def test_create_session_returns_token_once(client):
    r = client.post("/api/v1/sessions")
    assert r.status_code == 201
    body = r.json()
    assert body["state"] == "CREATED" and len(body["token"]) >= 43
    sid = body["session_id"]
    got = client.get(f"/api/v1/sessions/{sid}", headers={"X-Session-Token": body["token"]})
    assert got.status_code == 200
    assert got.json() == {"state": "CREATED", "target_concept_id": None, "llm_mode": "rules_only", "model_calls_used": 0,
                          "catalog_id": None}
    assert "token" not in got.json()


def test_create_with_llm_mode_and_bad_mode(client):
    sid, h = new_session(client)
    r = client.post("/api/v1/sessions", json={"llm_mode": "model"})
    assert r.status_code == 201
    assert_error(client.post("/api/v1/sessions", json={"llm_mode": "bogus"}), 422, "validation_error")


def test_missing_token_401(client):
    sid, _ = new_session(client)
    assert_error(client.get(f"/api/v1/sessions/{sid}"), 401, "unauthorized")


def test_wrong_token_401(client):
    sid, _ = new_session(client)
    assert_error(client.get(f"/api/v1/sessions/{sid}", headers={"X-Session-Token": "nope"}), 401, "unauthorized")


def test_other_sessions_id_is_404_no_leak(client):
    a, ha = new_session(client)
    b, _ = new_session(client)
    assert_error(client.get(f"/api/v1/sessions/{b}", headers=ha), 404, "not_found")
    assert_error(client.delete(f"/api/v1/sessions/{b}", headers=ha), 404, "not_found")


def test_expired_session_401(app, client):
    sid, h = new_session(client)
    c = connect(app.state.settings.database_path)
    c.execute("UPDATE sessions SET last_active_at = 0")
    c.commit()
    c.close()
    assert_error(client.get(f"/api/v1/sessions/{sid}", headers=h), 401, "unauthorized")


def test_success_touches_session(app, client):
    sid, h = new_session(client)
    c = connect(app.state.settings.database_path)
    c.execute("UPDATE sessions SET last_active_at = last_active_at - 100")
    c.commit()
    before = c.execute("SELECT last_active_at FROM sessions").fetchone()[0]
    client.get(f"/api/v1/sessions/{sid}", headers=h)
    after = c.execute("SELECT last_active_at FROM sessions").fetchone()[0]
    c.close()
    assert after > before


def test_delete_session_204_then_401(client):
    sid, h = new_session(client)
    assert client.delete(f"/api/v1/sessions/{sid}", headers=h).status_code == 204
    assert_error(client.get(f"/api/v1/sessions/{sid}", headers=h), 401, "unauthorized")


def test_session_creation_rate_limited(app):
    c = TestClient(create_app(make_settings(), session_limit=2), raise_server_exceptions=False)
    assert c.post("/api/v1/sessions").status_code == 201
    assert c.post("/api/v1/sessions").status_code == 201
    assert_error(c.post("/api/v1/sessions"), 429, "rate_limited")


def poll(client, sid, h, job_id):
    return client.get(f"/api/v1/sessions/{sid}/jobs/{job_id}", headers=h)


def test_sample_material_reaches_graph_ready(app, client):
    sid, h = new_session(client)
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "gradient_descent"}, headers=h)
    assert r.status_code == 202
    job = poll(client, sid, h, r.json()["job_id"]).json()
    assert job["status"] == "done" and job["fallback_used"] is False and job["progress"] == 1.0
    assert client.get(f"/api/v1/sessions/{sid}", headers=h).json()["state"] == "GRAPH_READY"
    concepts = app.state.material.list_concepts(sid)
    assert len(concepts) == 7 and all(c["origin"] == "sample" for c in concepts)
    assert any(c["sourced"] and c["source_refs"][0]["verified"] for c in concepts)
    assert len(app.state.material.list_chunks(sid)) == 3


def test_sample_twice_is_invalid_state(client):
    sid, h = new_session(client)
    url = f"/api/v1/sessions/{sid}/material"
    client.post(url, json={"sample": "gradient_descent"}, headers=h)
    assert_error(client.post(url, json={"sample": "gradient_descent"}, headers=h), 409, "invalid_state")


def test_short_text_is_422_with_ingest_code(client):
    sid, h = new_session(client)
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"text": "too short"}, headers=h)
    assert_error(r, 422, "text_too_short")


def test_valid_text_job_fails_extraction_unavailable_with_fallback(client):
    sid, h = new_session(client)
    text = "Gradient descent moves a point downhill. " * 10
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"text": text}, headers=h)
    assert r.status_code == 202
    job = poll(client, sid, h, r.json()["job_id"]).json()
    assert job["status"] == "failed" and job["error_code"] == "extraction_unavailable" and job["fallback_used"] is True


def test_multipart_upload_is_503_when_pdf_upload_not_enabled(client):
    sid, h = new_session(client)
    r = client.post(f"/api/v1/sessions/{sid}/material", files={"file": ("a.pdf", b"%PDF-1.4 x", "application/pdf")}, headers=h)
    assert_error(r, 503, "pdf_upload_disabled")


def test_material_rejects_both_fields_and_other_media(client):
    sid, h = new_session(client)
    url = f"/api/v1/sessions/{sid}/material"
    assert_error(client.post(url, json={"sample": "gradient_descent", "text": "x"}, headers=h), 422, "validation_error")
    assert_error(client.post(url, content=b"x", headers={**h, "Content-Type": "text/plain"}), 415, "unsupported_media")


def test_job_of_another_session_is_404(client):
    a, ha = new_session(client)
    b, hb = new_session(client)
    job_id = client.post(f"/api/v1/sessions/{a}/material", json={"sample": "gradient_descent"}, headers=ha).json()["job_id"]
    assert_error(poll(client, b, hb, job_id), 404, "not_found")


def test_model_calls_used_reflects_reserver(app, client):
    sid, h = new_session(client)
    assert app.state.usage_reserver.reserve(sid)
    assert client.get(f"/api/v1/sessions/{sid}", headers=h).json()["model_calls_used"] == 1


def test_health_reports_catalogs(client):
    catalogs = client.get("/api/v1/health").json()["catalogs"]  # other families may be present once registered
    assert catalogs["gradient_descent"] == "ok" and set(catalogs.values()) <= {"ok", "disabled"}


def test_lifespan_starts_and_cancels_purge_task():
    app = create_app(make_settings(), purge_interval_seconds=0.01)
    with TestClient(app) as c:
        assert c.get("/api/v1/health").status_code == 200
