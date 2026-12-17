"""Transfer, BKT through the API, verdicts and the repeat loop (design 9.1, 9.3; R10 to R13.12)."""
import pytest

from app.domain import problems
from tests.loop_run import Loop

TOL = 5e-4


@pytest.fixture
def loop():
    return Loop(rating=3)


def run_to_transfer(loop, persona="A"):
    loop.diagnose(persona)
    loop.to_transfer(persona)
    assert loop.state == "TRANSFER"


def test_t1_full_path_mastery_values(loop):
    loop.diagnose("A")
    assert loop.mastery() == pytest.approx(0.0565, abs=TOL)
    loop.to_practice()
    assert loop.advance("practice_done").json()["state"] == "TRANSFER"
    assert loop.mastery() == pytest.approx(0.1980, abs=TOL)
    out = loop.transfer("A", "after")
    assert out["graded"]["verdict"] == "shown"
    assert loop.mastery() == pytest.approx(0.6896, abs=TOL)
    assert out["next"] == {"state": "PROFILE_UPDATED", "action": "view_progress"}
    assert loop.state == "PROFILE_UPDATED"


def test_t4_negative_control_retained_misconception_stays_struggling(loop):
    run_to_transfer(loop, "A_retains")
    out = loop.transfer("A_retains", "after")
    assert out["graded"]["verdict"] == "not_yet_shown"
    assert out["graded"]["subskills"] == {"derivative": "incorrect", "update_direction": "correct",
                                         "arithmetic": "correct"}
    c = loop.concept()
    assert c["mastery"] == pytest.approx(0.0267, abs=TOL)
    assert c["mastery_state"] == "struggling"
    assert c["mastery_state"] != "secure"


def test_negative_control_retained_direction_error_is_not_yet_shown(loop):
    run_to_transfer(loop, "B_retains")
    out = loop.transfer("B_retains", "after")
    assert out["graded"]["verdict"] == "not_yet_shown"
    assert out["graded"]["subskills"]["update_direction"] == "incorrect"
    assert out["graded"]["subskills"]["derivative"] == "correct"


def test_t5_assisted_practice_does_not_change_mastery(loop):
    loop.diagnose("A")
    loop.to_practice()
    before = loop.concept()
    results = loop.practice_all("A")
    assert all(r["graded"]["assistance"] == "assisted" for r in results)
    after = loop.concept()
    assert after["mastery"] == before["mastery"]
    assert after["observations"] == before["observations"] == 1


def test_t6_probe_answers_do_not_change_mastery(loop):
    nxt = loop.respond("A", "before")["next"]
    after_diag = loop.concept()
    loop._last_next = nxt
    assert nxt["state"] == "PROBING"
    loop.probe_all("A")
    after_probes = loop.concept()
    assert after_probes["mastery"] == after_diag["mastery"]
    assert after_probes["observations"] == after_diag["observations"] == 1


def test_t7_practice_done_twice_applies_one_transition(loop):
    loop.diagnose("A")
    loop.to_practice()
    first = loop.advance("practice_done").json()
    again = loop.advance("practice_done").json()
    skipped = loop.advance("practice_skipped").json()
    assert first["already_applied"] is False
    assert again["already_applied"] is True and skipped["already_applied"] is True
    assert loop.mastery() == pytest.approx(0.1980, abs=TOL)


def test_practice_done_before_viewing_the_lesson_is_rejected(loop):
    loop.diagnose("A")
    loop.advance("to_remediation")
    r = loop.advance("practice_done")
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"


def test_transfer_item_shape_and_params_differ_from_every_earlier_item(loop):
    run_to_transfer(loop, "A")
    item = loop.post("items/next").json()
    assert item["kind"] == "transfer" and item["label"] == "Independent check"
    assert item["independent"] is True and item["hints_available"] is False
    assert item["input_spec"]["step_fields"] == [
        {"key": "derivative", "label": "Gradient f'(x)", "required": True, "kind": "number"},
        {"key": "operation", "label": "Operation (subtract or add)", "required": True, "kind": "choice"},
        {"key": "result", "label": "New x", "required": True, "kind": "number"}]
    assert "expected" not in item
    items = loop.app.state.items.list_for_session(loop.sid)
    t = items[-1]
    assert t["id"] == item["id"] and t["params"]["x0"] < t["params"]["c"]
    for earlier in items[:-1]:
        for key in ("c", "x0"):
            if key in earlier["params"]:
                assert earlier["params"][key] != t["params"][key]
        if earlier["kind"] in ("diagnostic", "practice") and "lr" in earlier["params"]:
            assert earlier["params"]["lr"] != t["params"]["lr"]


def test_transfer_item_is_stable_until_answered(loop):
    run_to_transfer(loop, "A")
    assert loop.post("items/next").json()["id"] == loop.post("items/next").json()["id"]


def test_verdict_incomplete_when_result_is_missing_never_shown(loop):
    run_to_transfer(loop, "A")
    out = loop.transfer("OMIT_FIELD", "after")
    assert out["graded"]["subskills"]["arithmetic"] == "not_scored"
    assert out["graded"]["verdict"] == "incomplete"
    assert loop.concept()["mastery"] < 0.2  # an incorrect observation, not a success
    assert loop.state == "PROFILE_UPDATED"


def test_verdict_incomplete_when_result_is_dont_know(loop):
    run_to_transfer(loop, "A")
    item = loop.post("items/next").json()
    g = problems.gradient(loop.stored(item["id"])["params"])
    body = loop.item_body(item["id"], "A", "after", step_fields={"derivative": g, "operation": "subtract",
                                                                "result": "dont_know"})
    out = loop.post("responses", body).json()
    assert out["graded"]["verdict"] == "incomplete"
    assert out["graded"]["correct"] is False


def test_conflicting_claim_makes_the_subskill_not_scored(loop):
    run_to_transfer(loop, "A")
    out = loop.transfer("CONFLICT", "after")
    assert out["conflicts"] and out["graded"]["subskills"]["derivative"] == "not_scored"
    assert out["graded"]["verdict"] == "incomplete"


def test_all_dont_know_transfer_is_incomplete_and_counts_incorrect(loop):
    run_to_transfer(loop, "A")
    out = loop.transfer("DONT_KNOW", "after")
    assert out["graded"]["verdict"] == "incomplete"
    assert loop.mastery() == pytest.approx(0.1980 * 0.1 / (0.1980 * 0.1 + 0.8020 * 0.9), abs=TOL)


def test_dont_know_diagnostic_counts_as_one_incorrect_observation(loop):
    out = loop.respond("DONT_KNOW", "before")
    assert out["graded"]["correct"] is False
    c = loop.concept()
    assert c["observations"] == 1 and c["correct"] == 0
    assert c["mastery"] == pytest.approx(0.0565, abs=TOL)


def test_start_repeat_only_after_not_shown_and_only_once(loop):
    run_to_transfer(loop, "A_retains")
    loop.transfer("A_retains", "after")
    first = loop.advance("start_repeat")
    assert first.status_code == 200 and first.json()["state"] == "ASSESSING"
    assert first.json()["next_action"] == "solve"
    assert loop.advance("start_repeat").json()["already_applied"] is True

    fresh = loop.post("items/next").json()
    stored = loop.stored(fresh["id"])
    assert stored["kind"] == "diagnostic" and stored["loop"] == 1
    for earlier in loop.app.state.items.list_for_session(loop.sid)[:-1]:
        for key in ("c", "x0"):
            if key in earlier["params"]:
                assert earlier["params"][key] != stored["params"][key]


def test_second_loop_runs_to_a_second_profile_and_allows_no_third(loop):
    run_to_transfer(loop, "A_retains")
    loop.transfer("A_retains", "after")
    loop.advance("start_repeat")
    loop._last_next = loop.respond("A_retains", "before")["next"]
    assert loop._last_next["state"] == "PROBING"
    loop.probe_all("A_retains")
    loop.to_transfer("A_retains")
    loop.transfer("A_retains", "after")
    assert loop.state == "PROFILE_UPDATED"
    r = loop.advance("start_repeat")
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"
    assert loop.concept()["observations"] == 4
    assert loop.advance("finish").json()["state"] == "COMPLETE"


def test_start_repeat_is_rejected_after_a_shown_transfer(loop):
    run_to_transfer(loop, "A")
    assert loop.transfer("A", "after")["graded"]["verdict"] == "shown"
    r = loop.advance("start_repeat")
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"
    assert loop.state == "PROFILE_UPDATED"


def test_start_repeat_is_rejected_when_the_first_answer_was_correct(loop):
    loop.respond("A", "after")
    assert loop.state == "PROFILE_UPDATED"
    assert loop.advance("start_repeat").status_code == 409


def test_finish_completes_the_session(loop):
    run_to_transfer(loop, "A")
    loop.transfer("A", "after")
    assert loop.advance("finish").json()["state"] == "COMPLETE"


def test_one_correct_observation_is_not_secure_even_at_high_mastery():
    loop = Loop(rating=5)
    out = loop.respond("A", "after")
    assert out["graded"]["correct"] is True
    c = loop.concept()
    assert c["mastery"] == pytest.approx(0.9435, abs=TOL)
    assert c["observations"] == 1 and c["correct"] == 1
    assert c["mastery_state"] == "developing" and c["low_evidence"] is True


def test_transfer_item_cannot_be_requested_before_the_transfer_state(loop):
    loop.diagnose("A")
    loop.to_practice()
    item = loop.post("items/next").json()
    assert item["kind"] == "practice"
