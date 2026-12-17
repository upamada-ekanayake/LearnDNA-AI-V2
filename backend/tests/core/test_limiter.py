from fastapi import Depends
from fastapi.testclient import TestClient

from app.core.limiter import session_creation_limit
from app.main import create_app
from tests.conftest import make_settings


def test_overall_limit_returns_429_standard_body():
    c = TestClient(create_app(make_settings(), overall_limit=3))
    codes = [c.get("/api/v1/health").status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    r = c.get("/api/v1/health")
    body = r.json()["error"]
    assert body["code"] == "rate_limited"
    assert body["retryable"] is True


def test_session_creation_limit_dependency():
    app = create_app(make_settings(), session_limit=2)

    @app.post("/api/v1/_create", dependencies=[Depends(session_creation_limit)])
    def create():
        return {"ok": True}

    c = TestClient(app)
    codes = [c.post("/api/v1/_create").status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    assert c.post("/api/v1/_create").json()["error"]["code"] == "rate_limited"


def _xff_client(hops: int) -> TestClient:
    app = create_app(make_settings(trusted_proxy_hops=hops), overall_limit=2)
    return TestClient(app)


def test_x_forwarded_for_ignored_when_hops_zero():
    c = _xff_client(0)
    codes = [
        c.get("/api/v1/health", headers={"X-Forwarded-For": f"9.9.9.{i}"}).status_code
        for i in range(3)
    ]
    assert codes == [200, 200, 429]


def test_x_forwarded_for_used_when_hops_positive():
    c = _xff_client(1)
    codes = [
        c.get("/api/v1/health", headers={"X-Forwarded-For": f"9.9.9.{i}"}).status_code
        for i in range(4)
    ]
    assert codes == [200, 200, 200, 200]
    # same forwarded client is still limited
    same = [
        c.get("/api/v1/health", headers={"X-Forwarded-For": "7.7.7.7"}).status_code
        for _ in range(3)
    ]
    assert same == [200, 200, 429]


def test_nth_from_right_entry_is_used():
    c = _xff_client(2)
    # spoofed leftmost value varies, trusted 2nd-from-right is constant -> limited
    codes = [
        c.get(
            "/api/v1/health", headers={"X-Forwarded-For": f"1.1.1.{i}, 5.5.5.5, 6.6.6.6"}
        ).status_code
        for i in range(3)
    ]
    assert codes == [200, 200, 429]


# --- P8: client key behind a trusted proxy (TRUSTED_PROXY_HOPS=1) ---
def _hit(c, xff, n=1):
    return [c.get("/api/v1/health", headers={"X-Forwarded-For": xff}).status_code for _ in range(n)]


def test_one_hop_keys_on_rightmost_entry_for_client_proxy_chain():
    # Render-style chain "client, proxy": hops=1 trusts only the entry the proxy appended.
    from app.core.limiter import client_ip
    assert client_ip(("10.0.0.1", 1), "203.0.113.5, 10.0.0.9", 1) == "10.0.0.9"
    assert client_ip(("10.0.0.1", 1), "203.0.113.5", 1) == "203.0.113.5"


def test_one_hop_two_real_clients_do_not_share_a_bucket():
    c = _xff_client(1)
    assert _hit(c, "203.0.113.5", 2) == [200, 200]
    assert _hit(c, "203.0.113.5") == [429]
    assert _hit(c, "198.51.100.7") == [200]


def test_spoofed_leftmost_value_cannot_bypass_limit():
    # Attacker sends a fresh fake prefix on every request; the proxy appends the real client address.
    c = _xff_client(1)
    codes = [c.get("/api/v1/health", headers={"X-Forwarded-For": f"fake-{i}, 203.0.113.5"}).status_code
             for i in range(3)]
    assert codes == [200, 200, 429]


def test_spoofed_prefix_shares_bucket_with_honest_request_from_same_client():
    c = _xff_client(1)
    assert _hit(c, "203.0.113.5", 2) == [200, 200]
    assert _hit(c, "evil, 203.0.113.5") == [429]


def test_session_limiter_uses_same_key_logic():
    from starlette.requests import Request
    from app.core.limiter import request_client_ip
    app = create_app(make_settings(trusted_proxy_hops=1))
    scope = {"type": "http", "app": app, "client": ("10.0.0.1", 5), "headers": [
        (b"x-forwarded-for", b"fake, 203.0.113.5")]}
    assert request_client_ip(Request(scope)) == "203.0.113.5"
