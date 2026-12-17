"""P7-1: non-finite numbers (inf, NaN) are rejected with 422 at the API boundary."""
import importlib
import inspect
import pkgutil

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

import app.api as api_pkg
from app.main import create_app
from tests.conftest import make_settings

BASE = "/api/v1/sessions"
BAD = ["1e999", "-1e999", "NaN", "Infinity", "-Infinity"]


@pytest.fixture
def client():
    return TestClient(create_app(make_settings(), session_limit=1000), raise_server_exceptions=False)


@pytest.fixture
def session(client):
    body = client.post(BASE, json={}).json()
    return body["session_id"], {"X-Session-Token": body["token"], "Content-Type": "application/json"}


def raw(fields: str) -> str:
    return '{"item_id": "x", "reasoning": "long enough reasoning", "confidence": 3, ' + fields + "}"


@pytest.mark.parametrize("path", ["responses", "responses/preview"])
@pytest.mark.parametrize("bad", BAD)
@pytest.mark.parametrize("field", ["answer", "step_fields.derivative", "step_fields.numerator",
                                   "step_fields.denominator", "step_fields.result"])
def test_response_numbers_reject_non_finite(client, session, path, bad, field):
    sid, headers = session
    if field == "answer":
        fields = f'"answer": {bad}'
    else:
        fields = '"step_fields": {"' + field.split(".")[1] + '": ' + bad + "}"
    r = client.post(f"{BASE}/{sid}/{path}", content=raw(fields), headers=headers)
    assert r.status_code == 422, r.text


def _request_models():
    for info in pkgutil.iter_modules(api_pkg.__path__):
        module = importlib.import_module(f"app.api.{info.name}")
        for _, cls in inspect.getmembers(module, inspect.isclass):
            if (issubclass(cls, BaseModel) and cls.__module__ == module.__name__
                    and cls.model_config.get("extra") == "forbid"):
                yield cls


def test_every_request_model_forbids_non_finite_numbers():
    models = list(_request_models())
    assert len(models) >= 8
    missing = [m.__name__ for m in models if m.model_config.get("allow_inf_nan") is not False]
    assert missing == []
