from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import make_settings


def _client() -> TestClient:
    return TestClient(create_app(make_settings()))


def test_openapi_schema_is_not_served():
    c = _client()
    assert c.get("/openapi.json").status_code == 404
    assert c.get("/docs").status_code == 404
    assert c.get("/redoc").status_code == 404


def test_health_still_served():
    assert _client().get("/api/v1/health").status_code == 200


def test_nosniff_on_success_and_error_responses():
    c = _client()
    assert c.get("/api/v1/health").headers["x-content-type-options"] == "nosniff"
    missing = c.get("/api/v1/does-not-exist")
    assert missing.status_code == 404
    assert missing.headers["x-content-type-options"] == "nosniff"


def test_nosniff_on_rate_limited_response():
    c = TestClient(create_app(make_settings(), overall_limit=1))
    c.get("/api/v1/health")
    r = c.get("/api/v1/health")
    assert r.status_code == 429
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["cache-control"] == "no-store"


def test_api_responses_are_not_cacheable():
    c = _client()
    assert c.get("/api/v1/health").headers["cache-control"] == "no-store"
    created = c.post("/api/v1/sessions", json={})
    assert created.headers["cache-control"] == "no-store"


def test_security_headers_survive_cors_preflight():
    c = _client()
    r = c.options("/api/v1/health", headers={
        "Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"})
    assert r.headers["x-content-type-options"] == "nosniff"
