import logging

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.logging import configure_logging
from app.core.settings import Settings
from app.main import create_app
from tests.conftest import SECRET, make_settings


def client(settings=None, **kw) -> TestClient:
    return TestClient(
        create_app(settings or make_settings(), **kw), raise_server_exceptions=False
    )


def test_health_ok():
    r = client().get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    catalogs = body.pop("catalogs")  # other families may be present once registered
    assert body == {"status": "ok", "version": "0.1.0", "pdf_upload": "disabled"}
    assert catalogs["gradient_descent"] == "ok" and set(catalogs.values()) <= {"ok", "disabled"}


def test_unknown_route_uses_standard_error_body():
    r = client().get("/api/v1/nope")
    assert r.status_code == 404
    err = r.json()["error"]
    assert err["code"] == "not_found"
    assert err["retryable"] is False
    assert "fallback" in err and "message" in err


def test_validation_error_is_422_standard_body():
    app = create_app(make_settings())

    @app.get("/api/v1/_needs_int")
    def needs_int(n: int):
        return n

    r = TestClient(app).get("/api/v1/_needs_int?n=abc")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"


def test_unhandled_exception_is_500_without_details():
    app = create_app(make_settings())

    @app.get("/api/v1/_boom")
    def boom():
        raise RuntimeError("secret detail " + SECRET)

    r = TestClient(app, raise_server_exceptions=False).get("/api/v1/_boom")
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "internal"
    assert "secret detail" not in r.text
    assert SECRET not in r.text
    assert "Traceback" not in r.text


@pytest.mark.parametrize("value", [None, "", "  ,  "])
def test_missing_or_empty_allowed_origins_fails(value, monkeypatch):
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    kwargs = {} if value is None else {"allowed_origins": value}
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **kwargs)


def test_allowed_origins_parsed_from_env(monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGINS", "http://a.test, http://b.test")
    s = Settings(_env_file=None)
    assert s.allowed_origins == ["http://a.test", "http://b.test"]
    assert s.llm_mode == "rules_only"
    assert s.max_model_calls_per_session == 60
    assert s.max_model_calls_per_day == 500
    assert s.session_ttl_hours == 24
    assert s.trusted_proxy_hops == 0


def test_secret_not_in_repr_logs_or_bodies(caplog):
    s = make_settings()
    configure_logging(s)
    assert SECRET not in repr(s)
    assert SECRET not in str(s)
    with caplog.at_level(logging.INFO):
        logging.getLogger("learndna.test").info("calling with key %s", SECRET)
        logging.getLogger("learndna.test").info(f"Authorization: Bearer {SECRET}")
    assert SECRET not in caplog.text
    assert "[REDACTED]" in caplog.text
    c = client(s)
    assert SECRET not in c.get("/api/v1/health").text
    assert SECRET not in c.get("/api/v1/missing").text


def test_unknown_origin_gets_no_cors_header():
    r = client().get("/api/v1/health", headers={"Origin": "http://evil.test"})
    assert "access-control-allow-origin" not in r.headers


def test_preflight_allows_origin_and_token_headers():
    r = client().options(
        "/api/v1/health",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "X-Session-Token, Content-Type, X-Session-Token-A, X-Session-Token-B",
        },
    )
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://localhost:3000"
    allowed = r.headers["access-control-allow-headers"].lower()
    for h in ("x-session-token", "x-session-token-a", "x-session-token-b", "content-type"):
        assert h in allowed


def test_preflight_rejects_unknown_origin():
    r = client().options(
        "/api/v1/health",
        headers={"Origin": "http://evil.test", "Access-Control-Request-Method": "GET"},
    )
    assert "access-control-allow-origin" not in r.headers

