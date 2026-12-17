"""GET /remediation and GET /profile (design 10; R10 to R12)."""
import json

import pytest

from app.domain.wording import find_banned
from tests.loop_run import BASE, TARGET, Loop

NOTE = "Mastery values use illustrative default parameters, not fitted to data."


@pytest.fixture
def loop():
    return Loop(rating=3)


def test_remediation_shape_and_practice_items(loop):
    loop.diagnose("A")
    loop.advance("to_remediation")
    r = loop.remediation()
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"id", "hypothesis_codes", "lesson_md", "practice_items", "origin", "ai_generated",
                         "assisted_note"}
    assert body["hypothesis_codes"] == ["DERIV_ERROR"] and body["origin"] == "catalog"
    assert body["ai_generated"] is False
    assert body["assisted_note"] == "Assisted practice does not count toward mastery."
    assert find_banned(body["lesson_md"]) == []
    items = body["practice_items"]
    assert len(items) == 3
    for it in items:
        assert it["kind"] == "practice" and it["label"] == "Assisted practice"
        assert it["independent"] is False and it["hints_available"] is True and it["hint"]
        assert "expected" not in it and "expected" not in json.dumps(it)


def test_remediation_is_generated_once_per_loop(loop):
    loop.diagnose("A")
    loop.advance("to_remediation")
    a, b = loop.remediation().json(), loop.remediation().json()
    assert a["id"] == b["id"] and [i["id"] for i in a["practice_items"]] == [i["id"] for i in b["practice_items"]]
    practice = [i for i in loop.app.state.items.list_for_session(loop.sid) if i["kind"] == "practice"]
    assert len(practice) == 3


def test_remediation_also_readable_while_practicing_and_lessons_differ_by_cause():
    a, b = Loop(), Loop()
    a.diagnose("A")
    b.diagnose("B")
    for lp in (a, b):
        lp.advance("to_remediation")
    lesson_a, lesson_b = a.remediation().json(), b.remediation().json()
    assert lesson_a["lesson_md"] != lesson_b["lesson_md"]
    assert lesson_a["hypothesis_codes"] != lesson_b["hypothesis_codes"]
    a.advance("remediation_viewed")
    assert a.remediation().status_code == 200


def test_remediation_is_rejected_outside_remediating_or_practicing(loop):
    assert loop.remediation().status_code == 409
    loop.diagnose("A")
    r = loop.remediation()
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_state"


def test_remediation_viewed_is_idempotent(loop):
    loop.diagnose("A")
    loop.advance("to_remediation")
    loop.remediation()
    assert loop.advance("remediation_viewed").json() == {
        "state": "PRACTICING", "next_action": "practice", "already_applied": False}
    assert loop.advance("remediation_viewed").json()["already_applied"] is True


def test_practice_items_are_served_in_order_and_graded_with_the_expected_value_shown(loop):
    loop.diagnose("A")
    loop.to_practice()
    ids = [i["id"] for i in loop.remediation().json()["practice_items"]]
    served = []
    for _ in range(3):
        item = loop.post("items/next").json()
        served.append(item["id"])
        out = loop.post("responses", loop.item_body(item["id"], "A", "after")).json()
        assert out["graded"]["correct"] is True and out["graded"]["expected_shown"] is True
        assert out["graded"]["assistance"] == "assisted"
        assert out["next"]["state"] == "PRACTICING"
    assert served == ids
    assert loop.post("items/next").status_code == 409  # every practice item is answered
    assert loop.advance("practice_skipped").json()["state"] == "TRANSFER"


def test_practice_can_be_skipped_with_one_transition(loop):
    loop.diagnose("A")
    loop.to_practice()
    assert loop.advance("practice_skipped").json()["state"] == "TRANSFER"
    assert loop.mastery() == pytest.approx(0.1980, abs=5e-4)


def test_profile_shape_and_note(loop):
    p = loop.profile()
    assert set(p) == {"concepts", "snapshots", "transfer", "diagnosis", "note"}
    assert p["note"] == NOTE and p["transfer"] is None and p["diagnosis"] is None
    c = loop.concept()
    assert set(c) == {"concept_id", "name", "self_rating", "mastery", "mastery_state", "observations", "correct",
                      "low_evidence", "confidence_mean", "calibration"}
    assert c["self_rating"] == 3 and c["mastery"] == pytest.approx(0.35) and c["observations"] == 0
    assert c["mastery_state"] == "not_assessed" and c["calibration"] is None


def test_profile_after_the_loop_reports_transfer_diagnosis_and_snapshots(loop):
    loop.diagnose("A")
    loop.to_transfer("A")
    loop.transfer("A", "after")
    p = loop.profile()
    assert p["transfer"]["verdict"] == "shown"
    assert p["transfer"]["subskill_scores"] == {"derivative": "correct", "update_direction": "correct",
                                                "arithmetic": "correct"}
    assert p["diagnosis"] == {"status": "most_supported", "top_code": "DERIV_ERROR"}
    snaps = {s["kind"]: s for s in p["snapshots"] if s["concept_id"] == TARGET}
    assert set(snaps) == {"baseline", "after_diagnosis", "after_transfer"}
    assert snaps["baseline"]["mastery"] == pytest.approx(0.35) and snaps["baseline"]["observations"] == 0
    assert snaps["after_diagnosis"]["mastery"] == pytest.approx(0.0565, abs=5e-4)
    assert snaps["after_diagnosis"]["observations"] == 1
    assert snaps["after_transfer"]["mastery"] == pytest.approx(0.6896, abs=5e-4)
    assert snaps["after_transfer"]["observations"] == 2
    assert snaps["after_transfer"]["at"]
    c = loop.concept()
    assert c["observations"] == 2 and c["correct"] == 1 and c["mastery_state"] == "developing"


def test_calibration_flags_confident_error_and_underconfident():
    wrong = Loop()
    wrong.respond("A", "before", confidence=5)
    assert wrong.concept()["calibration"] == "confident_error"
    assert wrong.concept()["confidence_mean"] == 5
    right = Loop()
    right.respond("A", "after", confidence=1)
    assert right.concept()["calibration"] == "underconfident"


def test_graph_node_uses_the_stored_correct_count():
    loop = Loop(rating=5)
    loop.respond("A", "after")
    node = next(n for n in loop.get("/graph").json()["nodes"] if n["id"] == TARGET)
    assert node["observations"] == 1 and node["mastery_state"] == "developing"


def test_profile_requires_the_session_token(loop):
    r = loop.client.get(f"{BASE}/{loop.sid}/profile")
    assert r.status_code == 401
    other = Loop(app=loop.app)
    assert loop.client.get(f"{BASE}/{loop.sid}/profile", headers=other.h).status_code == 404


def test_model_mode_without_a_reachable_model_falls_back_to_the_catalog_lesson():
    loop = Loop(llm_mode="model")
    loop.diagnose("A")
    loop.advance("to_remediation")
    body = loop.remediation().json()
    assert body["origin"] == "catalog" and body["ai_generated"] is False and len(body["practice_items"]) == 3

