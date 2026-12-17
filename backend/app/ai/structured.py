"""StructuredClient: delimiter-wrapped prompts, reservation per call, validation, retry and repair."""
from __future__ import annotations

import json
import secrets
import time
from typing import Callable, Optional, TypeVar

from pydantic import BaseModel, ConfigDict, ValidationError

from app.ai.prompts import PLACEHOLDER
from app.ai.provider import (LLMProvider, LLMRequest, LLMResponse, Message, ModelUnavailable,
                             StructuredOutputError, TransportError)
from app.services.ports import UsageReserver

T = TypeVar("T", bound=BaseModel)
MAX_RETRY_WAIT_S = 10.0


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _json_objects(text: str) -> list[object]:
    """Top-level balanced {...} candidates that parse as JSON objects, in order."""
    found: list[object] = []
    i = 0
    while i < len(text):
        if text[i] != "{":
            i += 1
            continue
        end = _balanced_end(text, i)
        if end is not None:
            try:
                obj = json.loads(text[i:end + 1])
            except ValueError:
                obj = None
            if isinstance(obj, dict):
                found.append(obj)
                i = end + 1
                continue
        i += 1
    return found


def _balanced_end(text: str, start: int) -> Optional[int]:
    depth = 0
    in_str = False
    esc = False
    for j in range(start, len(text)):
        c = text[j]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
        elif c == '"':
            in_str = True
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return j
    return None


def _error_paths(err: ValidationError) -> list[str]:
    paths = {".".join(str(p) for p in e["loc"]) or "(root)" for e in err.errors()}
    return sorted(paths)


class StructuredClient:
    def __init__(self, provider: LLMProvider, reserver: UsageReserver, session_id: str,
                 max_tokens: int = 1024, timeout_s: float = 30.0,
                 sleep: Callable[[float], None] = time.sleep) -> None:
        self._sleep = sleep
        self._provider = provider
        self._reserver = reserver
        self._session_id = session_id
        self._max_tokens = max_tokens
        self._timeout_s = timeout_s

    def call(self, schema: type[T], system: str, untrusted: dict[str, str], purpose: str,
             max_tokens: Optional[int] = None, timeout_s: Optional[float] = None) -> T:
        token = secrets.token_hex(6)
        tag = f"data-{token}"
        blocks = []
        for name, value in untrusted.items():
            clean = str(value)
            while tag in clean:
                clean = clean.replace(tag, "")
            safe_name = "".join(ch for ch in name if ch.isalnum() or ch in "_-")
            blocks.append(f'<{tag} name="{safe_name}">\n{clean}\n</{tag}>')
        messages = [
            Message(role="system", content=system.replace(PLACEHOLDER, tag)),
            Message(role="user", content="\n".join(blocks)),
        ]
        state = {"retried": False, "max_tokens": max_tokens or self._max_tokens,
                 "timeout_s": timeout_s or self._timeout_s}
        resp = self._send(messages, purpose, state)
        parsed, paths = self._parse(schema, resp.text)
        if parsed is not None:
            return parsed
        repair = messages + [
            Message(role="assistant", content="(previous reply rejected)"),
            Message(role="user", content=(
                "Your reply did not match the required JSON schema. Invalid fields: "
                + ", ".join(paths)
                + ". Return one corrected JSON object only.")),
        ]
        resp = self._send(repair, purpose, state)
        parsed, _ = self._parse(schema, resp.text)
        if parsed is None:
            raise StructuredOutputError("model output did not match the schema after one repair")
        return parsed

    def _send(self, messages: list[Message], purpose: str, state: dict) -> LLMResponse:
        req = LLMRequest(messages=messages, max_tokens=state["max_tokens"], temperature=0.0,
                         timeout_s=state["timeout_s"], purpose=purpose)
        self._reserve()
        try:
            return self._provider.complete(req)
        except TransportError as exc:
            if not exc.retryable or state["retried"]:
                raise
            wait = exc.retry_after_s or 0.0
            if wait > MAX_RETRY_WAIT_S:
                raise  # the server asked for a longer pause than a request can wait
            state["retried"] = True
            if wait:
                self._sleep(wait)
        self._reserve()
        return self._provider.complete(req)

    def _reserve(self) -> None:
        if not self._reserver.reserve(self._session_id):
            raise ModelUnavailable("model call cap reached")

    @staticmethod
    def _parse(schema: type[T], text: str) -> tuple[Optional[T], list[str]]:
        paths: list[str] = ["(root)"]
        candidates = _json_objects(text)
        for n, obj in enumerate(reversed(candidates)):
            try:
                return schema.model_validate(obj), []
            except ValidationError as err:
                if n == 0:
                    paths = _error_paths(err)
        return None, paths
