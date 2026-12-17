"""POST /sessions/{id}/teachback: rules feedback, optional advisory model merge, storage, limits, no side effects."""
import json
import logging
import socket
import sqlite3

import pytest

from app.ai.fake import FakeProvider
from app.ai.provider import ModelUnavailable
from app.main import create_app
from tests.conftest import make_settings
from tests.loop_run import BASE, Loop
from tests.prob_run import ProbLoop

KEYS = {"correct_claims", "missing_ideas", "remaining_misconceptions", "contradictions", "suggested_next_action",
        "coverage", "confidence", "uncertain", "counts_as_mastery", "notes", "method"}
GD_GOOD = ("Gradient descent finds a minimum by repeating an update. The gradient is the slope and it points uphill, "
           "so we subtract the gradient scaled by the learning rate: the learning rate controls the size of each "
           "step. We keep repeating the update until it converges near the minimum.")
GD_ADD = ("To take a step I add the gradient to x, multiplied by the learning rate, and I repeat that. "
          "The gradient is the slope of the function.")
GD_NEGATED = ("We do not add the gradient to x. Instead we subtract the gradient scaled by the learning rate, "
              "and repeat until it converges.")
GD_CONTRADICTION = ("We subtract the gradient from x at each step. Then I add the gradient when the slope is "
                    "negative, and repeat until it converges.")
VAGUE = "I think it is about moving somewhere downhill maybe."
P_GOOD = ("Knowing B shrinks the sample space to the outcomes in B, so we divide the count of A and B by the count "
          "of B. The order matters: P(A | B) is usually different from P(B | A). Independent events are not the "
          "same as mutually exclusive events.")
P_REVERSED = ("I think P(A | B) is the same as P(B | A), so the order does not matter. "
              "The sample space shrinks to B.")
P_PARTIAL = ("Knowing B shrinks the sample space to the outcomes in B. "
             "The order matters: P(A | B) is usually different from P(B | A).")


@pytest.fixture(autouse=True)
def _no_network(monkeypatch):
    real = socket.socket.connect

    def refuse(self, address, *a, **k):
        host = address[0] if isinstance(address, tuple) else address
        if host not in ("127.0.0.1", "::1", "localhost"):
            raise OSError("network disabled in tests")
        return real(self, address, *a, **k)
    monkeypatch.setattr(socket.socket, "connect", refuse)


def tb(loop, text, headers=None):
    return loop.client.post(f"{BASE}/{loop.sid}/teachback", json={"text": text}, headers=headers or loop.h)


def practicing(loop=None):
    loop = loop or Loop()
    loop.diagnose("A")
    loop.to_practice()
    assert loop.state == "PRACTICING"
    return loop


def prob_practicing():
    loop = ProbLoop()
    loop.diagnose("P_REVERSED")
    loop.to_practice()
    return loop


def rows(loop, sql="SELECT text, feedback FROM teachbacks WHERE session_id = ?"):
    conn = sqlite3.connect(loop.app.state.settings.database_path)
    try:
        return conn.execute(sql, (loop.sid,)).fetchall()
    finally:
        conn.close()


# ---- rules mode -------------------------------------------------------------------------------
def test_good_explanation_has_the_exact_shape_and_high_confidence():
    loop = practicing()
    r = tb(loop, GD_GOOD)
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == KEYS
    assert body["method"] == "rules" and body["counts_as_mastery"] is False
    assert body["confidence"] == "high" and body["uncertain"] is False and body["coverage"] == 1.0
    assert {c["id"] for c in body["correct_claims"]} == {
        "gradient_meaning", "move_against_gradient", "learning_rate_scales_step", "repeat_until_minimum"}
    assert all(c["evidence_excerpt"] in GD_GOOD for c in body["correct_claims"])
    assert body["missing_ideas"] == [] and body["remaining_misconceptions"] == [] and body["contradictions"] == []
    assert body["suggested_next_action"]


def test_adding_the_gradient_is_a_remaining_misconception():
    body = tb(practicing(), GD_ADD).json()
    assert [m["code"] for m in body["remaining_misconceptions"]] == ["UPDATE_DIRECTION"]
    assert "add the gradient" in body["remaining_misconceptions"][0]["evidence_excerpt"]
    assert body["suggested_next_action"].startswith("Re-read the lesson on moving against the gradient")
    assert body["confidence"] != "high"


def test_negated_misconception_wording_is_not_flagged():
    body = tb(practicing(), GD_NEGATED).json()
    assert body["remaining_misconceptions"] == [] and body["contradictions"] == []


def test_contradicting_statements_are_reported_and_lower_confidence():
    body = tb(practicing(), GD_CONTRADICTION).json()
    assert [c["id"] for c in body["contradictions"]] == ["update_direction"]
    assert body["confidence"] == "low" and body["uncertain"] is True
    assert body["suggested_next_action"].startswith("Two of your statements disagree")


def test_unclear_text_stays_uncertain():
    body = tb(practicing(), VAGUE).json()
    assert body["uncertain"] is True and body["confidence"] == "low" and body["correct_claims"] == []
    assert body["suggested_next_action"].startswith("Try again")


def test_copying_the_lesson_gives_low_confidence():
    loop = practicing()
    lesson = loop.remediation().json()["lesson_md"][:1900]
    body = tb(loop, lesson).json()
    assert body["confidence"] == "low" and "copied from the lesson" in body["notes"]


def test_probability_family_uses_its_own_rubric():
    good = tb(prob_practicing(), P_GOOD).json()
    assert good["confidence"] == "high" and good["coverage"] == 1.0 and good["remaining_misconceptions"] == []
    bad = tb(prob_practicing(), P_REVERSED).json()
    assert [m["code"] for m in bad["remaining_misconceptions"]] == ["CONDITIONAL_REVERSED"]
    assert bad["counts_as_mastery"] is False


def test_next_action_follows_the_diagnosis_top_hypothesis():
    body = tb(prob_practicing(), P_PARTIAL).json()
    assert body["missing_ideas"] and body["remaining_misconceptions"] == [] and body["uncertain"] is False
    assert body["suggested_next_action"].startswith("Re-read which event is the condition")


def test_inconclusive_diagnosis_gives_the_generic_missing_ideas_action():
    loop = ProbLoop()
    loop._last_next = loop.respond("P_REVERSED", "before")["next"]
    loop.probe_all("P_DONT_KNOW")
    loop.to_practice()
    body = tb(loop, P_PARTIAL).json()
    assert body["suggested_next_action"].startswith("Add the missing ideas")


# ---- request validation -----------------------------------------------------------------------
@pytest.mark.parametrize("text", ["", "too short", "x" * 19, "   " + "y" * 10 + "   ", None, 12345])
def test_text_must_be_20_to_2000_characters_after_trim(text):
    loop = practicing()
    r = loop.client.post(f"{BASE}/{loop.sid}/teachback", json={"text": text}, headers=loop.h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"
    assert rows(loop) == []


def test_boundary_lengths_are_accepted_and_the_too_long_text_is_not():
    loop = practicing()
    assert tb(loop, "a" * 20).status_code == 200
    assert tb(loop, "  " + "b" * 2000 + "  ").status_code == 200
    r = tb(loop, "c" * 2001)
    assert r.status_code == 422 and "c" * 50 not in r.text


def test_extra_fields_and_missing_text_are_rejected():
    loop = practicing()
    assert loop.client.post(f"{BASE}/{loop.sid}/teachback", json={"text": GD_GOOD, "counts_as_mastery": True},
                            headers=loop.h).status_code == 422
    assert loop.client.post(f"{BASE}/{loop.sid}/teachback", json={}, headers=loop.h).status_code == 422


def test_requires_the_session_token_and_matching_session():
    loop = practicing()
    other = Loop(loop.app)
    assert loop.client.post(f"{BASE}/{loop.sid}/teachback", json={"text": GD_GOOD}).status_code == 401
    assert tb(loop, GD_GOOD, headers=other.h).status_code == 404


# ---- states -----------------------------------------------------------------------------------
def test_not_allowed_before_remediation():
    loop = Loop()
    for _ in range(1):
        r = tb(loop, GD_GOOD)
        assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"  # ASSESSING
    loop._last_next = loop.respond("A", "before")["next"]
    assert loop.state == "PROBING" and tb(loop, GD_GOOD).status_code == 409
    loop.probe_all("A")
    assert loop.state == "CONCLUDED" and tb(loop, GD_GOOD).status_code == 409
    loop.advance("to_remediation")
    assert loop.state == "REMEDIATING" and tb(loop, GD_GOOD).status_code == 409
    assert rows(loop) == []


def test_allowed_in_practicing_transfer_profile_updated_and_complete():
    loop = practicing()
    assert tb(loop, GD_GOOD).status_code == 200
    loop.practice_all("A")
    loop.advance("practice_done")
    assert loop.state == "TRANSFER" and tb(loop, GD_GOOD).status_code == 200
    loop.transfer("A", "after")
    assert loop.state == "PROFILE_UPDATED" and tb(loop, GD_GOOD).status_code == 200
    loop.advance("finish")
    assert loop.state == "COMPLETE" and tb(loop, GD_GOOD).status_code == 200
    assert len(rows(loop)) == 4


# ---- no side effects --------------------------------------------------------------------------
def test_mastery_snapshots_diagnosis_and_state_are_unchanged():
    loop = practicing()
    loop.practice_all("A")
    loop.advance("practice_done")
    loop.transfer("A", "after")
    before = (loop.profile(), loop.get("/diagnosis").json(), loop.get().json(), loop.remediation().status_code)
    state_before = loop.state
    for text in (GD_GOOD, GD_ADD, GD_CONTRADICTION):
        assert tb(loop, text).status_code == 200
    after = (loop.profile(), loop.get("/diagnosis").json(), loop.get().json(), loop.remediation().status_code)
    assert before == after and loop.state == state_before


def test_feedback_never_counts_as_mastery_even_for_a_perfect_text():
    loop = practicing()
    assert tb(loop, GD_GOOD).json()["counts_as_mastery"] is False
    assert loop.concept()["observations"] == 1  # only the diagnostic answer


# ---- storage, privacy, limit ------------------------------------------------------------------
def test_text_and_feedback_are_stored_and_deleted_with_the_session():
    loop = practicing()
    body = tb(loop, "  " + GD_GOOD + "  ").json()
    stored = rows(loop)
    assert len(stored) == 1 and stored[0][0] == GD_GOOD and json.loads(stored[0][1]) == body
    assert loop.client.delete(f"{BASE}/{loop.sid}", headers=loop.h).status_code == 204
    assert rows(loop) == []


def test_text_is_not_logged(caplog):
    marker = "zebra-marker-77 " + GD_GOOD
    loop = practicing()
    with caplog.at_level(logging.DEBUG):
        assert tb(loop, marker).status_code == 200
        assert tb(loop, "zebra-marker-77").status_code == 422
    assert "zebra-marker" not in caplog.text


def test_at_most_five_teachbacks_per_session():
    loop, other = practicing(), practicing()
    for _ in range(5):
        assert tb(loop, GD_GOOD).status_code == 200
    r = tb(loop, GD_GOOD)
    assert r.status_code == 429
    assert r.json() == {"error": {"code": "rate_limited", "message": r.json()["error"]["message"],
                                  "retryable": False, "fallback": None}}
    assert len(rows(loop)) == 5
    assert tb(other, GD_GOOD).status_code == 200  # the limit is per session


# ---- model mode (advisory) --------------------------------------------------------------------
def model_loop(provider, reserver=None):
    app = create_app(make_settings(), session_limit=1000)
    app.state.teachback._provider = provider
    if reserver is not None:
        app.state.teachback._reserver = reserver
    return practicing(Loop(app, llm_mode="model"))


def advice(**over):
    body = {"correct_claims": [], "missing_ideas": [], "remaining_misconceptions": [], "contradictions": [],
            "suggested_next_action": "", "notes": []}
    body.update(over)
    return json.dumps(body)


def rules_view(text):
    return tb(practicing(), text).json()


def test_model_advice_adds_a_verified_claim_but_cannot_override_the_rules():
    reply = advice(
        correct_claims=[
            {"id": "clear_wording", "label": "Describes the gradient as a slope",
             "evidence_excerpt": "The gradient is the slope of the function"},
            {"id": "invented", "label": "Invented praise", "evidence_excerpt": "I always subtract the gradient"},
            {"id": "move_against_gradient", "label": "Moves against the gradient",
             "evidence_excerpt": "add the gradient"}],
        remaining_misconceptions=[],  # tries to clear the rule finding
        suggested_next_action="Great job, no more work needed.",
        notes=["Clear wording."])
    provider = FakeProvider({"teachback": [reply]})
    loop = model_loop(provider)
    used_before = loop.get().json()["model_calls_used"]
    body = tb(loop, GD_ADD).json()
    rules = rules_view(GD_ADD)
    assert body["method"] == "rules+model" and body["counts_as_mastery"] is False
    ids = [c["id"] for c in body["correct_claims"]]
    assert "clear_wording" in ids and "invented" not in ids and "move_against_gradient" not in ids
    for key in ("remaining_misconceptions", "contradictions", "missing_ideas", "coverage", "confidence", "uncertain",
                "suggested_next_action"):
        assert body[key] == rules[key], key
    assert [m["code"] for m in body["remaining_misconceptions"]] == ["UPDATE_DIRECTION"]
    assert "Clear wording." in body["notes"] and "Great job" not in json.dumps(body)
    assert len(provider.calls) == 1
    assert loop.get().json()["model_calls_used"] == used_before + 1


def test_student_text_goes_to_the_model_inside_a_delimiter():
    provider = FakeProvider({"teachback": [advice()]})
    loop = model_loop(provider)
    tb(loop, GD_ADD)
    request = provider.calls[0]
    assert GD_ADD in request.messages[1].content and GD_ADD not in request.messages[0].content


def test_advice_with_nothing_usable_keeps_method_rules():
    reply = advice(correct_claims=[{"id": "x", "label": "Made up", "evidence_excerpt": "not in the text at all"}])
    loop = model_loop(FakeProvider({"teachback": [reply]}))
    assert tb(loop, GD_GOOD).json()["method"] == "rules"


def test_provider_failure_falls_back_to_rules():
    loop = model_loop(FakeProvider({"teachback": [ModelUnavailable("down")]}))
    r = tb(loop, GD_GOOD)
    assert r.status_code == 200 and r.json()["method"] == "rules"
    assert r.json() == rules_view(GD_GOOD)


def test_unexpected_provider_error_and_garbage_output_fall_back_to_rules():
    assert tb(model_loop(FakeProvider({})), GD_GOOD).json()["method"] == "rules"
    junk = model_loop(FakeProvider({"teachback": ["not json", "still not json"]}))
    assert tb(junk, GD_GOOD).json()["method"] == "rules"


def test_usage_cap_falls_back_to_rules_without_a_model_call():
    class Capped:
        def reserve(self, session_id):
            return False
    provider = FakeProvider({"teachback": [advice()]})
    loop = model_loop(provider, Capped())
    assert tb(loop, GD_GOOD).json()["method"] == "rules"
    assert provider.calls == []


def test_rules_only_session_never_calls_the_provider():
    app = create_app(make_settings(), session_limit=1000)
    provider = FakeProvider({"teachback": [advice()]})
    app.state.teachback._provider = provider
    loop = practicing(Loop(app, llm_mode="rules_only"))
    assert tb(loop, GD_GOOD).json()["method"] == "rules" and provider.calls == []
