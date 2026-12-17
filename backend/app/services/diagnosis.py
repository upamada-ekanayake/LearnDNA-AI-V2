"""Diagnosis use cases (design 6, 7): hypotheses, evidence, probe selection, conclusion and dispute.

Learner answers are personal data and are never logged here.
"""
from __future__ import annotations

import zlib
from datetime import datetime, timezone
from typing import Any, Mapping, Optional

from app.domain import bayes
from app.domain.flow import Facts, INITIAL_BUDGET, State, dispute_grant, next_state
from app.services import families, items as item_factory
from app.services.flow import FlowError

NOTE = "Percentages are computed from author-estimated priors and likelihoods, not measured from data."
MODEL_CLAIM_EXPONENT = 0.5
ANSWER_TEXT = {
    "uphill": "Final answer moved up the slope instead of down",
    "no_lr": "Final answer left out the learning rate",
    "other_wrong": "Final answer did not match a common pattern",
}
CLAIM_TEXT = {
    "deriv_wrong": "The gradient entered did not match the true gradient",
    "deriv_right_add": "The gradient was right but the step added it",
    "deriv_right_subtract_result_wrong": "Gradient and direction were right but the final value was off",
}
STATUS = {State.CONCLUDED: "most_supported", State.INCONCLUSIVE: "inconclusive"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class DiagnosisService:
    """Implements the DiagnosisHook port."""

    def __init__(self, sessions, items, responses, diagnoses, catalogs) -> None:
        self._sessions, self._items, self._responses = sessions, items, responses
        self._diagnoses, self._catalogs = diagnoses, catalogs

    # ---- helpers ----------------------------------------------------------

    def _family(self, session_id: str):
        """(family, catalog) of the session, from the catalog its target concept is mapped to."""
        resolved = families.resolve(self._sessions, self._catalogs, session_id)
        if resolved is None:
            raise FlowError(409, "diagnosis_unavailable", "Diagnosis is not available for this concept yet.")
        return resolved

    def _state(self, session_id: str) -> State:
        return State(self._sessions.get(session_id).state)

    def _set_state(self, session_id: str, state: State) -> None:
        self._sessions.set_state(session_id, state.value)

    @staticmethod
    def _add_evidence(data: dict, description: str, row: Mapping[str, float], exponent: float = 1.0) -> None:
        if exponent != 1.0:
            row = {h: v ** exponent for h, v in row.items()}
        data["posterior"] = bayes.update(data["posterior"], row)
        step = len(data["history"]) + 1
        data["history"].append({"step": step, "evidence": description, "posterior": dict(data["posterior"])})
        data["evidence"].append({"description": description, "likelihood": dict(row)})

    # ---- hook -------------------------------------------------------------

    def after_response(self, session: Any, item: Mapping[str, Any], response: Mapping[str, Any]) -> dict[str, Any]:
        state = self._state(session.id)
        if item["kind"] == "diagnostic" and state is State.ASSESSING:
            return self._after_diagnostic(session, item, response)
        if item["kind"] == "probe" and state is State.PROBING:
            return self._after_probe(session, item)
        return {"state": state.value, "action": "none"}

    def _after_diagnostic(self, session, item, response) -> dict[str, Any]:
        correct = bool(response["graded"]["correct"])
        state = next_state(State.ASSESSING, "answer_submitted", Facts(answer_correct=correct))
        if correct:
            self._set_state(session.id, state)
            return {"state": state.value, "action": "view_progress"}
        family, cat = self._family(session.id)
        data: dict[str, Any] = {
            "posterior": {h["code"]: h["prior"] for h in cat["hypotheses"]},
            "history": [], "evidence": [], "answered": [], "probe_items": {}, "probe_budget": INITIAL_BUDGET,
            "dispute_probes_granted": 0, "dispute_remaining": 0, "disputed": False, "disputed_code": None,
            "disputes": [], "loop": item.get("loop", 0),
        }
        answer, dont_know = self._responses.get_answer(session.id, item["id"])
        if not dont_know and response["graded"].get("assistance") == "independent":
            cls = family.answer_class(item["params"], answer)
            answer_text = getattr(family, "answer_text", ANSWER_TEXT)  # a family may supply its own wording
            claim_text = getattr(family, "claim_text", CLAIM_TEXT)
            self._add_evidence(data, answer_text.get(cls, ANSWER_TEXT["other_wrong"]),
                               cat["answer_likelihoods"][cls])
            pattern = response.get("pattern")
            if pattern:
                tempered = any(c.get("source") == "model" for c in response.get("claims", []))
                self._add_evidence(data, claim_text.get(pattern, "Step fields pointed to a cause"),
                                   cat["claim_likelihoods"][pattern], MODEL_CLAIM_EXPONENT if tempered else 1.0)
        record = self._diagnoses.create(session.id, item["id"], "open", data)
        state = next_state(state, "begin_probing", Facts(plausible_causes=len(data["posterior"]), probes_answered=0))
        self._set_state(session.id, state)
        probe = self._ensure_probe(session, record["id"], data)
        return {"state": state.value, "action": "answer_probe", "item_id": probe["id"]}

    def _after_probe(self, session, item) -> dict[str, Any]:
        record = self._diagnoses.get(session.id)
        data = record["data"]
        family, cat = self._family(session.id)
        probe_id = data["probe_items"][item["id"]]
        probe = next(p for p in cat["probes"] if p["id"] == probe_id)
        answer, dont_know = self._responses.get_answer(session.id, item["id"])
        outcome = family.classify_outcome(probe["template"], item["params"], answer, dont_know)
        if outcome not in probe["outcomes"]:
            outcome = "other_wrong"
        self._add_evidence(data, f"Probe answer: {outcome.replace('_', ' ')}", probe["outcomes"][outcome])
        data["answered"].append(probe_id)
        if data["dispute_remaining"] > 0:
            data["dispute_remaining"] -= 1
        asked = len(data["answered"])
        facts = Facts(
            probes_asked=asked, probes_answered=asked, probe_budget=data["probe_budget"],
            unasked_probes=len(cat["probes"]) - asked,
            threshold_met=bayes.should_conclude(data["posterior"], asked),
            dispute_remaining=data["dispute_remaining"],
        )
        return self._move(session, record["id"], data, next_state(State.PROBING, "probe_answered", facts))

    def _move(self, session, diagnosis_id: str, data: dict, state: State) -> dict[str, Any]:
        status = STATUS.get(state, "open")
        self._set_state(session.id, state)
        out: dict[str, Any] = {"state": state.value}
        if state is State.PROBING:
            probe = self._ensure_probe(session, diagnosis_id, data, save=False)
            out.update(action="answer_probe", item_id=probe["id"])
        else:
            out["action"] = "view_conclusion"
        self._diagnoses.save(diagnosis_id, status, data)
        return out

    # ---- probes -----------------------------------------------------------

    def _ensure_probe(self, session, diagnosis_id: str, data: dict, save: bool = True) -> dict[str, Any]:
        """The current unanswered probe item, created by EIG selection when missing."""
        loop = data.get("loop", 0)
        existing = self._items.find_unanswered(session.id, "probe", loop)
        if existing is not None:
            return existing
        family, cat = self._family(session.id)
        if data["dispute_remaining"] > 0:
            chosen = bayes.select_probe_restricted(data["posterior"], cat["probes"], data["answered"],
                                                   data["disputed_code"])
        else:
            chosen = bayes.select_probe(data["posterior"], cat["probes"], data["answered"])
        if chosen is None:
            raise FlowError(409, "invalid_state", "No unasked probe remains.")
        earlier = self._items.list_for_session(session.id)
        seed = zlib.crc32(session.id.encode()) % 100000 + len(earlier)
        made = item_factory.draw_fresh(lambda e: family.make_probe_item(chosen["template"], seed, e), earlier)
        item = self._items.create(
            session.id, self._sessions.get(session.id).target_concept_id or "", "probe", chosen["template"],
            family.render_prompt(chosen["prompt"], made["params"]), made["params"],
            {"answer": made["truth"]}, independent=True, loop=loop)
        data["probe_items"][item["id"]] = chosen["id"]
        if save:
            self._diagnoses.save(diagnosis_id, "open", data)
        return item

    def current_probe(self, record) -> dict[str, Any]:
        """Item for POST /items/next in PROBING."""
        diagnosis = self._diagnoses.get(record.id)
        if diagnosis is None:
            raise FlowError(409, "invalid_state", "No diagnosis is open.")
        return self._ensure_probe(record, diagnosis["id"], diagnosis["data"])

    # ---- queries ----------------------------------------------------------

    def view(self, session_id: str) -> dict[str, Any]:
        record = self._diagnoses.get(session_id)
        if record is None:
            raise FlowError(404, "not_found", "Resource not found")
        data, cat = record["data"], self._family(session_id)[1]
        post = data["posterior"]
        top, top_p, margin = bayes.top_and_margin(post)
        order = {h["code"]: i for i, h in enumerate(cat["hypotheses"])}
        hypotheses = []
        labels = cat.get("labels") or {}  # optional student-facing wording of the catalog
        for h in sorted(cat["hypotheses"], key=lambda h: (-post[h["code"]], order[h["code"]])):
            shown = labels.get(h["code"]) or {}
            hypotheses.append({"code": h["code"], "label": shown.get("cause", h["label"]),
                               "description": shown.get("description", h["description"]),
                               "posterior": post[h["code"]], "evidence": self._evidence_for(data, h["code"])})
        return {
            "id": record["id"], "status": record["status"], "hypotheses": hypotheses, "top_code": top,
            "top_posterior": top_p, "margin": margin, "probes_asked": len(data["answered"]),
            "probe_budget": data["probe_budget"], "dispute_probes_granted": data["dispute_probes_granted"],
            "disputed": data["disputed"], "disputes": list(data["disputes"]),
            "posterior_history": list(data["history"]), "author_estimated_note": NOTE,
        }

    @staticmethod
    def _evidence_for(data: Mapping[str, Any], code: str) -> list[str]:
        out = []
        for e in data["evidence"]:
            row = e["likelihood"]
            mean = sum(row.values()) / len(row)
            if row[code] > mean + 1e-9:
                out.append(f"{e['description']} (fits this cause)")
            elif row[code] < mean - 1e-9:
                out.append(f"{e['description']} (fits this cause less)")
        return out

    # ---- dispute ----------------------------------------------------------

    def dispute(self, session, note: Optional[str]) -> dict[str, Any]:
        state = self._state(session.id)
        record = self._diagnoses.get(session.id)
        if state not in (State.CONCLUDED, State.INCONCLUSIVE) or record is None:
            raise FlowError(409, "invalid_state", f"A dispute is not possible in state {state.value}.")
        data, cat = record["data"], self._family(session.id)[1]
        asked = len(data["answered"])
        unasked = len(cat["probes"]) - asked
        before = len(data["disputes"])
        new = next_state(state, "dispute", Facts(probes_asked=asked, unasked_probes=unasked, disputes_before=before))
        grant = dispute_grant(asked, unasked, before == 0)
        data["disputes"].append({"note": note, "at": _now()})
        data["disputed"] = True
        if grant > 0:
            data["dispute_probes_granted"] += grant
            data["probe_budget"] = asked + grant
            data["dispute_remaining"] = grant
            data["disputed_code"] = bayes.top_and_margin(data["posterior"])[0]
            self._set_state(session.id, new)
            self._ensure_probe(session, record["id"], data, save=False)
            self._diagnoses.save(record["id"], "open", data)
        else:  # re-run the rules on the unchanged posterior
            done = State.CONCLUDED if bayes.should_conclude(data["posterior"], asked) else State.INCONCLUSIVE
            self._set_state(session.id, done)
            self._diagnoses.save(record["id"], STATUS[done], data)
        return self.view(session.id)
