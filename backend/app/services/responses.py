"""Responses use case: analyze reasoning, grade with code only, store, then call the diagnosis hook."""
from __future__ import annotations

from typing import Any, Mapping, Optional

from app.ai.provider import ModelUnavailable, StructuredOutputError, TransportError
from app.ai.structured import StructuredClient
from app.services import families
from app.services.flow import FlowError

ANSWERABLE_STATES = ("ASSESSING", "PROBING", "PRACTICING", "TRANSFER")
TOL = 1e-6  # numeric answers match when they differ by at most this; a family may set its own `tolerance`


def _number(value: Any) -> Optional[float]:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _claim_dict(c) -> dict[str, Any]:
    if isinstance(c, Mapping):
        return {k: c.get(k) for k in ("name", "value", "consistent", "source", "conflict")}
    return {"name": c.name, "value": c.value, "consistent": c.consistent, "source": c.source,
            "conflict": c.conflict}


def _conflicts(claims) -> list[dict[str, Any]]:
    out = []
    for name in dict.fromkeys(c.name for c in claims if c.conflict):
        group = [c for c in claims if c.name == name and c.conflict]
        field = next((c.value for c in group if c.source == "field"), None)
        other = next((c.value for c in group if c.source != "field"), None)
        if field is None:
            field, other = group[0].value, next((c.value for c in group[1:]), None)
        out.append({"name": name, "field_value": field, "reasoning_value": other})
    return out


class _FallbackRecorder:
    """Wraps the structured client and notes when a model call failed, so the response can say a fallback was used."""
    def __init__(self, client) -> None:
        self._client = client
        self.failed = False

    def call(self, *args, **kwargs):
        try:
            return self._client.call(*args, **kwargs)
        except (ModelUnavailable, StructuredOutputError, TransportError):
            self.failed = True
            raise


def _analysis(family, item: Mapping[str, Any], req, client=None) -> dict[str, Any]:
    if req.dont_know:
        return {"claims": [], "conflicts": [], "pattern": None}
    fields = req.step_fields.model_dump(exclude_none=True) if req.step_fields else {}
    # client is None in rules-only mode and for previews, so no model call is made there.
    return family.analyze(item["params"], req.reasoning, fields, client)


class ResponseService:
    def __init__(self, sessions, items, responses, hook, mastery=None,
                 provider=None, usage_reserver=None) -> None:
        self._sessions, self._items, self._responses, self._hook = sessions, items, responses, hook
        self._mastery = mastery
        self._provider, self._reserver = provider, usage_reserver

    def _client(self, record) -> Optional[StructuredClient]:
        """Model reasoning parser only in model mode; every call reserves a usage unit."""
        if record.llm_mode == "rules_only" or self._provider is None or self._reserver is None:
            return None
        return StructuredClient(self._provider, self._reserver, record.id)

    def _item(self, record, item_id: str) -> dict[str, Any]:
        item = self._items.get(record.id, item_id)
        if item is None:
            raise FlowError(404, "not_found", "Resource not found")
        return item

    def _family(self, session_id: str):
        family = families.find_family(families.catalog_id_of(self._sessions.get(session_id)))
        if family is None:
            raise FlowError(409, "diagnosis_unavailable", "Diagnosis is not available for this concept yet.")
        return family

    def preview(self, record, req) -> dict[str, Any]:
        result = _analysis(self._family(record.id), self._item(record, req.item_id), req)
        return {"claims": [_claim_dict(c) for c in result["claims"]], "conflicts": _conflicts(result["claims"])}

    def submit(self, record, req) -> dict[str, Any]:
        item = self._item(record, req.item_id)
        stored = self._responses.get_body(record.id, item["id"])
        if stored is not None:
            return stored
        state = self._sessions.get(record.id).state
        if state not in ANSWERABLE_STATES:
            raise FlowError(409, "invalid_state", f"No answer is expected in state {state}.")
        if item["kind"] == "practice":  # the three practice items are all open until answered
            current = state == "PRACTICING"
        else:
            current = self._items.list_for_session(record.id)[-1]["id"] == item["id"]
        if not current or self._responses.exists(record.id, item["id"]):
            raise FlowError(409, "invalid_state", "This is not the current item.")

        family = self._family(record.id)
        client = self._client(self._sessions.get(record.id))
        recorder = _FallbackRecorder(client) if client is not None else None
        result = _analysis(family, item, req, recorder)
        conflicts = _conflicts(result["claims"])
        graded: dict[str, Any] = {}
        correct = self._correct(family, item, req)
        if item["kind"] == "transfer":
            fields = req.step_fields.model_dump(exclude_none=True) if req.step_fields else {}
            scored = family.score_transfer(item["params"], fields, result["conflicts"])
            graded["subskills"], graded["verdict"] = scored["subskills"], scored["verdict"]
            correct = family.verdict_is_correct(scored["verdict"])
        independent = item["independent"] and req.hints_used == 0
        graded.update({
            "correct": correct,
            "expected_shown": False,
            "assistance": "independent" if independent else "assisted",
            "confident_error": req.confidence >= 4 and not correct and not req.dont_know,
        })
        if item["kind"] == "practice":  # assisted practice may show the worked answer once graded
            graded["expected_shown"] = True
            graded["expected"] = item["expected"]["answer"]
        claims = [_claim_dict(c) for c in result["claims"]]
        body: dict[str, Any] = {"graded": graded, "claims": claims, "conflicts": conflicts,
                                "fallback_used": bool(recorder and recorder.failed)}
        created = self._responses.create(
            record.id, item["id"], answer=req.answer, dont_know=req.dont_know, reasoning=req.reasoning,
            confidence=req.confidence, step_fields=req.step_fields.model_dump() if req.step_fields else None,
            hints_used=req.hints_used, assistance=graded["assistance"], claims=claims, conflicts=conflicts,
            pattern=result["pattern"], graded=graded, body=body)
        if not created:  # lost a race with an identical submission
            return self._responses.get_body(record.id, item["id"]) or body
        if self._mastery is not None:
            self._mastery.observe(record.id, item, graded, req.confidence)
        body["next"] = dict(self._hook.after_response(record, item, {"graded": graded, "claims": claims,
                                                                    "conflicts": conflicts,
                                                                    "pattern": result["pattern"]}))
        self._responses.set_body(record.id, item["id"], body)
        return body

    @staticmethod
    def _correct(family, item: Mapping[str, Any], req) -> bool:
        if req.dont_know or req.answer is None:
            return False
        if item["kind"] == "diagnostic" and item.get("template_id") == family.template_id:
            return family.answer_class(item["params"], req.answer) == "correct"
        expected = _number(item["expected"].get("answer"))
        return expected is not None and abs(req.answer - expected) <= getattr(family, "tolerance", TOL)
