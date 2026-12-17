"""Diagnosis over HTTP. Probe parameters are read from the items repository, never from an API body."""
import json

import pytest
from fastapi.testclient import TestClient

from app.domain import demo
from app.domain.wording import find_banned
from app.main import create_app
from tests.conftest import make_settings

TARGET = "update_rule"
BASE = "/api/v1/sessions"
FIELDS = {
    "A": {"answer": 5.4, "reasoning": "The gradient is -4 so I subtract it.",
          "step_fields": {"derivative": -4, "operation": "subtract", "result": 5.4}},
    "B": {"answer": 5.4, "reasoning": "The gradient is 4 and I add it to x.",
          "step_fields": {"derivative": 4, "operation": "add", "result": 5.4}},
}


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


class Run:
    def __init__(self, app, client):
        self.app, self.client = app, client
        body = client.post(BASE, json={}).json()
        self.sid, self.h = body["session_id"], {"X-Session-Token": body["token"]}
        self.post("material", {"sample": "gradient_descent"})
        self.client.put(f"{BASE}/{self.sid}/baseline", headers=self.h, json={
            "ratings": [{"concept_id": TARGET, "rating": 3}], "target_concept_id": TARGET})
        self.post("advance", {"event": "start_assessing"})

    def post(self, path, body=None):
        return self.client.post(f"{BASE}/{self.sid}/{path}", json=body if body is not None else {}, headers=self.h)

    def get(self, path=""):
        return self.client.get(f"{BASE}/{self.sid}{path}", headers=self.h)

    def diagnostic(self, persona="A", **over):
        item = self.post("items/next").json()
        body = {"item_id": item["id"], "dont_know": False, "confidence": 3, "hints_used": 0, **FIELDS[persona]}
        body.update(over)
        return self.post("responses", body).json()

    def probe(self, persona="A", dont_know=False):
        item = self.post("items/next").json()
        stored = self.app.state.items.get(self.sid, item["id"])
        if dont_know:
            body = {"item_id": item["id"], "dont_know": True, "confidence": 1}
        else:
            r = demo.persona_response(persona, "before", {"kind": stored["template_id"], "params": stored["params"]})
            body = {"item_id": item["id"], "answer": r["answer"], "dont_know": False, "confidence": 3,
                    "reasoning": "Worked this out on paper."}
        return self.post("responses", body).json()

    def conclude(self, persona):
        nxt = self.diagnostic(persona)["next"]
        while nxt["state"] == "PROBING":
            nxt = self.probe(persona)["next"]
        return nxt

    def inconclusive(self):
        nxt = self.diagnostic("A")["next"]
        while nxt["state"] == "PROBING":
            nxt = self.probe(dont_know=True)["next"]
        return nxt


@pytest.fixture
def run(app, client):
    return Run(app, client)


@pytest.mark.parametrize("persona,top", [("A", "DERIV_ERROR"), ("B", "UPDATE_DIRECTION")])
def test_student_reaches_most_supported_cause_over_http(run, persona, top):
    assert run.conclude(persona) == {"state": "CONCLUDED", "action": "view_conclusion"}
    d = run.get("/diagnosis").json()
    assert d["status"] == "most_supported" and d["top_code"] == top
    assert 1 <= d["probes_asked"] <= 3 and d["probe_budget"] == 3
    assert run.get().json()["state"] == "CONCLUDED"


def test_diagnostic_response_next_names_the_probe_item(run):
    nxt = run.diagnostic("A")["next"]
    assert nxt["state"] == "PROBING" and nxt["action"] == "answer_probe"
    assert nxt["item_id"] == run.post("items/next").json()["id"]


def test_items_next_in_probing_returns_same_unanswered_probe_without_expected(run):
    run.diagnostic("A")
    a, b = run.post("items/next"), run.post("items/next")
    assert a.status_code == 200 and a.json() == b.json()
    item = a.json()
    assert item["kind"] == "probe" and item["label"] == "Probe" and item["independent"] is True
    assert item["input_spec"] == {"answer": "number", "step_fields": []}
    assert "expected" not in a.text


def test_probes_never_repeat_and_params_differ_from_earlier_items(run):
    run.inconclusive()
    items = run.app.state.items.list_for_session(run.sid)
    probes = [i for i in items if i["kind"] == "probe"]
    assert len({i["id"] for i in probes}) == len(probes) == 3
    for n, item in enumerate(items[1:], start=1):
        for earlier in items[:n]:
            for key in set(item["params"]) & set(earlier["params"]):
                assert item["params"][key] != earlier["params"][key]


def test_inconclusive_when_every_probe_is_dont_know(run):
    assert run.inconclusive() == {"state": "INCONCLUSIVE", "action": "view_conclusion"}
    d = run.get("/diagnosis").json()
    assert d["status"] == "inconclusive" and d["probes_asked"] == 3
    assert run.get().json()["state"] == "INCONCLUSIVE"


def test_diagnosis_before_any_wrong_answer_is_404(run):
    assert run.get("/diagnosis").status_code == 404


def test_diagnosis_body_has_ranked_hypotheses_note_and_no_banned_words_or_expected(run):
    run.conclude("A")
    r = run.get("/diagnosis")
    d = r.json()
    posts = [x["posterior"] for x in d["hypotheses"]]
    assert posts == sorted(posts, reverse=True) and d["hypotheses"][0]["code"] == d["top_code"]
    assert set(d["hypotheses"][0]) == {"code", "label", "description", "posterior", "evidence"}
    assert d["author_estimated_note"] == (
        "Percentages are computed from author-estimated priors and likelihoods, not measured from data.")
    assert d["disputed"] is False and d["disputes"] == [] and d["dispute_probes_granted"] == 0
    assert find_banned(json.dumps(d)) == []
    assert "expected" not in r.text
    assert len(d["posterior_history"]) >= 3


def test_dispute_over_http_keeps_posterior_and_grants_two_probes(run):
    run.conclude("A")
    before = run.get("/diagnosis").json()
    r = run.post("diagnosis/dispute", {"note": "I think I did it right"})
    d = r.json()
    assert r.status_code == 200 and d["disputed"] is True and d["dispute_probes_granted"] == 2
    assert [x["posterior"] for x in d["hypotheses"]] == [x["posterior"] for x in before["hypotheses"]]
    assert run.get().json()["state"] == "PROBING"
    run.probe("A")
    nxt = run.probe("A")["next"]
    assert nxt["state"] in ("CONCLUDED", "INCONCLUSIVE")
    final = run.get("/diagnosis").json()
    assert final["disputed"] is True and final["probes_asked"] <= 5


def test_second_dispute_over_http_grants_nothing(run):
    run.conclude("A")
    run.post("diagnosis/dispute", {})
    run.probe("A")
    run.probe("A")
    d = run.post("diagnosis/dispute", {"note": "still disagree"}).json()
    assert d["dispute_probes_granted"] == 2 and len(d["disputes"]) == 2
    assert run.get().json()["state"] in ("CONCLUDED", "INCONCLUSIVE")


def test_dispute_outside_concluded_or_inconclusive_is_409(run):
    assert run.post("diagnosis/dispute", {}).status_code == 409
    run.diagnostic("A")
    r = run.post("diagnosis/dispute", {})
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"


def test_total_probes_never_exceed_five_even_with_dispute(run):
    run.inconclusive()
    run.post("diagnosis/dispute", {})
    run.probe(dont_know=True)
    d = run.get("/diagnosis").json()
    assert d["probes_asked"] == 4 and d["probe_budget"] == 4 <= 5
    assert run.post("items/next").status_code == 409


def test_advance_to_remediation_from_concluded_and_inconclusive(app, client):
    for kind in ("conclude", "inconclusive"):
        r = Run(app, client)
        getattr(r, kind)(*(["A"] if kind == "conclude" else []))
        out = r.post("advance", {"event": "to_remediation"}).json()
        assert out["state"] == "REMEDIATING" and out["next_action"] == "view_remediation"
        assert r.post("advance", {"event": "to_remediation"}).json()["already_applied"] is True


def test_advance_to_remediation_while_probing_is_409(run):
    run.diagnostic("A")
    assert run.post("advance", {"event": "to_remediation"}).status_code == 409


def test_diagnosis_requires_the_session_token(run):
    assert run.client.get(f"{BASE}/{run.sid}/diagnosis").status_code == 401
