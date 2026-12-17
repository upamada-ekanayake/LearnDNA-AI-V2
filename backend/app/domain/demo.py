"""Persona simulator for the demo and negative controls (design 14).

It sees only the persona, the phase and the item. It never receives diagnosis state.
"""
from __future__ import annotations

from typing import Any, Mapping

from .problems import gradient

PERSONAS = ("A", "B", "A_retains", "B_retains", "DONT_KNOW", "OMIT_FIELD", "CONFLICT")
_FLIP = {"A", "A_retains"}
_ADD = {"B", "B_retains"}
_RETAINS = {"A_retains", "B_retains"}


def _fmt(v: float) -> str:
    return f"{v:g}"


def _response(answer, reasoning, confidence, fields, dont_know=False) -> dict:
    return {"answer": answer, "reasoning": reasoning, "confidence": confidence,
            "step_fields": fields, "dont_know": dont_know}


def persona_response(persona: str, phase: str, item: Mapping[str, Any]) -> dict:
    """Proposed response for an item. item = {"kind": template name, "params": {...}}."""
    if persona not in PERSONAS:
        raise ValueError(f"unknown persona: {persona}")
    if phase not in ("before", "after"):
        raise ValueError(f"unknown phase: {phase}")
    kind, p = item["kind"], item["params"]
    g = gradient(p)

    if persona == "DONT_KNOW":
        return _response(None, "I don't know.", 1,
                         {"derivative": "dont_know", "operation": "dont_know", "result": "dont_know"}, True)

    flips = persona in _FLIP and (phase == "before" or persona in _RETAINS)
    adds = persona in _ADD and (phase == "before" or persona in _RETAINS)
    g_s = -g if flips else g

    if kind == "gd_quadratic":
        op = "add" if adds else "subtract"
        sign = 1 if adds else -1
        result = p["x0"] + sign * p["lr"] * g_s
        fields = {"derivative": g_s, "operation": op, "result": result}
        reasoning = (f"The derivative is {_fmt(g_s)}, so x_new = {_fmt(p['x0'])} "
                     f"{'+' if adds else '-'} {_fmt(p['lr'])} * {_fmt(g_s)}.")
        if persona == "OMIT_FIELD":
            fields = {"derivative": g, "operation": "subtract"}
            reasoning = f"The derivative is {_fmt(g)} and I subtract."
            result = p["x0"] - p["lr"] * g
        elif persona == "CONFLICT":
            fields = {"derivative": g, "operation": "subtract", "result": p["x0"] - p["lr"] * g}
            reasoning = f"The derivative is {_fmt(-g)}, so I subtract."
            result = fields["result"]
        return _response(result, reasoning, 4, fields)

    if kind == "derivative_at":
        answer = g_s
    elif kind == "update_step":
        answer = p["x0"] + p["lr"] * g if adds else p["x0"] - p["lr"] * g
    elif kind == "step_size":
        answer = p["lr"] * abs(g)
    elif kind == "arithmetic":
        answer = p["x0"] - p["lr"] * g
    else:
        raise ValueError(f"unknown item kind: {kind}")
    return _response(answer, "", 3, {})
