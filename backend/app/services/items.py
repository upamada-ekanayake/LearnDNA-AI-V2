"""Item construction and the public item shape. `expected` never leaves the server.

Everything specific to a concept family (prompt text, step fields, generators) comes from its Family.
"""
from __future__ import annotations

from typing import Any, Callable, Iterator, Mapping, Sequence, TypeVar

T = TypeVar("T")

LABELS = {
    "diagnostic": "Diagnostic",
    "probe": "Probe",
    "practice": "Assisted practice",
    "transfer": "Independent check",
}


def _earlier_levels(items: Sequence[Mapping[str, Any]]) -> Iterator[list[dict[str, float]]]:
    """Earlier parameters, relaxed step by step only when no fresh draw exists.

    The learning rate has only five values, so a long session cannot always avoid all of them.
    """
    yield [dict(i["params"]) for i in items]
    yield [{k: v for k, v in i["params"].items() if not (k == "lr" and i["kind"] == "probe")} for i in items]
    yield [{k: v for k, v in i["params"].items() if k != "lr"} for i in items]
    # A long session (two loops) uses up the small value ranges. Last resorts: ignore probes, then ignore
    # every item of an earlier loop. Diagnostic and practice items of the current loop are always avoided.
    kept = [i for i in items if i["kind"] != "probe"]
    yield [{k: v for k, v in i["params"].items() if k != "lr"} for i in kept]
    loop = max((i.get("loop", 0) for i in items), default=0)
    yield [{k: v for k, v in i["params"].items() if k != "lr"} for i in kept if i.get("loop", 0) == loop]


def draw_fresh(draw: Callable[[list[dict[str, float]]], T], items: Sequence[Mapping[str, Any]]) -> T:
    """Call `draw(earlier_params)`, relaxing the learning-rate rule only when no fresh draw exists."""
    error: RuntimeError | None = None
    for earlier in _earlier_levels(items):
        try:
            return draw(earlier)
        except RuntimeError as exc:
            error = exc
    assert error is not None
    raise error


def public_item(item: Mapping[str, Any], family) -> dict[str, Any]:
    """The Item payload (design 10). Built field by field so `expected` cannot leak."""
    kind = item["kind"]
    if kind in ("probe", "practice"):
        fields: list[dict[str, Any]] = []
    elif kind == "transfer":
        fields = [{**f, "required": True} for f in family.step_fields]
    else:
        fields = [dict(f) for f in family.step_fields]
    out = {
        "id": item["id"],
        "kind": kind,
        "label": LABELS.get(kind, kind),
        "prompt_md": item["prompt"],
        "input_spec": {"answer": "number", "step_fields": fields},
        "hints_available": bool(item["hints"]),
        "independent": item["independent"],
    }
    if kind == "practice" and item["hints"]:
        out["hint"] = item["hints"][0]
    return out
