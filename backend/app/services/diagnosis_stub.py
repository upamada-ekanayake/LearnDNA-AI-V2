"""Stand-in DiagnosisHook until T15. A wrong diagnostic answer moves to PROBING, a correct one to PROFILE_UPDATED."""
from __future__ import annotations

from typing import Any, Mapping

from app.domain.flow import Facts, State, next_state


class StubDiagnosisHook:
    def __init__(self, sessions) -> None:
        self._sessions = sessions

    def after_response(self, session: Any, item: Mapping[str, Any], response: Mapping[str, Any]) -> dict[str, Any]:
        state = State(self._sessions.get(session.id).state)
        if item["kind"] != "diagnostic" or state is not State.ASSESSING:
            return {"state": state.value, "action": "none"}
        correct = bool(response["graded"]["correct"])
        state = next_state(state, "answer_submitted", Facts(answer_correct=correct))
        if correct:
            self._sessions.set_state(session.id, state.value)
            return {"state": state.value, "action": "view_progress"}
        state = next_state(state, "begin_probing", Facts(plausible_causes=2))
        self._sessions.set_state(session.id, state.value)
        return {"state": state.value, "action": "answer_probe"}
