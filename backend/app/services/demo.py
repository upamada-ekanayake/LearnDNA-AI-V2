"""Demo use cases: scripted persona sessions and the side-by-side summary (design 10, 14).

Every step goes through the same services the public API uses. The persona simulator is given only the
item kind and parameters, never the diagnosis or an expected answer.
"""
from __future__ import annotations

from typing import Any, Callable, Mapping, Optional

from app.domain.flow import State
from app.services import families
from app.services.flow import FlowError

DEFAULT_FAMILY = families.DEFAULT_CATALOG_ID
BASELINE_RATING = 3
MIN_REASONING = 10
PAD_REASONING = "Worked this out on paper."
SOLVING_STATES = ("ASSESSING", "PROBING", "PRACTICING", "TRANSFER")
REMEDIATION_DONE = "remediation_completed"
# These controls only differ in how they fill the independent check. Before it they answer like persona A,
# because a correct first answer would end the loop before any transfer item exists.
TRANSFER_ONLY = ("OMIT_FIELD", "CONFLICT")
RequestFactory = Callable[[dict[str, Any]], Any]


class DemoService:
    def __init__(self, sessions, job_runner, flow, items, responses_repo, responses, remediation,
                 remediations_repo, diagnosis, mastery, events, catalogs, mapper=None) -> None:
        self._mapper = mapper
        self._sessions, self._runner, self._flow, self._items = sessions, job_runner, flow, items
        self._responses_repo, self._responses, self._remediation = responses_repo, responses, remediation
        self._remediations, self._diagnosis, self._mastery = remediations_repo, diagnosis, mastery
        self._events, self._catalogs = events, catalogs

    # ---- create -----------------------------------------------------------

    def create(self, persona: str, family: str = DEFAULT_FAMILY) -> dict[str, Any]:
        if not self._runner.has_sample(family):
            raise FlowError(422, "validation_error", f"The {family} demo is not available.")
        session_id, token = self._sessions.create("rules_only")
        self._sessions.set_persona(session_id, persona)
        self._runner.run_sample(session_id, None, family)
        record = self._sessions.get(session_id)
        target = self._target(session_id, family)
        if target is None:
            raise FlowError(409, "diagnosis_unavailable", "The demo material has no diagnosable concept.")
        self._flow.save_baseline(record, [(target, BASELINE_RATING)], target)
        out = self._flow.advance(record, "start_assessing")
        return {"session_id": session_id, "token": token, "persona": persona, "state": out["state"]}

    def _target(self, session_id: str, family: str) -> Optional[str]:
        """The sample's own target concept when it is diagnosable, else the first diagnosable concept."""
        if self._mapper is None:
            return None
        wanted = (self._catalogs.samples.get(family) or {}).get("target_concept_id")
        if wanted and self._mapper.catalog_for(session_id, wanted) == family:
            return wanted
        return self._mapper.first_supported(session_id)
    # ---- one scripted step ------------------------------------------------

    def script_step(self, record, submit: bool, make_request: RequestFactory) -> dict[str, Any]:
        persona = self._sessions.get_persona(record.id)
        if persona is None:
            raise FlowError(409, "invalid_state", "This is not a demo session.")
        state = self._sessions.get(record.id).state
        if state in SOLVING_STATES:
            if state == State.PRACTICING.value and self._practice_finished(record):
                return self._advance(record, "practice_done")
            return self._answer(record, persona, state, submit, make_request)
        if state in (State.CONCLUDED.value, State.INCONCLUSIVE.value):
            return self._advance(record, "to_remediation")
        if state == State.REMEDIATING.value:
            self._remediation.get(record)
            return self._advance(record, "remediation_viewed")
        if state == State.PROFILE_UPDATED.value:
            return self._advance(record, "finish")
        raise FlowError(409, "invalid_state", f"No scripted step is available in state {state}.")

    def _advance(self, record, event: str) -> dict[str, Any]:
        out = self._flow.advance(record, event)
        return {"action_taken": event, "state": out["state"]}

    def _practice_finished(self, record) -> bool:
        try:
            self._remediation.next_practice(record)
        except FlowError:
            return True
        return False

    def _phase(self, record, state: str) -> str:
        if state in (State.PRACTICING.value, State.TRANSFER.value):
            return "after"  # the lesson was viewed before practice starts
        target = self._sessions.get(record.id).target_concept_id or ""
        return "after" if self._events.exists(record.id, target, REMEDIATION_DONE,
                                              self._events.current_loop(record.id)) else "before"

    def _answer(self, record, persona: str, state: str, submit: bool, make_request: RequestFactory) -> dict[str, Any]:
        if persona in TRANSFER_ONLY and state != State.TRANSFER.value:
            persona = "A"
        public = self._flow.next_item(record)
        stored = self._items.get(record.id, public["id"])
        family = families.find_family(families.catalog_id_of(self._sessions.get(record.id)))
        proposed = family.persona_response(
            persona, self._phase(record, state), {"kind": stored["template_id"], "params": stored["params"]})
        out: dict[str, Any] = {"item_id": stored["id"], "proposed_response": proposed}
        if not submit:
            return out
        reasoning = proposed["reasoning"]
        if len(reasoning.strip()) < MIN_REASONING and not proposed["dont_know"]:
            reasoning = PAD_REASONING
        req = make_request({
            "item_id": stored["id"], "answer": proposed["answer"], "dont_know": proposed["dont_know"],
            "reasoning": reasoning, "confidence": proposed["confidence"],
            "step_fields": proposed["step_fields"] or None, "hints_used": 0})
        out["result"] = self._responses.submit(record, req)
        return out

    # ---- compare ----------------------------------------------------------

    def summary(self, session_id: str) -> dict[str, Any]:
        items = self._items.list_for_session(session_id)
        first = next((i for i in items if i["kind"] == "diagnostic"), None)
        answer, first_answer, reasoning, claims = None, None, "", []
        if first is not None:
            answer, dont_know = self._responses_repo.get_answer(session_id, first["id"])
            first_answer = None if dont_know else answer
            reasoning = self._responses_repo.get_text(session_id, first["id"]) or ""
            claims = (self._responses_repo.get_body(session_id, first["id"]) or {}).get("claims", [])
        profile = self._mastery.profile(session_id)
        target = self._sessions.get(session_id).target_concept_id
        concept = next((c for c in profile["concepts"] if c["concept_id"] == target), None)
        baseline = next((s for s in profile["snapshots"] if s["kind"] == "baseline" and s["concept_id"] == target),
                        None)
        return {
            "persona": self._sessions.get_persona(session_id),
            "first_answer": first_answer, "first_reasoning": reasoning, "claims": claims,
            "probes": self._probes(session_id, items),
            "posterior_history": self._history_and_conclusion(session_id)[0],
            "conclusion": self._history_and_conclusion(session_id)[1],
            "remediation": self._remediation_summary(session_id),
            "transfer": profile["transfer"],
            "mastery_before": baseline["mastery"] if baseline else None,
            "mastery_after": concept["mastery"] if concept else None,
            "observations": concept["observations"] if concept else 0,
            "state": self._sessions.get(session_id).state,
        }

    def _probes(self, session_id: str, items) -> list[dict[str, Any]]:
        family = families.find_family(families.catalog_id_of(self._sessions.get(session_id)))
        out = []
        for item in items:
            if item["kind"] != "probe" or not self._responses_repo.exists(session_id, item["id"]):
                continue
            answer, dont_know = self._responses_repo.get_answer(session_id, item["id"])
            out.append({"prompt": item["prompt"], "answer": None if dont_know else answer,
                        "outcome_class": family.classify_outcome(item["template_id"], item["params"], answer,
                                                                 dont_know)})
        return out

    def _history_and_conclusion(self, session_id: str) -> tuple[list, Optional[dict[str, Any]]]:
        try:
            view = self._diagnosis.view(session_id)
        except FlowError:
            return [], None
        top = view["hypotheses"][0]
        return view["posterior_history"], {
            "status": view["status"], "top_code": view["top_code"], "top_label": top["label"],
            "posterior": view["top_posterior"], "margin": view["margin"]}

    def _remediation_summary(self, session_id: str) -> Optional[dict[str, Any]]:
        stored = self._remediations.get(session_id, 0)
        if stored is None:
            return None
        title = next((ln.lstrip("# ").strip() for ln in stored["lesson_md"].splitlines() if ln.strip()), "")
        return {"id": stored["id"], "hypothesis_codes": stored["hypothesis_codes"], "lesson_title": title}
