"""T23 (c): in model mode the responses endpoint uses the model reasoning parser; rules-only never does."""
import json

import pytest
from fastapi.testclient import TestClient

from app.ai.fake import FakeProvider
from app.main import create_app
from tests.conftest import make_settings

BASE = "/api/v1/sessions"
TARGET = "update_rule"
REASONING = "I took the slope as minus four and then went the other way from the minus sign."
MODEL_REPLY = json.dumps({"claims": [{"name": "derivative", "value": "minus four"}]})


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


def start(client, llm_mode):
    body = client.post(BASE, json={"llm_mode": llm_mode}).json()
    sid, h = body["session_id"], {"X-Session-Token": body["token"]}
    client.post(f"{BASE}/{sid}/material", json={"sample": "gradient_descent"}, headers=h)
    client.put(f"{BASE}/{sid}/baseline", headers=h, json={
        "ratings": [{"concept_id": TARGET, "rating": 3}], "target_concept_id": TARGET})
    client.post(f"{BASE}/{sid}/advance", json={"event": "start_assessing"}, headers=h)
    item = client.post(f"{BASE}/{sid}/items/next", json={}, headers=h).json()
    return sid, h, item


def answer(item):
    return {"item_id": item["id"], "answer": 5.4, "dont_know": False, "reasoning": REASONING,
            "confidence": 3, "step_fields": None, "hints_used": 0}


def test_model_mode_submit_uses_model_parser_and_reserves_usage(app):
    provider = FakeProvider({"parse_reasoning": [MODEL_REPLY]})
    app.state.responses._provider = provider
    client = TestClient(app)
    sid, h, item = start(client, "model")
    body = client.post(f"{BASE}/{sid}/responses", json=answer(item), headers=h).json()
    model_claims = [c for c in body["claims"] if c["source"] == "model"]
    assert model_claims and model_claims[0]["name"] == "derivative"
    assert float(model_claims[0]["value"]) == -4.0
    assert len(provider.calls) == 1
    assert client.get(f"{BASE}/{sid}", headers=h).json()["model_calls_used"] == 1


def test_preview_never_calls_the_model(app):
    provider = FakeProvider({"parse_reasoning": [MODEL_REPLY]})
    app.state.responses._provider = provider
    client = TestClient(app)
    sid, h, item = start(client, "model")
    client.post(f"{BASE}/{sid}/responses/preview", json=answer(item), headers=h)
    assert provider.calls == []


def test_rules_only_session_makes_no_model_call(app):
    provider = FakeProvider({"parse_reasoning": [MODEL_REPLY]})
    app.state.responses._provider = provider
    client = TestClient(app)
    sid, h, item = start(client, "rules_only")
    body = client.post(f"{BASE}/{sid}/responses", json=answer(item), headers=h).json()
    assert provider.calls == []
    assert all(c["source"] != "model" for c in body["claims"])


def test_fallback_used_true_when_model_parser_unavailable(app):
    from app.ai.provider import ModelUnavailable
    app.state.responses._provider = FakeProvider({"parse_reasoning": [ModelUnavailable("down")]})
    client = TestClient(app)
    sid, h, item = start(client, "model")
    body = client.post(f"{BASE}/{sid}/responses", json=answer(item), headers=h).json()
    assert body["fallback_used"] is True


def test_fallback_used_true_when_model_output_is_rejected(app):
    app.state.responses._provider = FakeProvider({"parse_reasoning": ["not json", "still not json"]})
    client = TestClient(app)
    sid, h, item = start(client, "model")
    body = client.post(f"{BASE}/{sid}/responses", json=answer(item), headers=h).json()
    assert body["fallback_used"] is True


def test_fallback_used_false_when_model_parser_succeeds(app):
    app.state.responses._provider = FakeProvider({"parse_reasoning": [MODEL_REPLY]})
    client = TestClient(app)
    sid, h, item = start(client, "model")
    assert client.post(f"{BASE}/{sid}/responses", json=answer(item), headers=h).json()["fallback_used"] is False


def test_fallback_used_false_in_rules_only_mode(app):
    client = TestClient(app)
    sid, h, item = start(client, "rules_only")
    assert client.post(f"{BASE}/{sid}/responses", json=answer(item), headers=h).json()["fallback_used"] is False
