"""DiagnosisService at service level: repositories are real, the HTTP layer is not involved."""
import pytest

from app.domain import demo, problems
from app.main import create_app
from app.repositories.responses import ResponseRepository
from app.services.flow import FlowError
from app.domain.families import get_family

diagnostic_expected = get_family("gradient_descent").diagnostic_expected
from tests.conftest import make_settings

DEMO = {"c": 3, "x0": 5, "lr": 0.1}
PATTERN = {"A": "deriv_wrong", "B": "deriv_right_add"}


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


class Harness:
    def __init__(self, app):
        self.app = app
        sid, _ = app.state.sessions.create("rules_only")
        self.sid = sid
        app.state.sessions.set_target(sid, "update_rule")
        app.state.sessions.set_state(sid, "ASSESSING")
        self.responses = ResponseRepository(app.state.settings.database_path)
        self.hook = app.state.diagnosis_hook
        self.items = app.state.items

    @property
    def record(self):
        return self.app.state.sessions.get(self.sid)

    @property
    def state(self):
        return self.record.state

    def _answer(self, item, answer, dont_know, pattern=None, claims=()):
        correct = not dont_know and answer is not None and (
            problems.answer_class(item["params"], answer) == "correct"
            if item["kind"] == "diagnostic" else abs(answer - item["expected"]["answer"]) < 1e-6)
        graded = {"correct": correct, "assistance": "independent"}
        self.responses.create(self.sid, item["id"], answer=answer, dont_know=dont_know, reasoning="",
                              confidence=3, step_fields=None, hints_used=0, assistance="independent",
                              claims=list(claims), conflicts=[], pattern=pattern, graded=graded, body={})
        return dict(self.hook.after_response(
            self.record, item, {"graded": graded, "claims": list(claims), "conflicts": [], "pattern": pattern}))

    def diagnostic(self, answer=5.4, pattern="deriv_wrong", dont_know=False, claims=()):
        item = self.items.create(self.sid, "update_rule", "diagnostic", "gd_quadratic", "p", DEMO,
                                 diagnostic_expected(DEMO), independent=True)
        return self._answer(item, None if dont_know else answer, dont_know, None if dont_know else pattern, claims)

    def probe(self, persona=None, dont_know=False):
        item = self.items.find_unanswered(self.sid, "probe", 0)
        if dont_know:
            return self._answer(item, None, True)
        resp = demo.persona_response(persona, "before", {"kind": item["template_id"], "params": item["params"]})
        return self._answer(item, resp["answer"], False)

    def current_probe(self):
        return self.items.find_unanswered(self.sid, "probe", 0)

    def diagnosis(self):
        return self.app.state.diagnosis.view(self.sid)

    def run(self, persona):
        out = self.diagnostic(pattern=PATTERN[persona])
        while out["state"] == "PROBING":
            out = self.probe(persona)
        return out


@pytest.fixture
def h(app):
    return Harness(app)


@pytest.mark.parametrize("persona,top", [("A", "DERIV_ERROR"), ("B", "UPDATE_DIRECTION")])
def test_two_students_same_answer_reach_different_most_supported_cause(h, persona, top):
    out = h.run(persona)
    d = h.diagnosis()
    assert out == {"state": "CONCLUDED", "action": "view_conclusion"}
    assert d["status"] == "most_supported" and d["top_code"] == top
    assert d["top_posterior"] >= 0.75 and d["margin"] >= 0.30


def test_wrong_diagnostic_enters_probing_with_one_probe_item(h):
    out = h.diagnostic()
    assert out["state"] == "PROBING" and out["action"] == "answer_probe"
    assert out["item_id"] == h.current_probe()["id"]
    assert h.state == "PROBING"


def test_one_to_three_probes_and_no_repeated_probe(h):
    h.run("A")
    d = h.diagnosis()
    assert 1 <= d["probes_asked"] <= 3
    data = h.app.state.diagnoses.get(h.sid)["data"]
    assert len(data["answered"]) == len(set(data["answered"]))


def test_probe_params_differ_from_all_earlier_items(h):
    h.diagnostic(pattern="deriv_right_add")
    h.probe("B")
    h.probe("B") if h.state == "PROBING" else None
    items = h.items.list_for_session(h.sid)
    for n, item in enumerate(items[1:], start=1):
        for earlier in items[:n]:
            for key in set(item["params"]) & set(earlier["params"]):
                assert item["params"][key] != earlier["params"][key]


def test_probe_item_is_stored_independent_with_expected_server_side(h):
    h.diagnostic()
    item = h.current_probe()
    assert item["kind"] == "probe" and item["independent"] is True and "answer" in item["expected"]


def test_dont_know_diagnostic_adds_no_evidence(h):
    out = h.diagnostic(dont_know=True)
    d = h.diagnosis()
    assert out["state"] == "PROBING"
    assert d["posterior_history"] == []
    assert {x["code"]: x["posterior"] for x in d["hypotheses"]}["DERIV_ERROR"] == pytest.approx(0.30)


def test_answer_and_claim_evidence_are_both_recorded_in_history(h):
    h.diagnostic()
    hist = h.diagnosis()["posterior_history"]
    assert [e["step"] for e in hist] == [1, 2]
    assert all({"step", "evidence", "posterior"} <= set(e) for e in hist)


def test_model_sourced_claim_is_tempered(app):
    plain, tempered = Harness(app), Harness(app)
    plain.diagnostic()
    tempered.diagnostic(claims=[{"name": "derivative", "value": -4, "consistent": False, "source": "model",
                                 "conflict": False}])
    a = {x["code"]: x["posterior"] for x in plain.diagnosis()["hypotheses"]}
    b = {x["code"]: x["posterior"] for x in tempered.diagnosis()["hypotheses"]}
    assert b["DERIV_ERROR"] < a["DERIV_ERROR"]


def test_dont_know_probes_leave_posterior_unchanged_use_budget_and_end_inconclusive(h):
    h.diagnostic()
    before = {x["code"]: x["posterior"] for x in h.diagnosis()["hypotheses"]}
    out = h.probe(dont_know=True)
    mid = {x["code"]: x["posterior"] for x in h.diagnosis()["hypotheses"]}
    assert mid == before and out["state"] == "PROBING"
    h.probe(dont_know=True)
    out = h.probe(dont_know=True)
    d = h.diagnosis()
    assert out == {"state": "INCONCLUSIVE", "action": "view_conclusion"}
    assert d["status"] == "inconclusive" and d["probes_asked"] == 3 and d["probe_budget"] == 3


def test_dispute_leaves_posterior_identical_and_grants_two(h):
    h.run("A")
    before = h.diagnosis()
    d = h.app.state.diagnosis.dispute(h.record, "I disagree")
    assert [x["posterior"] for x in d["hypotheses"]] == [x["posterior"] for x in before["hypotheses"]]
    assert d["dispute_probes_granted"] == 2 and d["disputed"] is True and d["status"] == "open"
    assert d["disputes"][0]["note"] == "I disagree"
    assert h.state == "PROBING"


def test_conclusion_not_reevaluated_until_granted_probes_answered(h):
    h.run("A")
    h.app.state.diagnosis.dispute(h.record, None)
    out = h.probe("A")
    assert out["state"] == "PROBING"  # threshold already met, but one granted probe remains
    out = h.probe("A")
    assert out["state"] in ("CONCLUDED", "INCONCLUSIVE")
    assert h.diagnosis()["disputed"] is True


def test_second_dispute_is_recorded_but_grants_nothing(h):
    h.run("A")
    h.app.state.diagnosis.dispute(h.record, "first")
    h.probe("A")
    h.probe("A")
    d = h.app.state.diagnosis.dispute(h.record, "second")
    assert d["dispute_probes_granted"] == 2 and len(d["disputes"]) == 2
    assert h.state in ("CONCLUDED", "INCONCLUSIVE")


def test_dispute_grant_shrinks_with_probes_asked_and_total_never_exceeds_five(h):
    h.diagnostic()
    for _ in range(3):
        h.probe(dont_know=True)
    d = h.app.state.diagnosis.dispute(h.record, None)
    assert d["dispute_probes_granted"] == 1
    out = h.probe(dont_know=True)
    assert out["state"] == "INCONCLUSIVE"
    assert h.diagnosis()["probes_asked"] == 4 <= 5


def test_dispute_with_zero_unasked_probes_marks_disputed_without_probing(h):
    h.diagnostic()
    for _ in range(3):
        h.probe(dont_know=True)
    h.app.state.diagnosis.dispute(h.record, None)
    h.probe(dont_know=True)
    d = h.app.state.diagnosis.dispute(h.record, "again")
    assert d["dispute_probes_granted"] == 1 and d["disputed"] is True
    assert h.state == "INCONCLUSIVE"


def test_dispute_outside_concluded_or_inconclusive_is_409(h):
    h.diagnostic()
    with pytest.raises(FlowError) as e:
        h.app.state.diagnosis.dispute(h.record, None)
    assert e.value.status == 409
