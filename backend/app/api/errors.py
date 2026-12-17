import logging
import uuid

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("learndna.api")

_HTTP_CODES = {
    401: "unauthorized",
    404: "not_found",
    405: "not_found",
    409: "invalid_state",
    413: "payload_too_large",
    415: "unsupported_media",
    422: "validation_error",
    429: "rate_limited",
    503: "model_unavailable",
}


def error_body(code: str, message: str, retryable: bool = False, fallback: str | None = None) -> dict:
    return {"error": {"code": code, "message": message, "retryable": retryable, "fallback": fallback}}


def error_response(
    status: int, code: str, message: str, retryable: bool = False,
    fallback: str | None = None, headers: dict | None = None,
) -> JSONResponse:
    return JSONResponse(error_body(code, message, retryable, fallback), status_code=status, headers=headers)


class RateLimitedError(Exception):
    """Raised by rate-limit dependencies; mapped to the standard 429 body."""


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        # Field locations only; submitted values are never echoed back.
        fields = ", ".join(".".join(str(p) for p in e["loc"]) for e in exc.errors())
        return error_response(422, "validation_error", f"Invalid request: {fields}")

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException):
        if exc.status_code == 404:
            return error_response(404, "not_found", "Resource not found")
        code = _HTTP_CODES.get(exc.status_code, "internal" if exc.status_code >= 500 else "validation_error")
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        return error_response(exc.status_code, code, message, headers=exc.headers)

    @app.exception_handler(RateLimitedError)
    async def _rate(_: Request, __: RateLimitedError):
        return error_response(429, "rate_limited", "Too many requests. Try again shortly.", retryable=True)

    @app.exception_handler(Exception)
    async def _internal(_: Request, exc: Exception):
        error_id = uuid.uuid4().hex[:12]
        log.error("unhandled exception error_id=%s type=%s", error_id, type(exc).__name__)
        return error_response(500, "internal", f"Internal error (id {error_id})")
