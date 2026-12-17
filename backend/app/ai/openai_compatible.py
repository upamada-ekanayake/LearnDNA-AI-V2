"""OpenAI-compatible chat completions over httpx (OpenAI, Google Gemini's /v1beta/openai, gateways).
One HTTP attempt per call, no retry here: StructuredClient owns the bounded retry."""
from __future__ import annotations
import time
from typing import Optional
import httpx
from pydantic import SecretStr
from app.ai.provider import LLMRequest, LLMResponse, TransportError
DEFAULT_429_WAIT_S = 2.0
DEFAULT_5XX_WAIT_S = 1.0
class OpenAICompatibleProvider:
    def __init__(self, base_url: str, api_key: SecretStr, model: str,
                 client: Optional[httpx.Client] = None) -> None:
        self._url = base_url.rstrip("/") + "/chat/completions"
        self._api_key = api_key
        # Gemini lists ids as "models/gemini-..." but chat completions expect the bare id.
        self._model = model.removeprefix("models/")
        self._client = client or httpx.Client(timeout=30.0)
    def __repr__(self) -> str:
        return f"OpenAICompatibleProvider(model={self._model!r})"
    def complete(self, req: LLMRequest) -> LLMResponse:
        body = {
            "model": self._model,
            "messages": [m.model_dump() for m in req.messages],
            "max_tokens": req.max_tokens,
            "temperature": req.temperature,
        }
        headers = {"Authorization": f"Bearer {self._api_key.get_secret_value()}"}
        start = time.monotonic()
        try:
            resp = self._client.post(self._url, json=body, headers=headers, timeout=req.timeout_s)
        except httpx.TimeoutException:
            raise TransportError("model request timed out", retryable=True) from None
        except httpx.HTTPError:
            raise TransportError("model request failed", retryable=True) from None
        latency = int((time.monotonic() - start) * 1000)
        if resp.status_code == 429:
            raise TransportError("model rate limited 429", retryable=True,
                                 retry_after_s=_retry_after(resp, DEFAULT_429_WAIT_S))
        if resp.status_code >= 500:
            raise TransportError(f"model server error {resp.status_code}", retryable=True,
                                 retry_after_s=_retry_after(resp, DEFAULT_5XX_WAIT_S))
        if resp.status_code >= 400:
            raise TransportError(f"model request rejected {resp.status_code}", retryable=False)
        try:
            data = resp.json()
            choice = data["choices"][0]
            text = choice["message"]["content"]
            if not isinstance(text, str) or not text.strip():
                raise TypeError
            finish = choice.get("finish_reason")
        except (ValueError, KeyError, IndexError, TypeError, AttributeError):
            raise TransportError("malformed model response", retryable=False) from None
        usage = data.get("usage") if isinstance(data.get("usage"), dict) else None
        return LLMResponse(text=text, latency_ms=latency, usage=usage,
                           finish_reason=finish if isinstance(finish, str) else None)
def _retry_after(resp: httpx.Response, default: float) -> float:
    """Seconds from a numeric Retry-After header, else the default. Never negative."""
    raw = resp.headers.get("retry-after", "")
    try:
        return max(0.0, float(raw))
    except ValueError:
        return default
