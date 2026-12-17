"""Diagnostic state machine (design 6). `next_state` is pure."""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Optional

MAX_PROBES = 5
INITIAL_BUDGET = 3
DISPUTE_EXTRA = 2


class State(str, Enum):
    CREATED = "CREATED"
    MATERIAL_READY = "MATERIAL_READY"
    GRAPH_READY = "GRAPH_READY"
    PROFILED = "PROFILED"
    TEACHING = "TEACHING"
    ASSESSING = "ASSESSING"
    HYPOTHESIZING = "HYPOTHESIZING"
    PROBING = "PROBING"
    CONCLUDED = "CONCLUDED"
    INCONCLUSIVE = "INCONCLUSIVE"
    REMEDIATING = "REMEDIATING"
    PRACTICING = "PRACTICING"
    TRANSFER = "TRANSFER"
    PROFILE_UPDATED = "PROFILE_UPDATED"
    COMPLETE = "COMPLETE"
    FINISHED = "FINISHED"


class InvalidTransition(Exception):
    """The event is not legal in the current state (API maps this to 409 invalid_state)."""


@dataclass(frozen=True)
class Facts:
    supported: bool = True
    is_beginner: bool = False
    answer_correct: Optional[bool] = None
    probes_asked: int = 0
    probes_answered: int = 0
    probe_budget: int = INITIAL_BUDGET
    unasked_probes: int = 0
    threshold_met: bool = False
    dispute_remaining: int = 0  # extra dispute probes still to ask after this answer
    disputes_before: int = 0
    verdict: Optional[str] = None
    loop: int = 0
    plausible_causes: int = 2


_INSTRUCTION = {
    "teaching_done": "teaching_viewed",
    "practice_done": "remediation_completed",
    "practice_skipped": "remediation_completed",
}


def instruction_event_for(event: str) -> Optional[str]:
    """The BKT instruction event an advance event triggers, if any."""
    return _INSTRUCTION.get(event)


def dispute_grant(asked: int, unasked: int, first: bool) -> int:
    """Extra probes a dispute grants: min(2, unasked, 5 - asked) on the first dispute, else 0."""
    if not first:
        return 0
    return max(0, min(DISPUTE_EXTRA, unasked, MAX_PROBES - asked))


def _bad(state: State, event: str, why: str = "") -> InvalidTransition:
    return InvalidTransition(f"event '{event}' is not legal in state {state.value}" + (f": {why}" if why else ""))


def next_state(state: State, event: str, facts: Facts) -> State:
    S = State
    if state is S.CREATED and event == "material_ingested":
        return S.MATERIAL_READY
    if state is S.MATERIAL_READY and event == "graph_built":
        return S.GRAPH_READY
    if state is S.GRAPH_READY and event == "ratings_saved":
        return S.PROFILED
    if state is S.PROFILED and event == "start":
        if facts.is_beginner:
            return S.TEACHING
        if not facts.supported:
            raise _bad(state, event, "diagnosis unavailable")
        return S.ASSESSING
    if state is S.TEACHING and event == "teaching_done":
        if not facts.supported:
            raise _bad(state, event, "diagnosis unavailable")
        return S.ASSESSING
    if state in (S.PROFILED, S.TEACHING) and event == "finish":
        if facts.supported:
            raise _bad(state, event, "concept is supported")
        return S.FINISHED
    if state is S.ASSESSING and event == "answer_submitted":
        if facts.answer_correct is None:
            raise _bad(state, event, "answer not graded")
        return S.PROFILE_UPDATED if facts.answer_correct else S.HYPOTHESIZING
    if state is S.HYPOTHESIZING and event == "begin_probing":
        if facts.plausible_causes > 1 or facts.probes_answered < 1:
            return S.PROBING
        raise _bad(state, event, "no probe needed")
    if state is S.PROBING and event == "probe_answered":
        return _after_probe(facts)
    if state in (S.CONCLUDED, S.INCONCLUSIVE) and event == "to_remediation":
        return S.REMEDIATING
    if state in (S.CONCLUDED, S.INCONCLUSIVE) and event == "dispute":
        granted = dispute_grant(facts.probes_asked, facts.unasked_probes, facts.disputes_before == 0)
        return S.PROBING if granted > 0 else state
    if state is S.REMEDIATING and event == "remediation_viewed":
        return S.PRACTICING
    if state is S.PRACTICING and event in ("practice_done", "practice_skipped"):
        return S.TRANSFER
    if state is S.TRANSFER and event == "transfer_recorded":
        return S.PROFILE_UPDATED
    if state is S.PROFILE_UPDATED and event == "start_repeat":
        if facts.verdict in ("not_yet_shown", "incomplete") and facts.loop == 0:
            return S.HYPOTHESIZING
        raise _bad(state, event, "repeat loop not allowed")
    if state is S.PROFILE_UPDATED and event == "finish":
        return S.COMPLETE
    raise _bad(state, event)


def _after_probe(f: Facts) -> State:
    if f.dispute_remaining > 0:
        return State.PROBING  # extra dispute probes are all asked before re-evaluating
    if f.threshold_met and f.probes_answered >= 1:
        return State.CONCLUDED
    if f.probes_asked >= f.probe_budget or f.unasked_probes <= 0:
        return State.INCONCLUSIVE
    return State.PROBING
