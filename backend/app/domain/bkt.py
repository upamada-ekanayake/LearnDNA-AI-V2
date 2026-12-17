"""Bayesian Knowledge Tracing with separate observation and transition steps (design 9.3)."""
from __future__ import annotations

SLIP = 0.10
GUESS_FREE_ENTRY = 0.10
GUESS_MULTIPLE_CHOICE = 0.25
TRANSIT = 0.15
_RATING_P_INIT = {1: 0.10, 2: 0.20, 3: 0.35, 4: 0.50, 5: 0.65}
INSTRUCTION_KINDS = ("teaching_viewed", "remediation_completed")


def p_init_from_rating(rating: int) -> float:
    try:
        return _RATING_P_INIT[rating]
    except KeyError:
        raise ValueError("rating must be 1 to 5") from None


def observe(p: float, correct: bool, slip: float = SLIP, guess: float = GUESS_FREE_ENTRY) -> float:
    """Step 1: evidence update from one independent observation. No learning applied."""
    if correct:
        num = p * (1 - slip)
        return num / (num + (1 - p) * guess)
    num = p * slip
    return num / (num + (1 - p) * (1 - guess))


def transition(p: float, transit: float = TRANSIT) -> float:
    """Step 2: learning after an instruction event."""
    return p + (1 - p) * transit


def counts_as_observation(kind: str) -> bool:
    """Only independent items are observations; probes and assisted practice are not."""
    return kind == "independent"


def mastery_state(p: float, n_obs: int, n_correct: int) -> str:
    if n_obs == 0:
        return "not_assessed"
    if p < 0.40:
        return "struggling"
    if p >= 0.80 and n_obs >= 3 and n_correct >= 2:
        return "secure"
    return "developing"


def low_evidence(n_obs: int) -> bool:
    return n_obs < 2


class InstructionLedger:
    """Applies each instruction event's transition once, keyed by (concept, kind, loop)."""

    def __init__(self) -> None:
        self._applied: set[tuple[str, str, int]] = set()

    def apply(self, p: float, concept: str, kind: str, loop: int, transit: float = TRANSIT) -> tuple[float, bool]:
        """Return (new p, applied). A repeated key is a no-op that returns (p, False)."""
        if kind not in INSTRUCTION_KINDS:
            raise ValueError(f"unknown instruction kind: {kind}")
        key = (concept, kind, loop)
        if key in self._applied:
            return p, False
        self._applied.add(key)
        return transition(p, transit), True

    def has_applied(self, concept: str, kind: str, loop: int) -> bool:
        return (concept, kind, loop) in self._applied
