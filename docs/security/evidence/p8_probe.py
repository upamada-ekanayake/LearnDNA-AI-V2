"""Phase 8A in-process probe (no network, no model). Run from backend/ with
ALLOWED_ORIGINS, DATABASE_PATH (temp file) and LLM_MODE=rules_only set.
Prints status codes and header names only; no secret is read."""
from fastapi.testclient import TestClient
from app.main import create_app

c = TestClient(create_app())
wanted = ("server", "x-content-type-options", "content-security-policy", "strict-transport-security",
          "x-frame-options", "referrer-policy")
for p in ["/openapi.json", "/docs", "/redoc", "/api/v1/health"]:
    r = c.get(p)
    print(p, r.status_code, {k: v for k, v in r.headers.items() if k.lower() in wanted})
h = {"Access-Control-Request-Method": "POST"}
r = c.options("/api/v1/sessions", headers={"Origin": "https://evil.example", **h})
print("cors evil origin:", r.status_code, r.headers.get("access-control-allow-origin"))
r = c.options("/api/v1/sessions", headers={"Origin": "https://example.vercel.app", **h})
print("cors allowed origin:", r.status_code, r.headers.get("access-control-allow-origin"))
r = c.post("/api/v1/sessions", json={"llm_mode": "rules_only"})
print("create:", r.status_code, sorted(r.json().keys()) if r.status_code < 300 else r.text[:150])
b = r.json()
sid, tok = b.get("session_id"), b.get("token")
print("no token:", c.get(f"/api/v1/sessions/{sid}").status_code)
print("wrong token:", c.get(f"/api/v1/sessions/{sid}", headers={"X-Session-Token": "x" * 43}).status_code)
s2 = c.post("/api/v1/sessions", json={"llm_mode": "rules_only"}).json()["session_id"]
print("cross-session token:", c.get(f"/api/v1/sessions/{s2}", headers={"X-Session-Token": tok}).status_code)
r = c.post("/api/v1/sessions", content=b"{bad", headers={"content-type": "application/json"})
print("malformed json:", r.status_code, r.text[:140])
