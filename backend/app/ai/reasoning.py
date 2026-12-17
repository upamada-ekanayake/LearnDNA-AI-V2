"""Reasoning analysis: field, pattern and model claims, consistency and conflicts (design section 8).

`consistent` is always computed here from the item parameters, never taken from the model.
"""
from __future__ import annotations

import ast
import operator
import re
from dataclasses import dataclass
from typing import Any, Literal, Mapping, Optional

from pydantic import Field

from app.ai.prompts import load_prompt
from app.ai.provider import ModelUnavailable, StructuredOutputError, TransportError
from app.ai.structured import StrictModel, StructuredClient
from app.domain.problems import DONT_KNOW, TOL, _num, claim_pattern, gradient, next_x

NAMES = ("derivative", "operation", "result")
WEIGHTS = {"field": 1.0, "parser": 1.0, "model": 0.5}
PURPOSE = "parse_reasoning"
PROMPT = "parse_reasoning.v1"


@dataclass
class Claim:
    name: str
    value: Any
    consistent: Optional[bool] = None
    conflict: bool = False
    source: str = "parser"
    own_consistent: Optional[bool] = None  # result only: matches the student's own operation and derivative


# ---- restricted arithmetic ------------------------------------------------

_BIN = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv}
_UNARY = {ast.USub: operator.neg, ast.UAdd: operator.pos}


def safe_eval(expr: str) -> float:
    """Evaluate numbers, + - * /, unary signs and parentheses. Anything else raises ValueError."""
    if not isinstance(expr, str) or not expr.strip() or len(expr) > 200:
        raise ValueError("invalid expression")
    try:
        tree = ast.parse(expr.strip(), mode="eval")
    except (SyntaxError, ValueError, RecursionError) as exc:
        raise ValueError("invalid expression") from exc
    try:
        return float(_walk(tree.body))
    except ZeroDivisionError as exc:
        raise ValueError("division by zero") from exc
    except RecursionError as exc:
        raise ValueError("expression too deep") from exc


def _walk(node: ast.AST) -> float:
    if isinstance(node, ast.Constant):
        if type(node.value) in (int, float):
            return node.value
        raise ValueError("invalid constant")
    if isinstance(node, ast.BinOp) and type(node.op) in _BIN:
        return _BIN[type(node.op)](_walk(node.left), _walk(node.right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY:
        return _UNARY[type(node.op)](_walk(node.operand))
    raise ValueError("unsupported syntax")


# ---- pattern parser -------------------------------------------------------

_N = r"-?\d+(?:\.\d+)?"
_DERIV = re.compile(
    r"(?:derivative|gradient|f\s*'\s*\([^)]*\)|\bg\b)\s*(?:is|=|:|equals|of)?\s*(?:is|=)?\s*\(?\s*(" + _N + r")",
    re.IGNORECASE)
_UPDATE = re.compile(
    r"(" + _N + r")\s*([-+])\s*(\d+(?:\.\d+)?)\s*\*\s*\(?\s*(" + _N + r")\s*\)?(?:\s*=\s*(" + _N + r"))?")
_RESULT = re.compile(r"\b(?:x_?new|x_?1|new\s+x)\s*(?:is|=)\s*(" + _N + r")(?!\s*[-+*/\d.])", re.IGNORECASE)


def _clean(text: str) -> str:
    return text.replace("\u2212", "-").replace("\u2013", "-")


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= TOL


def pattern_parse(reasoning: str, params: Mapping[str, float]) -> list[Claim]:
    text = _clean(reasoning or "")
    claims: list[Claim] = []
    for m in _DERIV.finditer(text):
        claims.append(Claim("derivative", float(m.group(1)), source="parser"))
    m = _UPDATE.search(text)
    if m and _close(float(m.group(1)), params["x0"]) and _close(float(m.group(3)), params["lr"]):
        sign = m.group(2)
        claims.append(Claim("operation", "subtract" if sign == "-" else "add", source="parser"))
        claims.append(Claim("derivative", float(m.group(4)), source="parser"))
        result: Optional[float] = None
        if m.group(5) is not None:
            result = float(m.group(5))
        else:
            expr = text[m.start():m.end()]
            try:
                result = safe_eval(expr)
            except ValueError:
                result = None
        if result is not None:
            claims.append(Claim("result", result, source="parser"))
    elif (r := _RESULT.search(text)):
        claims.append(Claim("result", float(r.group(1)), source="parser"))
    return _dedupe(claims)


def _same(name: str, a: Any, b: Any) -> bool:
    if name == "operation":
        return a == b
    na, nb = _num(a), _num(b)
    return na is not None and nb is not None and _close(na, nb)


def _dedupe(claims: list[Claim]) -> list[Claim]:
    out: list[Claim] = []
    for c in claims:
        if not any(o.name == c.name and o.source == c.source and _same(c.name, o.value, c.value) for o in out):
            out.append(c)
    return out


# ---- field claims ---------------------------------------------------------

def field_claims(step_fields: Mapping[str, Any]) -> list[Claim]:
    claims: list[Claim] = []
    for name in NAMES:
        raw = step_fields.get(name)
        if raw is None or raw == DONT_KNOW:
            continue
        if name == "operation":
            if raw in ("subtract", "add"):
                claims.append(Claim(name, raw, source="field"))
            continue
        num = _num(raw)
        if num is not None:
            claims.append(Claim(name, num, source="field"))
    return claims


# ---- model parser ---------------------------------------------------------

class _ModelClaim(StrictModel):
    name: Literal["derivative", "operation", "result"]
    value: str = Field(max_length=40)


class _ModelOut(StrictModel):
    claims: list[_ModelClaim] = Field(default_factory=list, max_length=3)


_UNITS = {w: i for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
    "sixteen seventeen eighteen nineteen".split())}
_TENS = {w: 10 * (i + 2) for i, w in enumerate(
    "twenty thirty forty fifty sixty seventy eighty ninety".split())}


def words_to_number(text: str) -> Optional[float]:
    """'minus four' -> -4.0, 'forty-two' -> 42.0. Anything else (including extra words) gives None."""
    words = re.split(r"[\s-]+", (text or "").strip().lower())
    sign = 1.0
    if words and words[0] in ("minus", "negative"):
        sign, words = -1.0, words[1:]
    if len(words) == 1 and words[0] in _UNITS:
        return sign * _UNITS[words[0]]
    if len(words) == 1 and words[0] in _TENS:
        return sign * _TENS[words[0]]
    if len(words) == 2 and words[0] in _TENS and 1 <= _UNITS.get(words[1], 0) <= 9:
        return sign * (_TENS[words[0]] + _UNITS[words[1]])
    return None


_OP_WORDS = {"-": "subtract", "minus": "subtract", "subtract": "subtract",
             "+": "add", "plus": "add", "add": "add"}


def model_parse(client: Any, reasoning: str, params: Mapping[str, float]) -> list[Claim]:
    try:
        out = client.call(_ModelOut, load_prompt(PROMPT), {"reasoning": reasoning}, PURPOSE)
    except (ModelUnavailable, StructuredOutputError, TransportError):  # outage or rate limit: field/pattern claims only
        return []
    text = _clean(reasoning or "")
    claims: list[Claim] = []
    for mc in out.claims:
        value = _clean(mc.value).strip()
        if not value or value not in text:
            continue
        if mc.name == "operation":
            op = _OP_WORDS.get(value.lower())
            if op:
                claims.append(Claim("operation", op, source="model"))
            continue
        num = _num(value.strip("()"))
        if num is None:
            num = words_to_number(value)
        if num is not None:
            claims.append(Claim(mc.name, num, source="model"))
    return _dedupe(claims)


# ---- analysis -------------------------------------------------------------

def _consistency(params: Mapping[str, float], claims: list[Claim]) -> None:
    g = gradient(params)
    for c in claims:
        if c.name == "derivative":
            c.consistent = _close(c.value, g)
        elif c.name == "operation":
            c.consistent = c.value == "subtract"
        elif c.name == "result":
            c.consistent = _close(c.value, next_x(params))


def _own_arithmetic(params: Mapping[str, float], claims: list[Claim]) -> None:
    usable = {n: [c for c in claims if c.name == n and not c.conflict] for n in NAMES}
    if not all(len(usable[n]) >= 1 for n in NAMES):
        return
    g_s, op, res = usable["derivative"][0], usable["operation"][0], usable["result"]
    sign = -1 if op.value == "subtract" else 1
    expected = params["x0"] + sign * params["lr"] * g_s.value
    for c in res:
        c.own_consistent = _close(c.value, expected)


def _mark_conflicts(claims: list[Claim]) -> list[str]:
    names: list[str] = []
    for name in NAMES:
        group = [c for c in claims if c.name == name]
        if any(not _same(name, group[0].value, c.value) for c in group[1:]):
            for c in group:
                c.conflict = True
            names.append(name)
    return names


def analyze(params: Mapping[str, float], reasoning: str, step_fields: Mapping[str, Any],
            structured_client: Optional[Any] = None) -> dict:
    claims = field_claims(step_fields or {}) + pattern_parse(reasoning, params)
    covered = {c.name for c in claims}
    if structured_client is not None and covered != set(NAMES):
        claims += model_parse(structured_client, reasoning, params)
    _consistency(params, claims)
    conflicts = _mark_conflicts(claims)
    _own_arithmetic(params, claims)
    ok = {n: next((c.value for c in claims if c.name == n and not c.conflict), None) for n in NAMES}
    pattern = None
    if ok["derivative"] is not None:
        pattern = claim_pattern(params, ok["derivative"], ok["operation"], ok["result"])
    return {"claims": claims, "conflicts": conflicts, "pattern": pattern, "weights": dict(WEIGHTS)}
