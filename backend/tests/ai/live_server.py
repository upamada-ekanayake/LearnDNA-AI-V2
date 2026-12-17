"""Manual live server for phase 07 (not collected by pytest).

Starts the real app on a chosen port and records one metadata line per provider call
(purpose, outcome, latency). It never records prompts, learner text, URLs or keys.
Usage from backend/: python -m tests.ai.live_server PORT CALL_LOG [--no-provider]
With --no-provider the provider raises on any call (proves built-in mode makes none).
"""
from __future__ import annotations

import json
import os
import sys
import time

os.environ.setdefault("ALLOWED_ORIGINS", "http://localhost:3000")

import uvicorn

from app.ai import openai_compatible
from app.ai.provider import TransportError

log_path = sys.argv[2] if len(sys.argv) > 2 else os.devnull
forbid = "--no-provider" in sys.argv
_original = openai_compatible.OpenAICompatibleProvider.complete


def _record(purpose: str, outcome: str, ms: int) -> None:
    with open(log_path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"t": time.time(), "purpose": purpose, "outcome": outcome, "ms": ms}) + "\n")


def _logged(self, req):
    start = time.monotonic()
    try:
        out = _original(self, req)
    except TransportError as exc:
        _record(req.purpose, "error:" + str(exc)[:40], int((time.monotonic() - start) * 1000))
        raise
    _record(req.purpose, "ok:" + str(out.finish_reason), out.latency_ms)
    return out


def _forbidden(self, req):
    _record(req.purpose, "FORBIDDEN_CALL_ATTEMPTED", 0)
    raise AssertionError("provider must not be called in this run")


openai_compatible.OpenAICompatibleProvider.complete = _forbidden if forbid else _logged
if forbid:  # also refuse any outbound HTTP from httpx, whichever provider object is built
    import httpx

    def _no_http(self, request, *a, **k):
        _record("httpx", "FORBIDDEN_HTTP_ATTEMPTED", 0)
        raise AssertionError("no outbound HTTP allowed in this run")

    httpx.Client.send = _no_http
if __name__ == "__main__":  # the PDF child re-imports this module; app.main builds an app on import
    from app.core.settings import Settings
    from app.main import create_app
    app = create_app(Settings(), session_limit=1000)
    uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_level="warning")



