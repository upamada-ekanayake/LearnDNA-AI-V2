import json

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.repositories.db import connect
from tests.conftest import make_settings

TARGET = "update_rule"


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


def loaded(client):
    body = client.post("/api/v1/sessions", json={}).json()
    sid, h = body["session_id"], {"X-Session-Token": body["token"]}
    assert client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "gradient_descent"}, headers=h).status_code == 202
    return sid, h


def baseline(client, sid, h, rating=2, target=TARGET):
    return client.put(
        f"/api/v1/sessions/{sid}/baseline",
        json={"ratings": [{"concept_id": target, "rating": rating}], "target_concept_id": target},
        headers=h,
    )


def advance(client, sid, h, event):
    return client.post(f"/api/v1/sessions/{sid}/advance", json={"event": event}, headers=h)


def state_of(client, sid, h):
    return client.get(f"/api/v1/sessions/{sid}", headers=h).json()["state"]


def mastery(app, sid, concept=TARGET):
    with connect(app.state.settings.database_path) as c:
        row = c.execute(
            "SELECT mastery, self_rating, independent_observations FROM learner_concept_state"
            " WHERE session_id = ? AND concept_id = ?", (sid, concept),
        ).fetchone()
    return None if row is None else dict(row)


def keys_anywhere(value):
    if isinstance(value, dict):
        for k, v in value.items():
            yield k
            yield from keys_anywhere(v)
    elif isinstance(value, list):
        for v in value:
            yield from keys_anywhere(v)


def test_baseline_beginner_stores_prior_and_moves_to_profiled(app, client):
    sid, h = loaded(client)
    r = baseline(client, sid, h, rating=2)
    assert r.status_code == 200
    assert r.json()["beginner"] is True and r.json()["supported"] is True and r.json()["state"] == "PROFILED"
    row = mastery(app, sid)
    assert row["self_rating"] == 2 and row["mastery"] == pytest.approx(0.20)
    assert row["independent_observations"] == 0


def test_baseline_non_beginner(client):
    sid, h = loaded(client)
    assert baseline(client, sid, h, rating=3).json()["beginner"] is False


@pytest.mark.parametrize("rating", [0, 6, "x"])
def test_baseline_rating_validation_422(client, rating):
    sid, h = loaded(client)
    assert baseline(client, sid, h, rating=rating).status_code == 422
    assert state_of(client, sid, h) == "GRAPH_READY"


def test_baseline_outside_graph_ready_409(client):
    body = client.post("/api/v1/sessions", json={}).json()
    h = {"X-Session-Token": body["token"]}
    r = baseline(client, body["session_id"], h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"


def test_baseline_twice_on_supported_target_409(client):
    sid, h = loaded(client)
    assert baseline(client, sid, h).status_code == 200
    assert baseline(client, sid, h).status_code == 409


def test_flow_requires_token(client):
    sid, _ = loaded(client)
    assert client.post(f"/api/v1/sessions/{sid}/items/next", json={}).status_code == 401


def test_teaching_for_beginner(client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=1)
    r = client.get(f"/api/v1/sessions/{sid}/teaching", headers=h)
    assert r.status_code == 200
    body = r.json()
    assert body["assisted"] is True and body["ai_generated"] is False
    assert len(body["explanation_md"].split()) <= 200
    assert set(body["worked_example"]) == {"c", "x0", "lr", "steps_md"}
    assert body["source_refs"] and all({"concept_id", "page", "quote"} <= set(s) for s in body["source_refs"])
    assert state_of(client, sid, h) == "TEACHING"
    assert client.get(f"/api/v1/sessions/{sid}/teaching", headers=h).status_code == 200


def test_teaching_for_non_beginner_409(client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=4)
    r = client.get(f"/api/v1/sessions/{sid}/teaching", headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"
    assert "assess" in r.json()["error"]["message"].lower()
    assert state_of(client, sid, h) == "PROFILED"


def test_beginner_path_applies_exactly_one_transition(app, client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=2)
    client.get(f"/api/v1/sessions/{sid}/teaching", headers=h)
    r = advance(client, sid, h, "teaching_done")
    assert r.status_code == 200
    assert r.json() == {"state": "ASSESSING", "next_action": "solve", "already_applied": False}
    assert mastery(app, sid)["mastery"] == pytest.approx(0.32)
    assert mastery(app, sid)["independent_observations"] == 0


def test_repeated_teaching_done_is_already_applied(app, client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=2)
    client.get(f"/api/v1/sessions/{sid}/teaching", headers=h)
    advance(client, sid, h, "teaching_done")
    r = advance(client, sid, h, "teaching_done")
    assert r.status_code == 200 and r.json()["already_applied"] is True and r.json()["state"] == "ASSESSING"
    assert mastery(app, sid)["mastery"] == pytest.approx(0.32)


def test_non_beginner_skips_teaching(app, client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=4)
    r = advance(client, sid, h, "start_assessing")
    assert r.status_code == 200 and r.json()["state"] == "ASSESSING"
    assert mastery(app, sid)["mastery"] == pytest.approx(0.50)
    assert advance(client, sid, h, "start_assessing").json()["already_applied"] is True


def test_beginner_cannot_skip_teaching(client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=2)
    r = advance(client, sid, h, "start_assessing")
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"
    assert state_of(client, sid, h) == "PROFILED"


def test_illegal_events_409_and_unknown_event_422(client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=4)
    for event in ("teaching_done", "finish", "remediation_viewed", "practice_done", "practice_skipped", "start_repeat"):
        r = advance(client, sid, h, event)
        assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state", event
    assert state_of(client, sid, h) == "PROFILED"
    assert advance(client, sid, h, "explode").status_code == 422


def test_item_payload_hides_expected(app, client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=4)
    advance(client, sid, h, "start_assessing")
    r = client.post(f"/api/v1/sessions/{sid}/items/next", json={}, headers=h)
    assert r.status_code == 200
    item = r.json()
    assert "expected" not in set(keys_anywhere(item)) and "expected" not in json.dumps(item)
    assert item["kind"] == "diagnostic" and item["label"] == "Diagnostic"
    assert item["prompt_md"] == (
        "f(x) = (x - 3)^2, x = 5, learning rate = 0.1. Compute one gradient descent step: what is the new x?"
    )
    assert item["input_spec"] == {
        "answer": "number",
        "step_fields": [
            {"key": "derivative", "label": "Gradient f'(x)", "required": False, "kind": "number"},
            {"key": "operation", "label": "Operation (subtract or add)", "required": False, "kind": "choice"},
            {"key": "result", "label": "New x", "required": False, "kind": "number"},
        ],
    }
    assert item["hints_available"] is False and item["independent"] is True
    with connect(app.state.settings.database_path) as c:
        row = c.execute("SELECT expected, params FROM items WHERE id = ?", (item["id"],)).fetchone()
    assert json.loads(row["expected"])["answer"] == pytest.approx(4.6)
    assert json.loads(row["params"]) == {"c": 3, "x0": 5, "lr": 0.1}


def test_items_next_returns_same_unanswered_item(app, client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=4)
    advance(client, sid, h, "start_assessing")
    a = client.post(f"/api/v1/sessions/{sid}/items/next", json={}, headers=h).json()
    b = client.post(f"/api/v1/sessions/{sid}/items/next", json={}, headers=h).json()
    assert a["id"] == b["id"]
    with connect(app.state.settings.database_path) as c:
        assert c.execute("SELECT COUNT(*) FROM items WHERE session_id = ?", (sid,)).fetchone()[0] == 1


@pytest.mark.parametrize("rating,steps", [(4, []), (2, ["teaching"])])
def test_items_next_outside_assessing_409(client, rating, steps):
    sid, h = loaded(client)
    assert client.post(f"/api/v1/sessions/{sid}/items/next", json={}, headers=h).status_code == 409
    baseline(client, sid, h, rating=rating)
    if steps:
        client.get(f"/api/v1/sessions/{sid}/teaching", headers=h)
    r = client.post(f"/api/v1/sessions/{sid}/items/next", json={}, headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"


def test_worked_example_params_differ_from_diagnostic(client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=1)
    ex = client.get(f"/api/v1/sessions/{sid}/teaching", headers=h).json()["worked_example"]
    advance(client, sid, h, "teaching_done")
    client.post(f"/api/v1/sessions/{sid}/items/next", json={}, headers=h)
    demo = {"c": 3, "x0": 5, "lr": 0.1}
    assert all(ex[k] != demo[k] for k in demo)


def test_unsupported_target_cannot_assess_but_can_finish(client):
    sid, h = loaded(client)
    r = baseline(client, sid, h, rating=4, target="derivative")
    body = r.json()
    assert r.status_code == 200 and body["supported"] is False and body["state"] == "PROFILED"
    assert "not available" in body["message"]
    r = advance(client, sid, h, "start_assessing")
    assert r.status_code == 409 and r.json()["error"]["code"] == "diagnosis_unavailable"
    r = client.post(f"/api/v1/sessions/{sid}/items/next", json={}, headers=h)
    assert r.status_code == 409
    r = advance(client, sid, h, "finish")
    assert r.status_code == 200 and r.json()["state"] == "FINISHED"
    assert advance(client, sid, h, "finish").json()["already_applied"] is True


def test_unsupported_then_new_baseline_with_supported_target(client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=4, target="derivative")
    r = baseline(client, sid, h, rating=3)
    assert r.status_code == 200 and r.json()["supported"] is True and r.json()["state"] == "PROFILED"
    assert advance(client, sid, h, "start_assessing").json()["state"] == "ASSESSING"


def test_unsupported_beginner_teaching_has_no_worked_example_and_can_finish(client):
    sid, h = loaded(client)
    baseline(client, sid, h, rating=1, target="derivative")
    body = client.get(f"/api/v1/sessions/{sid}/teaching", headers=h).json()
    assert body["worked_example"] is None and body["assisted"] is True
    assert state_of(client, sid, h) == "TEACHING"
    assert advance(client, sid, h, "finish").json()["state"] == "FINISHED"


def test_baseline_unknown_concept_422(client):
    sid, h = loaded(client)
    assert baseline(client, sid, h, target="nope").status_code == 422
