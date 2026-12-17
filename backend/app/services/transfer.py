"""Transfer item creation and the hook that routes practice and transfer responses (design 6, 9.1)."""
from __future__ import annotations

import zlib
from typing import Any, Mapping, Optional

from app.domain.flow import Facts, State, next_state
from app.services import families, items as item_factory
from app.services.flow import next_action


class TransferService:
    def __init__(self, sessions, items, responses, events) -> None:
        self._sessions, self._items, self._responses, self._events = sessions, items, responses, events

    def get_item(self, record) -> dict[str, Any]:
        """The unanswered transfer item for this loop, created on first request (POST /items/next in TRANSFER)."""
        loop = self._events.current_loop(record.id)
        family = families.find_family(families.catalog_id_of(self._sessions.get(record.id)))
        existing = self._items.find_unanswered(record.id, "transfer", loop)
        if existing is None:
            earlier = self._items.list_for_session(record.id)
            seed = zlib.crc32(record.id.encode()) % 100000 + len(earlier) + 7
            params = item_factory.draw_fresh(lambda e: family.make_transfer(seed, e), earlier)
            concept = self._sessions.get(record.id).target_concept_id or ""
            existing = self._items.create_once(
                record.id, concept, "transfer", family.template_id,
                family.render_prompt(family.diagnostic_prompt, params), params,
                family.diagnostic_expected(params), independent=True, loop=loop)
        return item_factory.public_item(existing, family)

    def last_verdict(self, session_id: str) -> Optional[str]:
        """Verdict of the most recent answered transfer item, or None."""
        for item in reversed(self._items.list_for_session(session_id)):
            if item["kind"] == "transfer":
                body = self._responses.get_body(session_id, item["id"])
                if body:
                    return body["graded"]["verdict"]
        return None


class LoopHook:
    """DiagnosisHook that handles practice and transfer responses and passes the rest to the diagnosis service."""

    def __init__(self, diagnosis, sessions, items) -> None:
        self._diagnosis, self._sessions, self._items = diagnosis, sessions, items

    def after_response(self, session: Any, item: Mapping[str, Any], response: Mapping[str, Any]) -> Mapping[str, Any]:
        if item["kind"] == "transfer":
            state = next_state(State.TRANSFER, "transfer_recorded", Facts())
            self._sessions.set_state(session.id, state.value)
            return {"state": state.value, "action": next_action(state, False)}
        if item["kind"] == "practice":
            return {"state": State.PRACTICING.value, "action": "practice"}
        return self._diagnosis.after_response(session, item, response)
