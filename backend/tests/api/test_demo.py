"""Demo backend over HTTP: persona runs through the real services, with the network disabled."""
import json
import socket
import statistics
import time

import pytest
from fastapi.testclient import TestClient

from app.domain import demo
from app.domain.wording import find_banned
from app.main import create_app
from tests.conftest import make_settings

DEMO = "/api/v1/demo"
SESSIONS = "/api/v1/sessions"


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    real = socket.socket.connect

    def refuse(self, address, *a, **k):  # loopback stays open: the event loop self-pipe uses it on Windows
        host = address[0] if isinstance(address, tuple) else address
        if host not in ("127.0.0.1", "::1", "localhost"):
            raise OSError("network disabled in tests")
        return real(self, address, *a, **k)

    monkeypatch.setattr(socket.socket, "connect", refuse)


@pytest.fixture
def app():
    return create_app(make_settings(), session_limit=1000)


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


class Persona:
    def __init__(self, client, student):
        self.client = client
        r = client.post(f"{DEMO}/sessions", json={"student": student})
        assert r.status_code == 201, r.text
        body = r.json()
        self.create_body = body
        self.sid, self.token = body["session_id"], body["token"]
        self.h = {"X-Session-Token": self.token}
        self.durations = []
        self.cpu = []
        self.steps = []

    def step(self, submit=True):
        t, c = time.perf_counter(), time.process_time()
        r = self.client.post(f"{DEMO}/sessions/{self.sid}/script-step", json={"submit": submit}, headers=self.h)
        self.durations.append(time.perf_counter() - t)
        self.cpu.append(time.process_time() - c)
        return r

    def run(self, limit=60):
        for _ in range(limit):
            r = self.step()
            if r.status_code == 409:
                return
            assert r.status_code == 200, r.text
            self.steps.append(r.json())
        raise AssertionError("did not reach COMPLETE")

    def profile(self):
        return self.client.get(f"{SESSIONS}/{self.sid}/profile", headers=self.h).json()

    def state(self):
        return self.client.get(f"{SESSIONS}/{self.sid}", headers=self.h).json()["state"]

    def compare_with(self, other):
        return self.client.get(f"{DEMO}/compare", params={"a": self.sid, "b": other.sid},
                               headers={"X-Session-Token-A": self.token, "X-Session-Token-B": other.token})


def full(client, student):
    p = Persona(client, student)
    p.run()
    return p


def test_create_returns_201_with_persona_and_assessing_state(client):
    p = Persona(client, "A")
    assert set(p.create_body) == {"session_id", "token", "persona", "state"}
    assert p.create_body["persona"] == "A" and p.create_body["state"] == "ASSESSING"
    assert p.state() == "ASSESSING"


def test_create_rejects_unknown_student_and_is_rate_limited(client):
    assert client.post(f"{DEMO}/sessions", json={"student": "Z"}).status_code == 422
    limited = TestClient(create_app(make_settings(), session_limit=1), raise_server_exceptions=False)
    assert limited.post(f"{DEMO}/sessions", json={"student": "A"}).status_code == 201
    assert limited.post(f"{DEMO}/sessions", json={"student": "A"}).status_code == 429


def test_script_step_requires_the_session_token(client):
    p = Persona(client, "A")
    r = client.post(f"{DEMO}/sessions/{p.sid}/script-step", json={"submit": True})
    assert r.status_code == 401


def test_submit_false_proposes_without_changing_state(client, app):
    p = Persona(client, "A")
    first = p.step(submit=False).json()
    again = p.step(submit=False).json()
    assert set(first) == {"item_id", "proposed_response"} and first == again
    assert p.state() == "ASSESSING"
    assert app.state.responses._responses.get_body(p.sid, first["item_id"]) is None
    assert len(app.state.items.list_for_session(p.sid)) == 1


def test_persona_simulator_receives_only_kind_and_params(client, monkeypatch):
    seen = []
    real = demo.persona_response

    def spy(persona, phase, item):
        seen.append(set(item))
        return real(persona, phase, item)

    monkeypatch.setattr(demo, "persona_response", spy)
    p = Persona(client, "A")
    p.step(submit=False)
    assert seen == [{"kind", "params"}]


def test_a_and_b_runs_complete_with_different_causes_and_same_first_answer(client):
    a, b = full(client, "A"), full(client, "B")
    assert a.state() == "COMPLETE" and b.state() == "COMPLETE"
    r = a.compare_with(b)
    assert r.status_code == 200, r.text
    sa, sb = r.json()["a"], r.json()["b"]
    assert sa["first_answer"] == pytest.approx(5.4) and sb["first_answer"] == pytest.approx(5.4)
    assert sa["first_reasoning"] != sb["first_reasoning"]
    assert sa["conclusion"]["top_code"] == "DERIV_ERROR"
    assert sb["conclusion"]["top_code"] == "UPDATE_DIRECTION"
    assert sa["remediation"]["hypothesis_codes"] != sb["remediation"]["hypothesis_codes"]
    assert sa["remediation"]["lesson_title"] != sb["remediation"]["lesson_title"]
    assert sa["remediation"]["id"] != sb["remediation"]["id"]
    for s, persona in ((sa, "A"), (sb, "B")):
        assert s["persona"] == persona and s["state"] == "COMPLETE"
        assert s["transfer"]["verdict"] == "shown"
        assert set(s["transfer"]["subskill_scores"].values()) == {"correct"}
        assert len(s["transfer"]["subskill_scores"]) == 3
        assert s["probes"] and all(set(x) == {"prompt", "answer", "outcome_class"} for x in s["probes"])
        assert s["posterior_history"] and s["claims"]
        assert s["mastery_after"] > s["mastery_before"] and s["observations"] >= 2


def test_compare_summary_shape_has_no_expected_values_or_banned_words(client):
    a, b = full(client, "A"), full(client, "B")
    body = a.compare_with(b).json()
    assert set(body["a"]) == {"persona", "first_answer", "first_reasoning", "claims", "probes", "posterior_history",
                              "conclusion", "remediation", "transfer", "mastery_before", "mastery_after",
                              "observations", "state"}
    assert set(body["a"]["conclusion"]) == {"status", "top_code", "top_label", "posterior", "margin"}
    assert set(body["a"]["remediation"]) == {"id", "hypothesis_codes", "lesson_title"}
    text = json.dumps(body)
    assert "expected" not in text and find_banned(text) == []


def test_each_script_step_answers_within_one_second(client):
    """The work of every step stays under one second. CPU time of the server process is measured per step because
    wall-clock time of a single step also counts the scheduler: on a loaded machine one step can wait for a
    core without the server doing more work. A warm-up run keeps import and cache costs out of the measure."""
    full(client, "B")
    a = full(client, "A")
    assert a.durations and a.cpu
    assert max(a.cpu) < 1.0
    assert statistics.median(a.durations) < 1.0
    assert max(a.durations) < 5.0  # a hang guard, not the requirement


def test_step_after_complete_is_409_invalid_state(client):
    a = full(client, "A")
    r = a.step()
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"


def test_transitional_steps_report_action_and_state(client):
    a = full(client, "A")
    actions = [s["action_taken"] for s in a.steps if "action_taken" in s]
    assert actions == ["to_remediation", "remediation_viewed", "practice_done", "finish"]
    submitted = [s for s in a.steps if "result" in s]
    assert all(set(s) == {"item_id", "proposed_response", "result"} for s in submitted)


def test_retained_misconception_ends_not_yet_shown_and_not_secure(client):
    p = full(client, "A_retains")
    profile = p.profile()
    assert profile["transfer"]["verdict"] == "not_yet_shown"
    concept = next(c for c in profile["concepts"] if c["concept_id"] == "update_rule")
    assert concept["mastery_state"] != "secure"


def test_dont_know_persona_is_handled_to_completion_without_a_success_claim(client):
    p = full(client, "DONT_KNOW")
    assert p.state() == "COMPLETE"
    verdict = p.profile()["transfer"]["verdict"]
    assert verdict == "incomplete"


def test_omitted_field_in_transfer_is_incomplete_never_shown(client):
    p = full(client, "OMIT_FIELD")
    assert p.profile()["transfer"]["verdict"] == "incomplete"


def test_conflicting_field_and_reasoning_leaves_subskill_not_scored(client):
    p = full(client, "CONFLICT")
    scores = p.profile()["transfer"]["subskill_scores"]
    assert "not_scored" in scores.values()


def test_compare_with_wrong_token_is_401_and_mismatched_ids_404(client):
    a, b = Persona(client, "A"), Persona(client, "B")
    r = client.get(f"{DEMO}/compare", params={"a": a.sid, "b": b.sid},
                   headers={"X-Session-Token-A": a.token, "X-Session-Token-B": "wrong"})
    assert r.status_code == 401
    r = client.get(f"{DEMO}/compare", params={"a": a.sid, "b": b.sid})
    assert r.status_code == 401
    r = client.get(f"{DEMO}/compare", params={"a": a.sid, "b": b.sid},
                   headers={"X-Session-Token-A": b.token, "X-Session-Token-B": a.token})
    assert r.status_code == 404


def test_script_step_on_a_non_demo_session_is_409(client):
    body = client.post(SESSIONS, json={}).json()
    r = client.post(f"{DEMO}/sessions/{body['session_id']}/script-step", json={"submit": True},
                    headers={"X-Session-Token": body["token"]})
    assert r.status_code == 409
