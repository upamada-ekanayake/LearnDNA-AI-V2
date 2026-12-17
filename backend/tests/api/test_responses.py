import json
import logging

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.repositories.db import connect
from tests.conftest import make_settings

TARGET = "update_rule"
BASE = "/api/v1/sessions"
REASON_A = "The gradient is -4 so I subtract it."
REASON_B = "The gradient is 4 and I add it to x."


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


def assessing(client):
    body = client.post(BASE, json={}).json()
    sid, h = body["session_id"], {"X-Session-Token": body["token"]}
    client.post(f"{BASE}/{sid}/material", json={"sample": "gradient_descent"}, headers=h)
    client.put(f"{BASE}/{sid}/baseline", headers=h, json={
        "ratings": [{"concept_id": TARGET, "rating": 3}], "target_concept_id": TARGET})
    assert client.post(f"{BASE}/{sid}/advance", json={"event": "start_assessing"}, headers=h).status_code == 200
    item = client.post(f"{BASE}/{sid}/items/next", json={}, headers=h).json()
    return sid, h, item


def payload(item, **kw):
    body = {"item_id": item["id"], "answer": 5.4, "dont_know": False, "reasoning": REASON_A,
            "confidence": 3, "step_fields": {"derivative": -4, "operation": "subtract", "result": 5.4},
            "hints_used": 0}
    body.update(kw)
    return body


def submit(client, sid, h, body):
    return client.post(f"{BASE}/{sid}/responses", json=body, headers=h)


def rows(app, sid):
    with connect(app.state.settings.database_path) as c:
        return [dict(r) for r in c.execute("SELECT * FROM responses WHERE session_id = ?", (sid,))]


def test_student_a_claims_pattern_and_probing(app, client):
    sid, h, item = assessing(client)
    r = submit(client, sid, h, payload(item))
    assert r.status_code == 200
    b = r.json()
    assert b["graded"]["correct"] is False and b["graded"]["expected_shown"] is False
    assert b["fallback_used"] is False and b["conflicts"] == []
    assert {"name": "derivative", "value": -4.0, "consistent": False, "source": "field", "conflict": False} in b["claims"]
    assert b["next"]["state"] == "PROBING" and b["next"]["action"] == "answer_probe"
    assert json.loads(rows(app, sid)[0]["pattern"]) == "deriv_wrong"
    assert client.get(f"{BASE}/{sid}", headers=h).json()["state"] == "PROBING"


def test_student_b_pattern_deriv_right_add(app, client):
    sid, h, item = assessing(client)
    b = submit(client, sid, h, payload(item, reasoning=REASON_B,
                                       step_fields={"derivative": 4, "operation": "add", "result": 5.4})).json()
    assert json.loads(rows(app, sid)[0]["pattern"]) == "deriv_right_add"
    assert b["next"]["state"] == "PROBING"


def test_correct_answer_goes_to_profile_updated(client):
    sid, h, item = assessing(client)
    b = submit(client, sid, h, payload(item, answer=4.6, reasoning="The gradient is 4 so x - 0.1*4 = 4.6",
                                       step_fields={"derivative": 4, "operation": "subtract", "result": 4.6})).json()
    assert b["graded"]["correct"] is True
    assert b["next"] == {"state": "PROFILE_UPDATED", "action": "view_progress"}
    assert client.get(f"{BASE}/{sid}", headers=h).json()["state"] == "PROFILE_UPDATED"


def test_short_reasoning_rejected(client):
    sid, h, item = assessing(client)
    assert submit(client, sid, h, payload(item, reasoning="short")).status_code == 422


def test_dont_know_accepted_with_empty_reasoning(app, client):
    sid, h, item = assessing(client)
    r = submit(client, sid, h, payload(item, answer=None, dont_know=True, reasoning="", step_fields=None))
    assert r.status_code == 200
    assert r.json()["graded"]["correct"] is False and r.json()["claims"] == []
    assert rows(app, sid)[0]["dont_know"] == 1


@pytest.mark.parametrize("extra", [{"confidence": 0}, {"confidence": 6}, {"hints_used": -1}, {"bogus": 1},
                                   {"step_fields": {"operation": "multiply"}}])
def test_invalid_payload_422(client, extra):
    sid, h, item = assessing(client)
    assert submit(client, sid, h, payload(item, **extra)).status_code == 422


def test_duplicate_submission_returns_stored_body(app, client):
    sid, h, item = assessing(client)
    first = submit(client, sid, h, payload(item))
    second = submit(client, sid, h, payload(item, answer=4.6, confidence=1))
    assert second.status_code == 200 and second.json() == first.json()
    assert len(rows(app, sid)) == 1


def test_unknown_item_and_other_session_404(client):
    sid, h, item = assessing(client)
    assert submit(client, sid, h, payload(item, item_id="nope")).status_code == 404
    sid2, h2, _ = assessing(client)
    assert submit(client, sid2, h2, payload(item)).status_code == 404
    assert submit(client, sid2, h, payload(item)).status_code == 404


def test_item_must_be_current(app, client):
    sid, h, item = assessing(client)
    app.state.items.create(sid, TARGET, "probe", "gd_quadratic", "p", {"g": 2, "lr": 0.1, "x0": 1},
                           {"answer": 0.8}, independent=True)
    r = submit(client, sid, h, payload(item))
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"


def test_preview_returns_conflict_and_stores_nothing(app, client):
    sid, h, item = assessing(client)
    body = payload(item, reasoning="The derivative is -4 here.",
                   step_fields={"derivative": 4, "operation": "subtract", "result": 4.6})
    r = client.post(f"{BASE}/{sid}/responses/preview", json=body, headers=h)
    assert r.status_code == 200
    assert r.json()["conflicts"] == [{"name": "derivative", "field_value": 4.0, "reasoning_value": -4.0}]
    assert any(c["conflict"] for c in r.json()["claims"])
    assert rows(app, sid) == []
    assert client.get(f"{BASE}/{sid}", headers=h).json()["state"] == "ASSESSING"


def test_submit_returns_conflict(client):
    sid, h, item = assessing(client)
    b = submit(client, sid, h, payload(item, reasoning="The derivative is -4 here.",
                                       step_fields={"derivative": 4, "operation": "subtract", "result": 4.6})).json()
    assert [c["name"] for c in b["conflicts"]] == ["derivative"]


def test_confident_error_flag(client):
    sid, h, item = assessing(client)
    assert submit(client, sid, h, payload(item, confidence=5)).json()["graded"]["confident_error"] is True
    sid, h, item = assessing(client)
    assert submit(client, sid, h, payload(item, confidence=2)).json()["graded"]["confident_error"] is False
    sid, h, item = assessing(client)
    b = submit(client, sid, h, payload(item, confidence=5, answer=None, dont_know=True, step_fields=None)).json()
    assert b["graded"]["confident_error"] is False


def test_hints_mark_assisted_and_independent_item_is_independent(app, client):
    sid, h, item = assessing(client)
    b = submit(client, sid, h, payload(item, hints_used=1)).json()
    assert b["graded"]["assistance"] == "assisted" and rows(app, sid)[0]["assistance"] == "assisted"
    sid, h, item = assessing(client)
    assert submit(client, sid, h, payload(item)).json()["graded"]["assistance"] == "independent"


def test_expected_never_in_body(client):
    sid, h, item = assessing(client)
    text = submit(client, sid, h, payload(item)).text
    assert "expected" not in text.replace("expected_shown", "") and "4.6" not in text


def test_reasoning_never_logged(caplog, client):
    sid, h, item = assessing(client)
    secret = "zebra-unique-reasoning-7731 gradient is -4"
    with caplog.at_level(logging.DEBUG):
        logging.getLogger().setLevel(logging.DEBUG)
        client.post(f"{BASE}/{sid}/responses/preview", json=payload(item, reasoning=secret), headers=h)
        submit(client, sid, h, payload(item, reasoning=secret))
    assert "zebra-unique-reasoning-7731" not in caplog.text
    assert "zebra-unique-reasoning-7731" not in " ".join(str(r.args) for r in caplog.records)


def transfer(app, client, fields, reasoning="My working is written in the fields."):
    sid, h, _ = assessing(client)
    app.state.sessions.set_state(sid, "TRANSFER")
    item = app.state.items.create(sid, TARGET, "transfer", "gd_quadratic", "t", {"c": -2, "x0": -4, "lr": 0.25},
                                  {"answer": -3, "derivative": -4}, independent=True)
    return submit(client, sid, h, {"item_id": item["id"], "answer": fields.get("result"), "reasoning": reasoning,
                                   "confidence": 3, "step_fields": fields, "hints_used": 0})


def test_transfer_missing_result_incomplete(client, app):
    r = transfer(app, client, {"derivative": -4, "operation": "subtract"})
    g = r.json()["graded"]
    assert r.status_code == 200
    assert g["subskills"] == {"derivative": "correct", "update_direction": "correct", "arithmetic": "not_scored"}
    assert g["verdict"] == "incomplete" and g["correct"] is False


def test_transfer_all_correct_shown(client, app):
    g = transfer(app, client, {"derivative": -4, "operation": "subtract", "result": -3}).json()["graded"]
    assert g["verdict"] == "shown" and g["correct"] is True


def test_transfer_conflict_is_not_scored(client, app):
    g = transfer(app, client, {"derivative": -4, "operation": "subtract", "result": -3},
                 reasoning="The derivative is 4 for this problem.").json()["graded"]
    assert g["subskills"]["derivative"] == "not_scored" and g["verdict"] == "incomplete"


def test_transfer_dont_know_step_not_scored(client, app):
    g = transfer(app, client, {"derivative": "dont_know", "operation": "subtract", "result": -3}).json()["graded"]
    assert g["subskills"]["derivative"] == "not_scored" and g["verdict"] != "shown"
