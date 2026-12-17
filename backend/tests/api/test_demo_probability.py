"""Demo sessions for both families: POST /demo/sessions {student, family}, scripted steps and the comparison."""
import json
import socket

import pytest
from fastapi.testclient import TestClient

from app.domain import probability as pr
from app.domain.wording import find_banned
from app.main import create_app
from tests.conftest import make_settings

DEMO = "/api/v1/demo"
SESSIONS = "/api/v1/sessions"


@pytest.fixture(autouse=True)
def _no_network(monkeypatch):
    real = socket.socket.connect

    def refuse(self, address, *a, **k):
        host = address[0] if isinstance(address, tuple) else address
        if host not in ("127.0.0.1", "::1", "localhost"):
            raise OSError("network disabled in tests")
        return real(self, address, *a, **k)
    monkeypatch.setattr(socket.socket, "connect", refuse)


@pytest.fixture
def client():
    return TestClient(create_app(make_settings(), session_limit=1000), raise_server_exceptions=False)


class Persona:
    def __init__(self, client, student, family="probability"):
        self.client = client
        body = {"student": student}
        if family is not None:
            body["family"] = family
        r = client.post(f"{DEMO}/sessions", json=body)
        assert r.status_code == 201, r.text
        self.create_body = r.json()
        self.sid, self.token = self.create_body["session_id"], self.create_body["token"]
        self.h = {"X-Session-Token": self.token}
        self.steps = []

    def step(self, submit=True):
        return self.client.post(f"{DEMO}/sessions/{self.sid}/script-step", json={"submit": submit}, headers=self.h)

    def run(self, limit=60):
        for _ in range(limit):
            r = self.step()
            if r.status_code == 409:
                return
            assert r.status_code == 200, r.text
            self.steps.append(r.json())
        raise AssertionError("did not reach COMPLETE")

    def get(self, path=""):
        return self.client.get(f"{SESSIONS}/{self.sid}{path}", headers=self.h).json()

    def compare_with(self, other):
        return self.client.get(f"{DEMO}/compare", params={"a": self.sid, "b": other.sid},
                               headers={"X-Session-Token-A": self.token, "X-Session-Token-B": other.token})


def full(client, student, family="probability"):
    p = Persona(client, student, family)
    p.run()
    return p


def test_family_defaults_to_gradient_descent_and_unknown_family_is_422(client):
    p = Persona(client, "A", family=None)
    assert p.get()["catalog_id"] == "gradient_descent"
    assert p.create_body["state"] == "ASSESSING"
    for bad in ("algebra", "", None, 3):
        assert client.post(f"{DEMO}/sessions", json={"student": "A", "family": bad}).status_code == 422
    assert client.post(f"{DEMO}/sessions", json={"student": "A", "family": "probability", "x": 1}).status_code == 422


def test_probability_demo_starts_assessing_on_the_conditional_probability_sample(client):
    p = Persona(client, "A")
    assert set(p.create_body) == {"session_id", "token", "persona", "state"}
    assert p.create_body["persona"] == "A" and p.create_body["state"] == "ASSESSING"
    session = p.get()
    assert session["catalog_id"] == "probability" and session["target_concept_id"] == "conditional_probability"
    assert session["llm_mode"] == "rules_only"
    step = p.step(submit=False).json()
    assert set(step) == {"item_id", "proposed_response"}
    assert step["proposed_response"]["answer"] == 0.75
    assert set(step["proposed_response"]["step_fields"]) == set(pr.STEP_FIELDS)


@pytest.mark.parametrize("student", ["A", "B", "A_retains", "B_retains", "DONT_KNOW", "OMIT_FIELD", "CONFLICT"])
def test_every_student_label_runs_to_complete(client, student):
    p = full(client, student)
    assert p.get()["state"] == "COMPLETE"


def test_a_and_b_give_the_same_first_answer_for_different_causes(client):
    a, b = full(client, "A"), full(client, "B")
    r = a.compare_with(b)
    assert r.status_code == 200, r.text
    sa, sb = r.json()["a"], r.json()["b"]
    assert sa["first_answer"] == sb["first_answer"] == 0.75
    assert sa["conclusion"]["top_code"] == "CONDITIONAL_REVERSED"
    assert sb["conclusion"]["top_code"] == "WRONG_SAMPLE_SPACE"
    assert sa["conclusion"]["top_label"] == "Swapping which event is given"
    assert sb["conclusion"]["top_label"] == "Dividing by the wrong group"
    assert sa["conclusion"]["status"] == sb["conclusion"]["status"] == "most_supported"
    assert sa["remediation"]["lesson_title"] == "Which event is the condition?"
    assert sb["remediation"]["lesson_title"] == "Shrink the sample space to the condition"
    for s, persona in ((sa, "A"), (sb, "B")):
        assert s["persona"] == persona and s["state"] == "COMPLETE"
        assert s["transfer"]["verdict"] == "shown"
        assert set(s["transfer"]["subskill_scores"]) == set(pr.SUBSKILLS)
        assert set(s["transfer"]["subskill_scores"].values()) == {"correct"}
        assert s["probes"] and all(set(x) == {"prompt", "answer", "outcome_class"} for x in s["probes"])
        assert s["posterior_history"] and s["claims"]
        assert s["mastery_after"] > s["mastery_before"] and s["observations"] >= 2
    body = json.dumps(r.json())
    assert "expected" not in body and find_banned(body) == []
    assert "gradient" not in body.lower() and "derivative" not in body.lower()


def test_compare_summary_keys_are_the_same_for_both_families(client):
    g, p = full(client, "A", "gradient_descent"), full(client, "A", "probability")
    body = g.compare_with(p).json()
    assert set(body["a"]) == set(body["b"])
    assert set(body["a"]["conclusion"]) == set(body["b"]["conclusion"]) == {
        "status", "top_code", "top_label", "posterior", "margin"}
    assert body["a"]["conclusion"]["top_code"] == "DERIV_ERROR" and body["b"]["conclusion"]["top_code"] == "CONDITIONAL_REVERSED"


def test_negative_controls_do_not_claim_success(client):
    for student in ("A_retains", "B_retains"):
        p = full(client, student)
        assert p.get("/profile")["transfer"]["verdict"] == "not_yet_shown"
        concept = next(c for c in p.get("/profile")["concepts"] if c["concept_id"] == "conditional_probability")
        assert concept["mastery_state"] != "secure"
    assert full(client, "DONT_KNOW").get("/profile")["transfer"]["verdict"] == "incomplete"
    assert full(client, "OMIT_FIELD").get("/profile")["transfer"]["verdict"] == "incomplete"
    scores = full(client, "CONFLICT").get("/profile")["transfer"]["subskill_scores"]
    assert "not_scored" in scores.values()


def test_dont_know_student_summary_has_an_inconclusive_conclusion(client):
    p = full(client, "DONT_KNOW")
    s = p.compare_with(full(client, "A")).json()["a"]
    assert s["conclusion"]["status"] == "inconclusive" and s["first_answer"] is None
    assert len(s["remediation"]["hypothesis_codes"]) == 2


def test_script_step_uses_the_session_family_persona(client):
    p = Persona(client, "B")
    proposed = p.step(submit=False).json()["proposed_response"]
    item = {"kind": "cond_prob_table", "params": client.app.state.items.list_for_session(p.sid)[0]["params"]}
    assert proposed == pr.persona_response("P_SAMPLE_SPACE", "before", item)


def test_demo_first_table_gives_the_shared_wrong_answer_and_transfer_uses_a_different_table(client):
    a, b = full(client, "A"), full(client, "B")
    for p in (a, b):
        items = client.app.state.items.list_for_session(p.sid)
        first = items[0]["params"]
        assert pr.shared_wrong_answer(first) == 0.75
        transfer = next(i for i in items if i["kind"] == "transfer")
        for earlier in items:
            if earlier is transfer or "n_ab" not in earlier["params"]:
                continue
            for k in (*pr.COUNT_KEYS, "N"):
                assert transfer["params"][k] != earlier["params"][k], (k, earlier["id"])
    first_a = client.app.state.items.list_for_session(a.sid)[0]["params"]
    first_b = client.app.state.items.list_for_session(b.sid)[0]["params"]
    assert first_a == first_b
