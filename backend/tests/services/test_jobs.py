import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.repositories.jobs import JobRepository
from app.services.jobs import ExtractionUnavailable, UnavailableExtraction
from tests.conftest import make_settings

TEXT = "Derivatives measure change. " * 20


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


def new_session(client):
    body = client.post("/api/v1/sessions", json={}).json()
    return body["session_id"], {"X-Session-Token": body["token"]}


def test_sample_job_reaches_done_and_graph_ready(client):
    sid, h = new_session(client)
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "gradient_descent"}, headers=h)
    assert r.status_code == 202
    job = client.get(f"/api/v1/sessions/{sid}/jobs/{r.json()['job_id']}", headers=h).json()
    assert (job["status"], job["progress"], job["fallback_used"]) == ("done", 1.0, False)
    assert client.get(f"/api/v1/sessions/{sid}", headers=h).json()["state"] == "GRAPH_READY"


def test_sample_job_records_stage_and_progress_history(client, monkeypatch):
    history = []
    original = JobRepository.update

    def spy(self, job_id, **fields):
        history.append(dict(fields))
        return original(self, job_id, **fields)

    monkeypatch.setattr(JobRepository, "update", spy)
    sid, h = new_session(client)
    client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "gradient_descent"}, headers=h)
    stages = [x["stage"] for x in history if "stage" in x]
    assert stages == ["building_graph"]
    progress = [x["progress"] for x in history if "progress" in x]
    assert progress == sorted(progress) and progress[0] > 0 and progress[-1] == 1.0
    assert history[-1]["status"] == "done"


def test_text_material_fails_with_extraction_unavailable_and_sample_still_loads(client):
    sid, h = new_session(client)
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"text": TEXT}, headers=h)
    assert r.status_code == 202
    job = client.get(f"/api/v1/sessions/{sid}/jobs/{r.json()['job_id']}", headers=h).json()
    assert job["status"] == "failed"
    assert job["error_code"] == "extraction_unavailable"
    assert job["fallback_used"] is True
    again = client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "gradient_descent"}, headers=h)
    assert again.status_code == 202
    assert client.get(f"/api/v1/sessions/{sid}", headers=h).json()["state"] == "GRAPH_READY"


def test_unavailable_extraction_raises():
    with pytest.raises(ExtractionUnavailable):
        UnavailableExtraction().extract("anything")


def test_cycles_and_invalid_prerequisites_are_recorded_not_stored_as_edges(app):
    from app.services.jobs import build_stored_graph

    concepts = [
        {"id": "a", "name": "A", "definition": "d", "prerequisite_ids": ["c", "ghost"], "sourced": True},
        {"id": "b", "name": "B", "definition": "d", "prerequisite_ids": ["a"], "sourced": True},
        {"id": "c", "name": "C", "definition": "d", "prerequisite_ids": ["b"], "sourced": True},
    ]
    cleaned, removed, layers = build_stored_graph(concepts)
    reasons = {(r["source"], r["target"]): r["reason"] for r in removed}
    assert reasons[("ghost", "a")] == "invalid_prerequisite"
    assert "cycle" in reasons.values()
    assert sorted(layers) == ["a", "b", "c"]
    edges = {(p, c["id"]) for c in cleaned for p in c["prerequisite_ids"]}
    assert len(edges) == 2 and ("ghost", "a") not in edges
