"""Use cases for baseline, teaching, advance and items/next. State changes go through domain.flow.next_state."""
from __future__ import annotations

import zlib
from dataclasses import dataclass
from typing import Any, Iterable, Mapping, Optional

from app.domain import bkt
from app.domain.flow import Facts, InvalidTransition, State, instruction_event_for, next_state
from app.domain.sources import verify_quote
from app.repositories.sessions import SessionRecord
from app.services import families, items as item_factory

BEGINNER_MAX_RATING = 2
MAX_EXPLANATION_WORDS = 200
UNAVAILABLE = "Diagnosis is not available for this concept yet. You can pick a supported concept or finish."
_ORDER = [s.value for s in State]
# Advance events that name a domain event differently.
_DOMAIN_EVENT = {"start_assessing": "start"}
ADVANCE_EVENTS = (
    "teaching_done", "start_assessing", "remediation_viewed", "practice_done", "practice_skipped",
    "start_repeat", "finish", "to_remediation",
)


class FlowError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def _invalid(message: str) -> FlowError:
    return FlowError(409, "invalid_state", message)


def next_action(state: State, beginner: bool) -> str:
    if state is State.PROFILED:
        return "view_teaching" if beginner else "solve"
    if state is State.TEACHING:
        return "view_teaching"
    if state is State.ASSESSING:
        return "solve"
    if state is State.PROFILE_UPDATED:
        return "view_progress"
    if state is State.PROBING:
        return "answer_probe"
    if state in (State.CONCLUDED, State.INCONCLUSIVE):
        return "view_conclusion"
    if state is State.REMEDIATING:
        return "view_remediation"
    if state is State.PRACTICING:
        return "practice"
    if state is State.TRANSFER:
        return "independent_check"
    return "none"


@dataclass
class Ratings:
    items: list[tuple[str, int]]
    target_concept_id: str


class FlowService:
    def __init__(self, sessions, material, learner, events, items, catalogs, diagnosis=None,
                 mastery=None, remediation=None, transfer=None, mapper=None) -> None:
        self._mapper = mapper
        self._diagnosis = diagnosis
        self._mastery, self._remediation, self._transfer = mastery, remediation, transfer
        self._sessions, self._material, self._learner = sessions, material, learner
        self._events, self._items, self._catalogs = events, items, catalogs

    # ---- helpers ----------------------------------------------------------

    def _family(self, session_id: str):
        """(family, catalog) of the session's mapped catalog, or None."""
        return families.resolve(self._sessions, self._catalogs, session_id)

    def is_supported(self, session_id: str, concept_id: Optional[str]) -> bool:
        """Supported = the concept's mapping is supported (or ambiguous and confirmed) and its catalog is usable."""
        return bool(concept_id and self._mapper is not None and self._mapper.is_supported(session_id, concept_id))

    def _is_beginner(self, session_id: str, target: Optional[str]) -> bool:
        row = self._learner.get(session_id, target) if target else None
        return bool(row and row["self_rating"] is not None and row["self_rating"] <= BEGINNER_MAX_RATING)

    def _state(self, record: SessionRecord) -> State:
        return State(self._sessions.get(record.id).state)

    # ---- baseline ---------------------------------------------------------

    def save_baseline(self, record: SessionRecord, ratings: Iterable[tuple[str, int]], target: str) -> dict[str, Any]:
        state = self._state(record)
        current = self._sessions.get(record.id).target_concept_id
        reprofile = state is State.PROFILED and not self.is_supported(record.id, current)
        if state is not State.GRAPH_READY and not reprofile:
            raise _invalid(f"Ratings cannot be saved in state {state.value}.")
        known = {c["id"] for c in self._material.list_concepts(record.id)}
        merged = dict(ratings)
        if target not in known or not set(merged) <= known:
            raise FlowError(422, "validation_error", "Unknown concept in ratings or target.")
        if target not in merged:
            raise FlowError(422, "validation_error", "The target concept needs a rating.")
        self._learner.save_ratings(record.id, [(cid, r, bkt.p_init_from_rating(r)) for cid, r in merged.items()])
        self._sessions.set_target(record.id, target)
        catalog_id = self._mapper.catalog_for(record.id, target) if self._mapper is not None else None
        self._sessions.set_catalog(record.id, catalog_id)
        if self._mastery is not None:
            self._mastery.snapshot(record.id, "baseline")
        if state is State.GRAPH_READY:
            state = next_state(state, "ratings_saved", Facts())
            self._sessions.set_state(record.id, state.value)
        beginner = merged[target] <= BEGINNER_MAX_RATING
        supported = self.is_supported(record.id, target)
        out: dict[str, Any] = {"beginner": beginner, "supported": supported, "state": state.value,
                               "next_action": next_action(state, beginner)}
        if not supported:
            out["message"] = UNAVAILABLE
        return out

    # ---- teaching ---------------------------------------------------------

    def teaching(self, record: SessionRecord) -> dict[str, Any]:
        fresh = self._sessions.get(record.id)
        state, target = State(fresh.state), fresh.target_concept_id
        if state not in (State.PROFILED, State.TEACHING):
            raise _invalid(f"Teaching is not available in state {state.value}.")
        if not self._is_beginner(record.id, target):
            raise _invalid("Teaching is for beginners. Start assessing instead.")
        if state is State.PROFILED:
            new = next_state(state, "start", Facts(supported=self.is_supported(record.id, target), is_beginner=True))
            self._sessions.set_state(record.id, new.value)
        concepts = {c["id"]: c for c in self._material.list_concepts(record.id)}
        chain = [concepts[p] for p in concepts[target]["prerequisite_ids"] if p in concepts] + [concepts[target]]
        out = {
            "explanation_md": self._explanation(chain),
            "worked_example": self._worked_example(record.id) if self.is_supported(record.id, target) else None,
            "source_refs": self._verified_refs(record.id, chain),
            "ai_generated": False,
            "assisted": True,
        }
        return out

    @staticmethod
    def _explanation(chain: list[Mapping[str, Any]]) -> str:
        parts, words = [], 0
        for c in chain:
            line = f"**{c['name']}**: {c['definition']}"
            n = len(line.split())
            if words + n > MAX_EXPLANATION_WORDS:
                break
            parts.append(line)
            words += n
        return "\n\n".join(parts)

    def _worked_example(self, session_id: str) -> dict[str, Any]:
        resolved = self._family(session_id)
        assert resolved is not None
        family, cat = resolved
        family.worked_example_distinct(cat)
        view = getattr(family, "worked_example_view", None)  # a family may add a rendered problem and table
        return view(cat["worked_example"]) if view else dict(cat["worked_example"])

    def _verified_refs(self, session_id: str, chain: list[Mapping[str, Any]]) -> list[dict[str, Any]]:
        chunks = {c.id: c for c in self._material.list_chunks(session_id)}
        refs = []
        for concept in chain:
            for ref in concept["source_refs"]:
                chunk = chunks.get(ref.get("chunk_id"))
                if chunk is not None and verify_quote(ref.get("quote", ""), chunk.text):
                    refs.append({"concept_id": concept["id"], "page": chunk.page, "quote": ref["quote"]})
        return refs

    # ---- advance ----------------------------------------------------------

    def advance(self, record: SessionRecord, event: str) -> dict[str, Any]:
        fresh = self._sessions.get(record.id)
        state, target = State(fresh.state), fresh.target_concept_id
        beginner = self._is_beginner(record.id, target)
        loop = self._events.current_loop(record.id)
        kind = instruction_event_for(event)

        def done(already: bool, new: Optional[State] = None) -> dict[str, Any]:
            s = new or self._state(record)
            return {"state": s.value, "next_action": next_action(s, beginner), "already_applied": already}

        if kind and target and self._events.exists(record.id, target, kind, loop):
            return done(True)
        if event == "finish" and state in (State.FINISHED, State.COMPLETE):
            return done(True)
        if event == "to_remediation" and _ORDER.index(state.value) >= _ORDER.index("REMEDIATING"):
            return done(True)
        if event == "start_assessing" and not beginner and _ORDER.index(state.value) >= _ORDER.index("ASSESSING"):
            return done(True)

        if event == "remediation_viewed" and _ORDER.index(state.value) >= _ORDER.index(State.PRACTICING.value):
            return done(True)
        if event == "start_repeat":
            return self._start_repeat(record, state, target, loop, done)

        supported = self.is_supported(record.id, target)
        if event in ("teaching_done", "start_assessing") and state in (State.PROFILED, State.TEACHING) and not supported:
            raise FlowError(409, "diagnosis_unavailable", UNAVAILABLE)
        if event == "start_assessing" and state is State.PROFILED and beginner:
            raise _invalid("Beginners view the teaching first.")
        facts = Facts(supported=supported, is_beginner=beginner, loop=loop)
        try:
            new = next_state(state, _DOMAIN_EVENT.get(event, event), facts)
        except InvalidTransition as exc:
            raise _invalid(str(exc)) from None
        if kind and target:
            if not self._events.record(record.id, target, kind, loop):
                return done(True)
            row = self._learner.get(record.id, target)
            if row is not None:
                self._learner.set_mastery(record.id, target, bkt.transition(row["mastery"]))
            self._events.mark_transition_applied(record.id, target, kind, loop)
        self._sessions.set_state(record.id, new.value)
        return done(False, new)

    def _start_repeat(self, record, state: State, target: Optional[str], loop: int, done) -> dict[str, Any]:
        """Begin the one allowed repeat loop. The new diagnostic item is created by the next items/next call."""
        if loop == 1 and state is not State.PROFILE_UPDATED:
            return done(True)
        verdict = self._transfer.last_verdict(record.id) if self._transfer is not None else None
        try:
            next_state(state, "start_repeat", Facts(verdict=verdict, loop=loop))  # legality only
        except InvalidTransition as exc:
            raise _invalid(str(exc)) from None
        if not target or not self._events.record(record.id, target, self._events.REPEAT_MARKER, 1):
            return done(True)
        self._sessions.set_state(record.id, State.ASSESSING.value)  # the new diagnostic item is answered next
        return done(False, State.ASSESSING)

    # ---- items ------------------------------------------------------------

    def next_item(self, record: SessionRecord) -> dict[str, Any]:
        fresh = self._sessions.get(record.id)
        state, target = State(fresh.state), fresh.target_concept_id
        if target and not self.is_supported(record.id, target):
            raise FlowError(409, "diagnosis_unavailable", UNAVAILABLE)
        resolved = self._family(record.id)
        if resolved is None:
            raise FlowError(409, "diagnosis_unavailable", UNAVAILABLE)
        family, cat = resolved
        if state is State.PROBING and self._diagnosis is not None:
            return item_factory.public_item(self._diagnosis.current_probe(record), family)
        if state is State.PRACTICING and self._remediation is not None:
            return self._remediation.next_practice(record)
        if state is State.TRANSFER and self._transfer is not None:
            return self._transfer.get_item(record)
        if state is not State.ASSESSING:
            raise _invalid(f"No item is available in state {state.value}.")
        loop = self._events.current_loop(record.id)
        existing = self._items.find_unanswered(record.id, "diagnostic", loop)
        if existing is None:
            assert target is not None
            if loop == 0:
                params = family.diagnostic_params(cat)
            else:
                earlier = self._items.list_for_session(record.id)
                seed = zlib.crc32(record.id.encode()) % 100000 + len(earlier) + 3
                params = item_factory.draw_fresh(lambda e: family.make_diagnostic(seed, e), earlier)
            prompt = family.render_prompt(family.diagnostic_prompt, params)
            existing = self._items.create_once(
                record.id, target, "diagnostic", family.template_id, prompt, params,
                family.diagnostic_expected(params), independent=True, loop=loop,
            )
        return item_factory.public_item(existing, family)
