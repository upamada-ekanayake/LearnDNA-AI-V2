"""Bayesian evidence updates and probe selection (design 7.2 to 7.4).

Posteriors are plain dicts mapping hypothesis code to probability. Pure functions only.
"""
from __future__ import annotations

import math
from typing import Mapping, Optional, Sequence

FLOOR = 0.02
TIE = 0.05
DONT_KNOW = "dont_know"
TOP_MIN = 0.75
MARGIN_MIN = 0.30


def normalize(weights: Mapping[str, float]) -> dict[str, float]:
    total = sum(weights.values())
    if total <= 0:
        raise ValueError("cannot normalize weights that sum to zero")
    return {k: v / total for k, v in weights.items()}


def update(posterior: Mapping[str, float], likelihood_row: Mapping[str, float], floor: float = FLOOR) -> dict[str, float]:
    """Multiply by the (floored) likelihood row and renormalize.

    A row that is equal for every hypothesis (such as dont_know) carries no
    information, so the posterior is returned unchanged, bit for bit.
    """
    values = [likelihood_row[h] for h in posterior]
    if all(v == values[0] for v in values):
        return dict(posterior)
    return normalize({h: p * max(likelihood_row[h], floor) for h, p in posterior.items()})


def entropy(posterior: Mapping[str, float]) -> float:
    """Shannon entropy in bits."""
    return -sum(p * math.log2(p) for p in posterior.values() if p > 0)


def eig(posterior: Mapping[str, float], outcomes: Mapping[str, Mapping[str, float]], floor: float = FLOOR) -> float:
    """Expected information gain in bits. The dont_know outcome is ignored."""
    rows = {o: r for o, r in outcomes.items() if o != DONT_KNOW}
    p_outcome = {o: sum(posterior[h] * r[h] for h in posterior) for o, r in rows.items()}
    total = sum(p_outcome.values())
    if total <= 0:
        return 0.0
    expected = 0.0
    for o, r in rows.items():
        po = p_outcome[o] / total
        if po <= 0:
            continue
        expected += po * entropy(update(posterior, r, floor))
    return entropy(posterior) - expected


def disputed_pair(posterior: Mapping[str, float], disputed: Optional[str] = None) -> tuple[str, str]:
    """The disputed hypothesis (default: the top one) and its strongest alternative."""
    first = disputed if disputed is not None else max(posterior, key=posterior.get)
    others = {h: p for h, p in posterior.items() if h != first}
    return first, max(others, key=others.get)


def eig_restricted(posterior: Mapping[str, float], outcomes: Mapping[str, Mapping[str, float]],
                   a: str, b: str, floor: float = FLOOR) -> float:
    """EIG over the two-hypothesis subproblem {a, b}."""
    sub = normalize({a: posterior[a], b: posterior[b]})
    sub_outcomes = {o: {a: r[a], b: r[b]} for o, r in outcomes.items()}
    return eig(sub, sub_outcomes, floor)


def _pick(probes: Sequence[Mapping], asked_ids, score, tie: float):
    candidates = [(p, score(p)) for p in probes if p["id"] not in asked_ids]
    if not candidates:
        return None
    best = max(s for _, s in candidates)
    for probe, s in candidates:  # catalog order
        if best - s < tie:
            return probe
    return None  # unreachable: the best candidate always qualifies


def select_probe(posterior: Mapping[str, float], probes: Sequence[Mapping], asked_ids,
                 tie: float = TIE):
    """Highest EIG among unasked probes. Probes within `tie` bits of the best: first in catalog order."""
    return _pick(probes, asked_ids, lambda p: eig(posterior, p["outcomes"]), tie)


def select_probe_restricted(posterior: Mapping[str, float], probes: Sequence[Mapping], asked_ids,
                            disputed: Optional[str] = None, tie: float = TIE):
    """Dispute variant: EIG restricted to separating `disputed` from its strongest alternative."""
    a, b = disputed_pair(posterior, disputed)
    return _pick(probes, asked_ids, lambda p: eig_restricted(posterior, p["outcomes"], a, b), tie)


def top_and_margin(posterior: Mapping[str, float]) -> tuple[str, float, float]:
    ranked = sorted(posterior.items(), key=lambda kv: kv[1], reverse=True)
    second = ranked[1][1] if len(ranked) > 1 else 0.0
    return ranked[0][0], ranked[0][1], ranked[0][1] - second


def should_conclude(posterior: Mapping[str, float], probes_answered: int) -> bool:
    """Top >= 0.75, margin >= 0.30, and at least one probe answered (R8, R9)."""
    if probes_answered < 1:
        return False
    _, top, margin = top_and_margin(posterior)
    return top >= TOP_MIN and margin >= MARGIN_MIN - 1e-12
