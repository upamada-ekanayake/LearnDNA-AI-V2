"""HTTP smoke test for a running LearnDNA backend (and optionally the built frontend). Standard library only.

Local:   backend\\.venv-clean\\Scripts\\python.exe scripts\\smoke_deploy.py --api http://localhost:8780 --frontend http://localhost:3100 --origin http://localhost:3100
Hosted:  backend\\.venv-clean\\Scripts\\python.exe scripts\\smoke_deploy.py --api https://<render-url> --frontend https://<vercel-url> --origin https://<vercel-url>

Creates throw-away demo sessions on the target and deletes none of them (they expire by TTL). Prints no tokens.
Exit code 0 only if every check passes.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request

failed = 0


def check(name: str, ok: bool, detail: str = "") -> bool:
    global failed
    print(("PASS " if ok else "FAIL ") + name + (": " + detail if detail else ""), flush=True)
    if not ok:
        failed += 1
    return ok


def call(method: str, url: str, headers: dict | None = None, body: dict | None = None, timeout: float = 90.0):
    """Returns (status, headers, parsed_json_or_text). Retries on 429 up to 4 times after a pause."""
    data = json.dumps(body).encode() if body is not None else None
    hdrs = dict(headers or {})
    if data is not None:
        hdrs["Content-Type"] = "application/json"
    for attempt in range(5):
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status, rh, raw = resp.status, resp.headers, resp.read()
        except urllib.error.HTTPError as exc:
            status, rh, raw = exc.code, exc.headers, exc.read()
        if status == 429 and attempt < 4:
            time.sleep(15)
            continue
        break
    text = raw.decode("utf-8", "replace")
    try:
        return status, rh, json.loads(text)
    except ValueError:
        return status, rh, text


def run_demo(api: str, family: str) -> None:
    ids = {}
    tokens = {}
    for student in ("A", "B"):
        status, _, body = call("POST", f"{api}/api/v1/demo/sessions", body={"student": student, "family": family})
        if not check(f"demo {family} create student {student}", status == 201, f"status {status}"):
            return
        ids[student] = body["session_id"]
        tokens[student] = body["token"]
    for student in ("A", "B"):
        state = ""
        for _ in range(40):
            status, _, body = call("POST", f"{api}/api/v1/demo/sessions/{ids[student]}/script-step",
                                   headers={"X-Session-Token": tokens[student]}, body={"submit": True})
            if status != 200:
                break
            state = body.get("state", "")
            if state == "COMPLETE":
                break
        check(f"demo {family} student {student} reaches COMPLETE", state == "COMPLETE", f"last state {state or status}")
    status, _, body = call("GET", f"{api}/api/v1/demo/compare?a={ids['A']}&b={ids['B']}",
                           headers={"X-Session-Token-A": tokens["A"], "X-Session-Token-B": tokens["B"]})
    check(f"demo {family} compare", status == 200 and isinstance(body, dict) and "a" in body and "b" in body, f"status {status}")


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--api", required=True, help="backend base URL, no trailing slash")
    p.add_argument("--frontend", default="", help="frontend base URL (optional)")
    p.add_argument("--origin", required=True, help="the frontend origin the backend must allow")
    p.add_argument("--foreign-origin", default="https://evil.example.com")
    p.add_argument("--timeout", type=float, default=120.0, help="seconds to wait for the backend to wake up")
    a = p.parse_args()
    api = a.api.rstrip("/")

    # 1. Health, with a wait for cold start.
    deadline = time.time() + a.timeout
    health = None
    while time.time() < deadline:
        try:
            status, _, body = call("GET", f"{api}/api/v1/health", timeout=30)
            if status == 200 and isinstance(body, dict):
                health = body
                break
        except OSError:
            pass
        time.sleep(5)
    if not check("health 200", health is not None, "" if health is None else f"status={health.get('status')} version={health.get('version')} pdf_upload={health.get('pdf_upload')}"):
        return 1

    # 2. CORS: allowed origin passes the preflight, a foreign origin gets no allow header.
    pre = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-session-token"}
    status, h, _ = call("OPTIONS", f"{api}/api/v1/sessions", headers={"Origin": a.origin, **pre})
    check("CORS preflight allowed origin", status == 200 and h.get("Access-Control-Allow-Origin") == a.origin,
          f"status {status}, allow-origin={h.get('Access-Control-Allow-Origin')}")
    status, h, _ = call("OPTIONS", f"{api}/api/v1/sessions", headers={"Origin": a.foreign_origin, **pre})
    check("CORS preflight foreign origin rejected", h.get("Access-Control-Allow-Origin") is None,
          f"status {status}, allow-origin={h.get('Access-Control-Allow-Origin')}")
    status, h, _ = call("GET", f"{api}/api/v1/health", headers={"Origin": a.foreign_origin})
    check("CORS simple GET foreign origin gets no allow header", h.get("Access-Control-Allow-Origin") is None)

    # 3. Provider status: must be built-in mode unless the deployer chose otherwise.
    status, _, body = call("GET", f"{api}/api/v1/provider/status")
    check("provider status reachable", status == 200, f"status {status}, mode={body.get('mode') if isinstance(body, dict) else '?'}")

    # 4. Session auth behaviour (what a learner sees after the server restarts and the database is empty).
    status, _, body = call("POST", f"{api}/api/v1/sessions", body={})
    ok = status == 201 and isinstance(body, dict)
    check("create session", ok, f"status {status}")
    if ok:
        sid = body.get("session_id") or body.get("id")
        tok = body.get("token") or body.get("session_token")
        status, _, _ = call("GET", f"{api}/api/v1/sessions/{sid}", headers={"X-Session-Token": tok or ""})
        check("get own session 200", status == 200, f"status {status}")
        status, _, _ = call("GET", f"{api}/api/v1/sessions/not-a-real-id", headers={"X-Session-Token": tok or ""})
        check("unknown session id with a valid token gives 404", status == 404, f"status {status}")
    status, _, _ = call("GET", f"{api}/api/v1/sessions/anything", headers={"X-Session-Token": "stale-token-from-before-restart"})
    check("stale or unknown token gives 401 (frontend shows 'session expired')", status == 401, f"status {status}")
    status, _, _ = call("GET", f"{api}/api/v1/sessions/anything")
    check("missing token gives 401", status == 401, f"status {status}")

    # 5. Built-in two-student demo for both topics.
    run_demo(api, "gradient_descent")
    run_demo(api, "probability")

    # 6. Frontend pages, and the API base URL baked into the bundle.
    if a.frontend:
        fe = a.frontend.rstrip("/")
        chunks: set[str] = set()
        for path in ("/", "/demo"):
            status, _, html = call("GET", fe + path)
            check(f"frontend {path} 200", status == 200 and isinstance(html, str), f"status {status}")
            if isinstance(html, str):
                chunks.update(re.findall(r'/_next/static/[^"\']+?\.js', html))
        found = False
        for c in sorted(chunks):
            status, _, js = call("GET", fe + c)
            if status == 200 and isinstance(js, str) and api in js:
                found = True
                break
        check("frontend bundle contains the API base URL", found, "searched %d script files" % len(chunks))

    print("\nRESULT:", "ALL PASSED" if failed == 0 else f"{failed} FAILED")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
