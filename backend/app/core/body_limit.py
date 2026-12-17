"""Pure ASGI middleware: cap the multipart upload body while it streams in.

Starlette spools a multipart body to disk before any endpoint code runs, so a
chunked request (no Content-Length) must be counted before the form parser sees it.
"""
import re

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.errors import error_response

MAX_MULTIPART_BYTES = 10 * 1024 * 1024 + 64 * 1024
_UPLOAD_PATH = re.compile(r"^/api/v1/sessions/[^/]+/material/?$")


class MultipartBodyLimitMiddleware:
    def __init__(self, app: ASGIApp, max_bytes: int = MAX_MULTIPART_BYTES):
        self.app = app
        self.max_bytes = max_bytes

    def _applies(self, scope: Scope) -> bool:
        if scope["type"] != "http" or scope["method"] != "POST" or not _UPLOAD_PATH.match(scope["path"]):
            return False
        headers = dict(scope["headers"])
        return headers.get(b"content-type", b"").split(b";")[0].strip().lower() == b"multipart/form-data"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if not self._applies(scope):
            await self.app(scope, receive, send)
            return
        total = 0
        rejected = False

        async def limited_receive() -> Message:
            nonlocal total, rejected
            if rejected:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                total += len(message.get("body", b""))
                if total > self.max_bytes:
                    rejected = True
                    await error_response(413, "payload_too_large", "The request body is too large.")(
                        scope, receive, send)
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message: Message) -> None:
            if not rejected:
                await send(message)

        await self.app(scope, limited_receive, guarded_send)
