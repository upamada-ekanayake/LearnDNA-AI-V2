"""Template problem `gd_quadratic`: f(x) = (x - c)^2, ground truth, probes, transfer, scoring (design 9.1)."""
from __future__ import annotations

import random
from typing import Any, Iterable, Mapping, Optional

TOL = 1e-6
DONT_KNOW = "dont_know"
LRS = (0.05, 0.1, 0.2, 0.25, 0.5)

SKILLS = ("derivative", "update_direction", "arithmetic")


def gradient(params: Mapping[str, float]) -> float:
    """True gradient: given directly as `g`, or 2 * (x0 - c)."""
    if "g" in params:
        return params["g"]
    return 2 * (params["x0"] - params["c"])


def next_x(params: Mapping[str, float]) -> float:
    return params["x0"] - params["lr"] * gradient(params)


def _num(value: Any) -> Optional[float]:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _eq(a: float, b: float) -> bool:
    return abs(a - b) <= TOL


def answer_class(params: Mapping[str, float], answer: Any) -> str:
    """correct, uphill (x0 + lr*g), no_lr (x0 - g) or other_wrong."""
    a = _num(answer)
    if a is None:
        return "other_wrong"
    x0, lr, g = params["x0"], params["lr"], gradient(params)
    if _eq(a, x0 - lr * g):
        return "correct"
    if _eq(a, x0 + lr * g):
        return "uphill"
    if _eq(a, x0 - g):
        return "no_lr"
    return "other_wrong"


def claim_pattern(params: Mapping[str, float], derivative: Any, operation: Any, result: Any) -> Optional[str]:
    """Which claim-likelihood row applies, or None when the claims are all consistent with the truth."""
    g = gradient(params)
    d = _num(derivative)
    if d is None or not _eq(d, g):
        return "deriv_wrong"
    if operation == "add":
        return "deriv_right_add"
    r = _num(result)
    if operation == "subtract" and (r is None or not _eq(r, next_x(params))):
        return "deriv_right_subtract_result_wrong"
    return None


# ---- probes -------------------------------------------------------------

def _differs(params: Mapping[str, float], earlier: Iterable[Mapping[str, float]]) -> bool:
    return all(params[k] != e[k] for e in earlier for k in params if k in e)


def _draw(template: str, rng: random.Random) -> dict[str, float]:
    if template == "derivative_at":
        c = rng.randint(-5, 5)
        x0 = rng.choice([v for v in range(-6, 9) if v != c])
        return {"c": c, "x0": x0}
    g = rng.choice([v for v in range(-6, 7) if v != 0])
    if template == "update_step":
        return {"x0": rng.randint(-5, 8), "g": g, "lr": rng.choice(LRS)}
    if template == "step_size":
        return {"g": g, "lr": rng.choice(LRS)}
    if template == "arithmetic":
        return {"x0": rng.randint(-5, 8), "lr": rng.choice(LRS), "g": g}
    raise ValueError(f"unknown probe template: {template}")


def _truth(template: str, p: Mapping[str, float]) -> float:
    g = gradient(p)
    if template == "derivative_at":
        return g
    if template in ("update_step", "arithmetic"):
        return p["x0"] - p["lr"] * g
    if template == "step_size":
        return p["lr"] * abs(g)
    raise ValueError(f"unknown probe template: {template}")


def make_probe_item(template: str, seed: int, earlier: Iterable[Mapping[str, float]], attempts: int = 500) -> dict:
    """Probe item whose shared parameters all differ from every earlier item (deterministic for a seed)."""
    earlier = list(earlier)
    rng = random.Random(seed)
    for _ in range(attempts):
        params = _draw(template, rng)
        if _differs(params, earlier):
            return {"template": template, "params": params, "truth": _truth(template, params)}
    raise RuntimeError("could not draw fresh probe parameters")


def truth(template: str, params: Mapping[str, float]) -> float:
    """Ground-truth answer of a probe or practice template."""
    return _truth(template, params)


def classify_outcome(template: str, params: Mapping[str, float], answer: Any, dont_know: bool = False) -> str:
    if dont_know:
        return DONT_KNOW
    a = _num(answer)
    if a is None:
        return "other_wrong"
    g = gradient(params)
    if template == "derivative_at":
        if _eq(a, g):
            return "correct"
        return "sign_flipped" if _eq(a, -g) else "other_wrong"
    if template in ("update_step", "arithmetic"):
        if _eq(a, params["x0"] - params["lr"] * g):
            return "correct"
        if template == "update_step" and _eq(a, params["x0"] + params["lr"] * g):
            return "moved_uphill"
        return "other_wrong"
    if template == "step_size":
        if _eq(a, params["lr"] * abs(g)):
            return "correct"
        return "ignored_lr" if _eq(a, abs(g)) else "other_wrong"
    raise ValueError(f"unknown probe template: {template}")


class _Keep(dict):
    def __missing__(self, key):
        return "{" + key + "}"


def render_prompt(prompt: str, params: Mapping[str, float]) -> str:
    """Fill {placeholders}. A negative center c is written as "(x + 2)" instead of "(x - -2)"."""
    c = params.get("c")
    if isinstance(c, (int, float)) and not isinstance(c, bool) and c < 0:
        prompt = prompt.replace("- {c}", "+ {c_abs}")
        params = {**params, "c_abs": -c}
    return prompt.format_map(_Keep(params))


# ---- transfer -----------------------------------------------------------

def make_transfer(seed: int, earlier: Iterable[Mapping[str, float]], attempts: int = 500) -> dict[str, float]:
    """Transfer item with x0 < c (negative gradient) and c, x0, lr all different from earlier items."""
    earlier = list(earlier)
    rng = random.Random(seed)
    for _ in range(attempts):
        c = rng.randint(-4, 6)
        params = {"c": c, "x0": c - rng.randint(1, 5), "lr": rng.choice(LRS)}
        if _differs(params, earlier):
            return params
    raise RuntimeError("could not draw fresh transfer parameters")


def make_diagnostic(seed: int, earlier: Iterable[Mapping[str, float]], attempts: int = 500) -> dict[str, float]:
    """Repeat-loop diagnostic with x0 > c (positive gradient) and c, x0, lr all different from earlier items."""
    earlier = list(earlier)
    rng = random.Random(seed)
    for _ in range(attempts):
        c = rng.randint(-4, 6)
        params = {"c": c, "x0": c + rng.randint(1, 5), "lr": rng.choice(LRS)}
        if _differs(params, earlier):
            return params
    raise RuntimeError("could not draw fresh diagnostic parameters")


# ---- scoring ------------------------------------------------------------

def _usable(value: Any) -> bool:
    return value is not None and value != DONT_KNOW


def score_transfer(params: Mapping[str, float], fields: Mapping[str, Any],
                   conflicts: Iterable[str] = ()) -> dict:
    """Three sub-skills from their own fields, plus the verdict (design 9.1).

    `fields` has optional keys derivative, operation, result; a missing key, None or
    "dont_know" means not provided. `conflicts` names fields whose claims conflict.
    """
    conflicts = set(conflicts)

    def get(name: str):
        if name in conflicts or not _usable(fields.get(name)):
            return None
        return fields[name]

    g_s = _num(get("derivative"))
    op = get("operation")
    op_s = op if op in ("subtract", "add") else None
    res = _num(get("result"))

    skills = {s: "not_scored" for s in SKILLS}
    if g_s is not None:
        skills["derivative"] = "correct" if _eq(g_s, gradient(params)) else "incorrect"
    if op_s is not None:
        skills["update_direction"] = "correct" if op_s == "subtract" else "incorrect"
    if g_s is not None and op_s is not None and res is not None:
        sign = -1 if op_s == "subtract" else 1
        expected = params["x0"] + sign * params["lr"] * g_s
        skills["arithmetic"] = "correct" if _eq(res, expected) else "incorrect"

    values = set(skills.values())
    if values == {"correct"}:
        verdict = "shown"
    elif "incorrect" in values:
        verdict = "not_yet_shown"
    else:
        verdict = "incomplete"
    return {"skills": skills, "verdict": verdict}


def verdict_is_correct(verdict: str) -> bool:
    """BKT transfer observation is correct only for `shown`."""
    return verdict == "shown"


# ---- independence (9.4) -------------------------------------------------

def is_independent(params: Mapping[str, float], lesson_params: Iterable[Mapping[str, float]],
                   hint_available: bool = False, hint_used: bool = False, shown_before: bool = False,
                   feedback_before_submit: bool = False) -> bool:
    if hint_available or hint_used or shown_before or feedback_before_submit:
        return False
    return not any(all(params.get(k) == v for k, v in lp.items() if k in params) and
                   any(k in params for k in lp) for lp in lesson_params)
