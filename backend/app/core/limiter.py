import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import Request
from starlette.types import ASGIApp, Receive, Scope, Send

from app.api.errors import error_response

WINDOW_SECONDS = 60.0


class SlidingWindowLimiter:
    def __init__(self, limit: int, window: float = WINDOW_SECONDS, clock: Callable[[], float] = time.monotonic):
        self.limit = limit
        self.window = window
        self._clock = clock
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str) -> bool:
        now = self._clock()
        hits = self._hits[key]
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            return False
        hits.append(now)
        if len(self._hits) > 10_000:
            self._prune(now)
        return True

    def _prune(self, now: float) -> None:
        for k in [k for k, h in self._hits.items() if not h or now - h[-1] >= self.window]:
            del self._hits[k]


def client_ip(scope_client: tuple | None, forwarded_for: str | None, hops: int) -> str:
    if hops > 0 and forwarded_for:
        parts = [p.strip() for p in forwarded_for.split(",") if p.strip()]
        if len(parts) >= hops:
            return parts[-hops]
    return scope_client[0] if scope_client else "unknown"


def request_client_ip(request: Request) -> str:
    hops = request.app.state.trusted_proxy_hops
    return client_ip(
        (request.client.host, request.client.port) if request.client else None,
        request.headers.get("x-forwarded-for"),
        hops,
    )


def rate_limited_response():
    return error_response(429, "rate_limited", "Too many requests. Try again shortly.", retryable=True,
                          headers={"Retry-After": "60"})


class RateLimitMiddleware:
    """Pure ASGI middleware: per-client-IP limit across all HTTP requests."""

    def __init__(self, app: ASGIApp, limiter: SlidingWindowLimiter, trusted_proxy_hops: int = 0):
        self.app = app
        self.limiter = limiter
        self.hops = trusted_proxy_hops

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        xff = None
        for name, value in scope["headers"]:
            if name == b"x-forwarded-for":
                xff = value.decode("latin-1")
        ip = client_ip(scope.get("client"), xff, self.hops)
        if not self.limiter.allow(ip):
            await rate_limited_response()(scope, receive, send)
            return
        await self.app(scope, receive, send)


def session_creation_limit(request: Request) -> None:
    """FastAPI dependency for session creation endpoints (T8): 10 per minute per client IP."""
    from app.api.errors import RateLimitedError

    if not request.app.state.session_limiter.allow(request_client_ip(request)):
        raise RateLimitedError()
