"""LLM provider interface, request and response types, and errors."""
from __future__ import annotations

from typing import Any, Literal, Optional, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict


class ModelUnavailable(Exception):
    """No model call can be made (rules-only mode or usage cap reached). Callers use their fallback."""


class TransportError(Exception):
    def __init__(self, message: str, retryable: bool = False,
                 retry_after_s: Optional[float] = None) -> None:
        super().__init__(message)
        self.retryable = retryable
        self.retry_after_s = retry_after_s  # server hint (Retry-After) or a default wait; None = retry now


class StructuredOutputError(Exception):
    """The model did not return output that validates against the schema."""


class Message(BaseModel):
    model_config = ConfigDict(frozen=True)
    role: Literal["system", "user", "assistant"]
    content: str


class LLMRequest(BaseModel):
    messages: list[Message]
    max_tokens: int = 1024
    temperature: float = 0.0
    timeout_s: float = 30.0
    purpose: str = "unspecified"

    def __repr__(self) -> str:  # never print learner text
        return f"LLMRequest(purpose={self.purpose!r}, messages={len(self.messages)})"


class LLMResponse(BaseModel):
    text: str
    latency_ms: int = 0
    usage: Optional[dict[str, Any]] = None
    finish_reason: Optional[str] = None

    def __repr__(self) -> str:
        return f"LLMResponse(len={len(self.text)}, latency_ms={self.latency_ms})"


@runtime_checkable
class LLMProvider(Protocol):
    def complete(self, req: LLMRequest) -> LLMResponse: ...
