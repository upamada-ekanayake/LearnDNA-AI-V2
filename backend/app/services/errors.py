from __future__ import annotations


class IngestError(Exception):
    """A material was rejected. `code` is stable for the API, `reason` refines pdf_limit_exceeded."""

    def __init__(self, code: str, message: str, reason: str | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.reason = reason


class MappingError(Exception):
    """A concept mapping request was refused. `status` and `code` map straight to the API error."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
