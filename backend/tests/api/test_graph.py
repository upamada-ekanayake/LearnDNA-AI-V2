import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.repositories.db import connect
from tests.conftest import SECRET, make_settings


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


def new_session(client):
    body = client.post("/api/v1/sessions", json={}).json()
    return body["session_id"], {"X-Session-Token": body["token"]}


def loaded(client):
    sid, h = new_session(client)
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "gradient_descent"}, headers=h)
    assert r.status_code == 202
    return sid, h


def test_graph_payload_fields_and_layout(client):
    sid, h = loaded(client)
    body = client.get(f"/api/v1/sessions/{sid}/graph", headers=h).json()
    assert len(body["nodes"]) == 7 and len(body["edges"]) == 8
    node = {n["id"]: n for n in body["nodes"]}
    assert set(node["function"]) == {
        "id", "name", "definition", "sourced", "layer", "x", "y", "mastery_state", "mastery",
        "observations", "confidence_mean", "self_rating", "supported", "mapping",
    }
    assert all(n["x"] == n["layer"] * 260 for n in body["nodes"])
    assert node["function"]["layer"] == 0 and node["update_rule"]["layer"] == 4
    assert node["function"]["mastery_state"] == "not_assessed" and node["function"]["observations"] == 0
    assert node["function"]["mastery"] is None
    assert all({"id", "source", "target"} == set(e) for e in body["edges"])


def test_only_target_concept_is_supported(client):
    sid, h = loaded(client)
    nodes = client.get(f"/api/v1/sessions/{sid}/graph", headers=h).json()["nodes"]
    assert [n["id"] for n in nodes if n["supported"]] == ["update_rule"]


def test_graph_mastery_comes_from_learner_state(app, client):
    sid, h = loaded(client)
    with connect(app.state.settings.database_path) as c:
        c.execute(
            "INSERT INTO learner_concept_state(session_id, concept_id, self_rating, mastery, independent_observations,"
            " confidence_mean) VALUES (?,?,?,?,?,?)", (sid, "derivative", 3, 0.2, 2, 0.5),
        )
    node = {n["id"]: n for n in client.get(f"/api/v1/sessions/{sid}/graph", headers=h).json()["nodes"]}["derivative"]
    assert (node["mastery_state"], node["mastery"], node["observations"]) == ("struggling", 0.2, 2)
    assert (node["self_rating"], node["confidence_mean"]) == (3, 0.5)


def test_graph_excludes_removed_edges(app, client):
    sid, h = loaded(client)
    with connect(app.state.settings.database_path) as c:
        c.execute("INSERT INTO removed_edges(session_id, source, target, reason) VALUES (?,?,?,?)",
                  (sid, "update_rule", "function", "cycle"))
    edges = client.get(f"/api/v1/sessions/{sid}/graph", headers=h).json()["edges"]
    assert all((e["source"], e["target"]) != ("update_rule", "function") for e in edges)
    detail = client.get(f"/api/v1/sessions/{sid}/concepts/function", headers=h).json()
    assert detail["removed_edges"] == [{"source": "update_rule", "target": "function", "reason": "cycle"}]


def test_concept_detail_has_dependents_prerequisites_and_verified_quotes(client):
    sid, h = loaded(client)
    d = client.get(f"/api/v1/sessions/{sid}/concepts/derivative", headers=h).json()
    assert d["name"] == "Derivative"
    assert [x["id"] for x in d["prerequisites"]] == ["function"]
    assert sorted(x["id"] for x in d["dependents"]) == ["gradient", "power_rule"]
    assert d["dependents"][0]["name"]
    assert d["source_refs"] == [{"page": 1, "quote": "it is the slope of the curve at a point"}]
    assert d["learner_state"]["mastery_state"] == "not_assessed"


def test_concept_detail_drops_unverified_quotes(app, client):
    sid, h = loaded(client)
    import json
    with connect(app.state.settings.database_path) as c:
        c.execute(
            "UPDATE concepts SET source_refs = ? WHERE session_id = ? AND id = 'function'",
            (json.dumps([{"chunk_id": "c1", "page": 1, "quote": "invented text", "verified": True},
                         {"chunk_id": "c1", "page": 1, "quote": "A function takes an input", "verified": True}]), sid),
        )
    d = client.get(f"/api/v1/sessions/{sid}/concepts/function", headers=h).json()
    assert [r["quote"] for r in d["source_refs"]] == ["A function takes an input"]


def test_graph_before_ready_is_409(client):
    sid, h = new_session(client)
    r = client.get(f"/api/v1/sessions/{sid}/graph", headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"
    r = client.get(f"/api/v1/sessions/{sid}/concepts/function", headers=h)
    assert r.status_code == 409


def test_unknown_concept_is_404(client):
    sid, h = loaded(client)
    assert client.get(f"/api/v1/sessions/{sid}/concepts/nope", headers=h).status_code == 404


def test_graph_requires_valid_session(client):
    sid, h = loaded(client)
    assert client.get(f"/api/v1/sessions/{sid}/graph").status_code == 401
    assert client.get("/api/v1/sessions/unknown/graph", headers=h).status_code == 404


def test_provider_status_never_contains_key_or_base_url(client):
    r = client.get("/api/v1/provider/status")
    assert r.status_code == 200
    assert SECRET not in r.text
    body = r.json()
    assert set(body) == {"configured", "reachable", "mode"}
    assert body["reachable"] is None and body["mode"] == "rules_only"


def test_provider_status_configured_hides_base_url():
    app = create_app(make_settings(llm_mode="model", llm_base_url="https://secret-host.example/v1", llm_model="m"),
                     session_limit=1000)
    r = TestClient(app).get("/api/v1/provider/status")
    assert r.json()["configured"] is True and r.json()["mode"] == "model"
    assert "secret-host" not in r.text and SECRET not in r.text
