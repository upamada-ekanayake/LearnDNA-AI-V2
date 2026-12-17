"""Teach-back use case: feedback on the learner's own explanation (R31).
Rules decide everything. In model mode the model may add advisory claims and notes through `merge_with_model`, and any
model problem leaves the rules result. Teach-back never changes mastery, diagnosis, snapshots or the session state.
The learner's text is stored with the feedback (deleted with the session) and is never logged.
"""
from __future__ import annotations
import logging
from typing import Any, Optional
from app.ai import teachback_advice
from app.ai.structured import StructuredClient
from app.domain import bayes, teachback
from app.domain.flow import State
from app.services import families
from app.services.flow import FlowError
MAX_PER_SESSION = 5
LEGAL_STATES = (State.PRACTICING.value, State.TRANSFER.value, State.PROFILE_UPDATED.value, State.COMPLETE.value)
FEEDBACK_KEYS = ("correct_claims", "missing_ideas", "remaining_misconceptions", "contradictions",
                 "suggested_next_action", "coverage", "confidence", "uncertain", "counts_as_mastery", "notes", "method")
log = logging.getLogger("learndna.teachback")
class TeachbackService:
    def __init__(self, sessions, diagnoses, catalogs, remediations, teachbacks, provider=None,
                 usage_reserver=None) -> None:
        self._sessions, self._diagnoses, self._catalogs = sessions, diagnoses, catalogs
        self._remediations, self._teachbacks = remediations, teachbacks
        self._provider, self._reserver = provider, usage_reserver
    # ---- inputs -----------------------------------------------------------
    def _top_code(self, session_id: str) -> Optional[str]:
        """The most supported cause, or None when there is no diagnosis or it is inconclusive."""
        record = self._diagnoses.get(session_id)
        if record is None or record["status"] == "inconclusive":
            return None
        return bayes.top_and_margin(record["data"]["posterior"])[0]
    def _references(self, session_id: str, catalog) -> list[str]:
        """Lesson and worked example texts. A learner who pastes them gets low confidence."""
        texts: list[str] = []
        for loop in (0, 1):
            stored = self._remediations.get(session_id, loop)
            if stored:
                texts.append(stored["lesson_md"])
                texts += [catalog["lessons"][c]["body_md"] for c in stored["hypothesis_codes"]
                          if c in catalog.get("lessons", {})]
        steps = (catalog.get("worked_example") or {}).get("steps_md")
        if steps:
            texts.append(steps)
        return texts
    # ---- use case ---------------------------------------------------------
    def submit(self, record, text: str) -> dict[str, Any]:
        session = self._sessions.get(record.id)
        if session.state not in LEGAL_STATES:
            raise FlowError(409, "invalid_state", f"A teach-back is not available in state {session.state}.")
        resolved = families.resolve(self._sessions, self._catalogs, record.id)
        rubric = self._catalogs.teachback.get("families", {}).get(families.catalog_id_of(session))
        if resolved is None or rubric is None:
            raise FlowError(409, "diagnosis_unavailable", "Teach-back is not available for this concept yet.")
        if self._teachbacks.count(record.id) >= MAX_PER_SESSION:
            raise self._limit()
        _, catalog = resolved
        rules = teachback.evaluate(text, teachback.with_references(rubric, self._references(record.id, catalog)),
                                   self._top_code(record.id))
        feedback = self._advised(session, text, rubric, rules)
        feedback = {k: feedback[k] for k in FEEDBACK_KEYS}
        feedback["counts_as_mastery"] = False
        if not self._teachbacks.add(record.id, text, feedback, MAX_PER_SESSION):
            raise self._limit()
        return feedback
    @staticmethod
    def _limit() -> FlowError:
        return FlowError(429, "rate_limited", f"At most {MAX_PER_SESSION} teach-backs per session.")
    def _advised(self, session, text: str, rubric, rules: dict[str, Any]) -> dict[str, Any]:
        """The rules result, merged with the model's advice only in model mode. Never raises."""
        if session.llm_mode != "model" or self._provider is None or self._reserver is None:
            return rules
        try:
            client = StructuredClient(self._provider, self._reserver, session.id)
            ideas = [{"id": i["id"], "label": i["label"]} for i in rubric["essential_ideas"]]
            advice = teachback_advice.advise(client, text, ideas)
            return rules if advice is None else teachback.merge_with_model(rules, advice, text)
        except Exception as exc:  # any model-side problem keeps the rules result
            log.warning("teach-back advice failed type=%s", type(exc).__name__)
            return rules
