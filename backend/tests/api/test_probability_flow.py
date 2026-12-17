"""The probability family end to end over HTTP: two learners with the same wrong answer, negative controls,
uncertain diagnoses and uploaded text. Rules-only or FakeProvider; no network and no real model."""
import json
import socket

import pytest

from app.domain import probability as pr
from app.domain.wording import find_banned
from tests.mapping_support import MappedLoop, catalog_dir_with_rules, provider
from tests.prob_run import TARGET, ProbLoop


@pytest.fixture(autouse=True)
def _no_network(monkeypatch):
    real = socket.socket.connect

    def refuse(self, address, *a, **k):
        host = address[0] if isinstance(address, tuple) else address
        if host not in ("127.0.0.1", "::1", "localhost"):
            raise OSError("network disabled in tests")
        return real(self, address, *a, **k)
    monkeypatch.setattr(socket.socket, "connect", refuse)


# ---- the sample session -----------------------------------------------------------------------
def test_sample_session_graph_maps_only_conditional_probability():
    loop = ProbLoop(start=False)
    assert loop.state == "GRAPH_READY" or loop.state == "PROFILED"
    nodes = {n["id"]: n for n in loop.get("/graph").json()["nodes"]}
    assert nodes[TARGET]["supported"] is True and nodes[TARGET]["mapping"]["status"] == "supported"
    assert nodes[TARGET]["mapping"]["catalog_id"] == "probability"
    assert loop.get(f"/concepts/{TARGET}").json()["mapping"]["canonical_concept_id"] == "conditional_probability"
    # the shipped rules also recognise the two direct sub-ideas of conditional probability
    # Related prerequisites (joint probability, reduced sample space) stay source-based: the diagnosis\n    # validates conditional probability only, so it must not claim support for them.\n    assert {k for k, n in nodes.items() if n["supported"]} == {TARGET}
    assert all(n["mapping"]["status"] == "unsupported" for k, n in nodes.items() if not n["supported"])
    assert nodes[TARGET]["mapping"]["confidence"] == 1.0
    assert len(nodes) == 7
    for chunk in loop.app.state.material.list_chunks(loop.sid):
        assert chunk.text
    assert loop.baseline_response.json()["supported"] is True
    assert loop.get().json()["catalog_id"] == "probability"


def test_session_summary_catalog_id_is_null_before_a_baseline():
    from fastapi.testclient import TestClient
    from app.main import create_app
    from tests.conftest import make_settings
    from tests.loop_run import BASE
    client = TestClient(create_app(make_settings(), session_limit=1000))
    body = client.post(BASE, json={"llm_mode": "rules_only"}).json()
    r = client.get(f"{BASE}/{body['session_id']}", headers={"X-Session-Token": body["token"]})
    assert r.json()["catalog_id"] is None

def test_diagnostic_item_shape_and_no_leak():
    loop = ProbLoop()
    item = loop.post("items/next").json()
    assert item["kind"] == "diagnostic" and item["independent"] is True
    assert "P(A | B)" in item["prompt_md"] and " | " in item["prompt_md"] and "{" not in item["prompt_md"]
    spec = item["input_spec"]
    assert spec["answer"] == "number"
    assert [(f["key"], f["required"]) for f in spec["step_fields"]] == [
        ("numerator", False), ("denominator", False), ("result", False)]
    assert [f["label"] for f in spec["step_fields"]][0] == "Outcomes where both A and B happen"
    flat = json.dumps(item)
    assert "expected" not in flat and "n_ab" not in flat


def test_teaching_for_a_beginner_renders_the_catalog_worked_example():
    loop = ProbLoop(rating=1)
    t = loop.get("/teaching").json()
    worked = t["worked_example"]
    assert worked["steps_md"].startswith("A clinic reviewed 60 patients")
    assert "not A" in worked["problem_md"] and "A: recovered within a week" in worked["problem_md"]
    assert "x0" not in json.dumps(t)


# ---- (a) same wrong answer, different causes ---------------------------------------------------
def run_persona(persona):
    loop = ProbLoop()
    first = loop.respond(persona, "before")
    assert first["next"]["state"] == "PROBING"
    loop._last_next = first["next"]
    loop.probe_all(persona)
    assert loop.state == "CONCLUDED"
    diagnosis = loop.get("/diagnosis").json()
    loop.to_practice()
    rem = loop.remediation().json()
    loop.practice_all(persona)
    loop.advance("practice_done")
    transfer = loop.transfer(persona, "after")
    return loop, first, diagnosis, rem, transfer


def test_two_learners_same_wrong_answer_different_causes_and_lessons():
    a, b = run_persona("P_REVERSED"), run_persona("P_SAMPLE_SPACE")
    # the same wrong first submission, graded the same way
    first = []
    for loop, *_ in (a, b):
        item = loop.app.state.items.list_for_session(loop.sid)[0]
        answer, _ = loop.app.state.responses._responses.get_answer(loop.sid, item["id"])
        first.append((answer, item["params"], loop.app.state.responses._responses.get_body(loop.sid, item["id"])["claims"]))
    assert first[0][0] == first[1][0] == 0.75 and first[0][1] == first[1][1]
    assert [(c["name"], c["value"]) for c in first[0][2]] == [(c["name"], c["value"]) for c in first[1][2]]
    # different causes and lessons
    assert a[2]["top_code"] == "CONDITIONAL_REVERSED" and b[2]["top_code"] == "WRONG_SAMPLE_SPACE"
    assert a[2]["status"] == b[2]["status"] == "most_supported"
    assert a[3]["hypothesis_codes"] == ["CONDITIONAL_REVERSED"] and b[3]["hypothesis_codes"] == ["WRONG_SAMPLE_SPACE"]
    assert a[3]["lesson_md"] != b[3]["lesson_md"]
    assert "Which event is the condition?" in a[3]["lesson_md"]
    assert "Shrink the sample space to the condition" in b[3]["lesson_md"]
    # both independent checks are shown after the matching remediation
    for loop, _, _, _, transfer in (a, b):
        assert transfer["graded"]["verdict"] == "shown", transfer
        assert transfer["next"] == {"state": "PROFILE_UPDATED", "action": "view_progress"}
        assert transfer["graded"]["subskills"] == {s: "correct" for s in pr.SUBSKILLS}
        assert loop.advance("finish").json()["state"] == "COMPLETE"
        prof = loop.profile()
        assert prof["transfer"]["verdict"] == "shown"
        assert set(prof["transfer"]["subskill_scores"]) == set(pr.SUBSKILLS)
        assert prof["diagnosis"]["status"] == "most_supported"
        assert loop.concept()["observations"] == 2

def test_diagnosis_view_uses_the_catalog_labels_for_probability():
    loop = ProbLoop()
    loop.diagnose("P_REVERSED")
    view = loop.get("/diagnosis").json()
    top = view["hypotheses"][0]
    assert top["code"] == "CONDITIONAL_REVERSED"
    assert top["label"] == "Swapping which event is given"
    assert top["description"].startswith("You may be reading P(A | B)")
    assert {h["code"] for h in view["hypotheses"]} == {
        "CONDITIONAL_REVERSED", "WRONG_SAMPLE_SPACE", "INDEPENDENCE_EXCLUSIVE_CONFUSION", "ARITHMETIC_SLIP", "OTHER"}
    evidence = " ".join(e for h in view["hypotheses"] for e in h["evidence"])
    assert "derivative" not in evidence.lower() and "gradient" not in evidence.lower()
    assert "Final answer matched P(B | A)" in evidence or "denominator" in evidence.lower()
    assert not find_banned(json.dumps(view))


def test_probe_items_are_probability_questions_and_never_leak_expected():
    loop = ProbLoop()
    out = loop.respond("P_REVERSED", "before")
    probe = loop.post("items/next").json()
    assert probe["kind"] == "probe" and probe["input_spec"]["step_fields"] == []
    assert "gradient" not in probe["prompt_md"].lower() and "learning rate" not in probe["prompt_md"].lower()
    assert out["next"]["action"] == "answer_probe" and "expected" not in json.dumps(probe)


def test_remediation_practice_uses_catalog_probes_and_family_prompts():
    loop = ProbLoop()
    loop.diagnose("P_REVERSED")
    loop.to_practice()
    rem = loop.remediation().json()
    assert len(rem["practice_items"]) == 3 and rem["origin"] == "catalog" and rem["ai_generated"] is False
    templates = [loop.stored(i["id"])["template_id"] for i in rem["practice_items"]]
    assert templates == ["reverse_cond", "cond_prob_table", "cond_prob_table"]
    for item in rem["practice_items"]:
        assert item["kind"] == "practice" and "{" not in item["prompt_md"] and item["hint"]
        assert "gradient" not in item["prompt_md"].lower()
    first = loop.practice_all("P_REVERSED")
    assert [r["graded"]["correct"] for r in first] == [True, True, True]
    assert all(r["graded"]["assistance"] == "assisted" and r["graded"]["expected_shown"] for r in first)
    assert [r["graded"]["expected"] for r in first][0] == pr.truth("reverse_cond", loop.stored(rem["practice_items"][0]["id"])["params"])
    assert loop.concept()["observations"] == 1  # practice is not mastery evidence


def test_practice_answers_that_are_wrong_are_graded_wrong():
    loop = ProbLoop()
    loop.diagnose("P_REVERSED")
    loop.to_practice()
    out = loop.respond("P_REVERSED", "before")  # answers the first practice item as reversed
    assert out["graded"]["correct"] is False and out["graded"]["expected_shown"] is True


# ---- (b) negative controls ----------------------------------------------------------------------
@pytest.mark.parametrize("persona,after", [("P_REVERSED", "P_REVERSED_RETAINS"), ("P_SAMPLE_SPACE", "P_SAMPLE_SPACE_RETAINS")])
def test_retained_misconception_is_not_yet_shown_and_not_secure(persona, after):
    loop = ProbLoop()
    out = loop.run_to_transfer(persona, after)
    assert out["graded"]["verdict"] == "not_yet_shown" and out["graded"]["correct"] is False
    assert "incorrect" in out["graded"]["subskills"].values()
    loop.advance("finish")
    c = loop.concept()
    assert c["mastery_state"] != "secure" and c["observations"] == 2 and c["correct"] == 0
    assert loop.profile()["transfer"]["verdict"] == "not_yet_shown"


def test_dont_know_everywhere_ends_incomplete_and_inconclusive():
    loop = ProbLoop()
    loop._last_next = loop.respond("P_DONT_KNOW", "before")["next"]
    assert loop._last_next["state"] == "PROBING"
    loop.probe_all("P_DONT_KNOW")
    assert loop.state == "INCONCLUSIVE"
    loop.to_practice()
    loop.practice_all("P_DONT_KNOW")
    loop.advance("practice_done")
    out = loop.transfer("P_DONT_KNOW")
    assert out["graded"]["verdict"] == "incomplete" and out["graded"]["correct"] is False
    assert loop.profile()["diagnosis"]["status"] == "inconclusive"
    assert loop.concept()["mastery_state"] != "secure"


def test_omitted_result_field_is_incomplete_and_never_shown():
    loop = ProbLoop()
    out = loop.run_to_transfer("P_REVERSED", "P_OMIT_FIELD")
    assert out["graded"]["verdict"] == "incomplete" and out["graded"]["correct"] is False
    assert out["graded"]["subskills"]["arithmetic"] == "not_scored"


def test_conflict_between_field_and_reasoning_leaves_a_subskill_not_scored():
    loop = ProbLoop()
    out = loop.run_to_transfer("P_REVERSED", "P_CONFLICT")
    skills = out["graded"]["subskills"]
    assert skills["sample_space"] == "not_scored" and skills["arithmetic"] == "not_scored"
    assert out["graded"]["verdict"] == "incomplete"
    assert [c["name"] for c in out["conflicts"]] == ["denominator"]
    assert out["conflicts"][0]["field_value"] != out["conflicts"][0]["reasoning_value"]


def test_transfer_item_is_a_fresh_table():
    loop = ProbLoop()
    loop.diagnose("P_REVERSED")
    loop.to_practice()
    loop.practice_all("P_REVERSED")
    loop.advance("practice_done")
    item = loop.post("items/next").json()
    assert item["kind"] == "transfer" and item["independent"] is True
    assert all(f["required"] for f in item["input_spec"]["step_fields"])
    params = loop.stored(item["id"])["params"]
    earlier = [i["params"] for i in loop.app.state.items.list_for_session(loop.sid) if i["kind"] != "transfer"]
    assert all({k: p[k] for k in pr.COUNT_KEYS} != {k: params[k] for k in pr.COUNT_KEYS} for p in earlier if "n_ab" in p)


# ---- (c) uncertain diagnosis ---------------------------------------------------------------------
def test_probes_with_dont_know_end_inconclusive_with_both_top_causes_and_remediation_covers_both():
    loop = ProbLoop()
    loop._last_next = loop.respond("P_REVERSED", "before")["next"]
    loop.probe_all("P_DONT_KNOW")
    assert loop.state == "INCONCLUSIVE"
    view = loop.get("/diagnosis").json()
    assert view["status"] == "inconclusive"
    top_two = {h["code"] for h in view["hypotheses"][:2]}
    assert top_two == {"CONDITIONAL_REVERSED", "WRONG_SAMPLE_SPACE"}
    assert abs(view["hypotheses"][0]["posterior"] - view["hypotheses"][1]["posterior"]) < 0.05
    assert "most supported" not in json.dumps(view).lower()
    loop.to_practice()
    rem = loop.remediation().json()
    assert set(rem["hypothesis_codes"]) == top_two
    assert "Which event is the condition?" in rem["lesson_md"]
    assert "Shrink the sample space to the condition" in rem["lesson_md"]


def test_inconsistent_probe_answers_do_not_conclude():
    loop = ProbLoop()
    loop._last_next = loop.respond("P_REVERSED", "before")["next"]
    nxt = loop._last_next
    n = 0
    while nxt["state"] == "PROBING":
        item = loop.post("items/next").json()
        body = loop.item_body(item["id"], "P_REVERSED", "before", answer=-999.0)
        nxt = loop.post("responses", body).json()["next"]
        n += 1
        assert n <= 4
    assert nxt["state"] == "INCONCLUSIVE"
    assert loop.get("/diagnosis").json()["status"] == "inconclusive"


# ---- (d) pasted text ------------------------------------------------------------------------------
TEXT = (
    "A sample space is the set of all possible outcomes of an experiment. "
    "Conditional probability P(A | B) is the probability of A given that B happened. "
    "Knowing B shrinks the sample space to the outcomes in B, the reduced sample space. "
    "The formula is P(A | B) = P(A and B) / P(B), and it requires P(B) > 0. "
    "Bayes theorem relates P(A | B) to P(B | A) using the prior probability of each event. "
    "Gradient boosting is an unrelated ensemble method built from decision trees."
)
CONCEPTS = [
    ("Sample space", "The set of all possible outcomes of an experiment.", [],
     "A sample space is the set of all possible outcomes of an experiment."),
    ("Conditional probability P(A | B)",
     "The probability of A given that B happened, P(A and B) / P(B), computed in the reduced sample space.",
     ["Sample space"], "The formula is P(A | B) = P(A and B) / P(B), and it requires P(B) > 0."),
    ("Bayes theorem", "Relates P(A | B) to P(B | A) using prior probabilities.", ["Sample space"],
     "Bayes theorem relates P(A | B) to P(B | A) using the prior probability of each event."),
    ("Gradient boosting", "An ensemble method that adds decision trees one at a time.", [],
     "Gradient boosting is an unrelated ensemble method built from decision trees."),
]
CP_ID = "conditional-probability-p-a-b"
BAYES_ID = "bayes-theorem"


def reply():
    return json.dumps({"concepts": [
        {"name": n, "definition": d, "prerequisites": p, "source_refs": [{"page": 1, "quote": q}]}
        for n, d, p, q in CONCEPTS]})


def real_rules():
    from pathlib import Path
    src = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog" / "concept_map.json"
    return json.loads(src.read_text(encoding="utf-8"))


class MappedProbLoop(MappedLoop):
    item_body = ProbLoop.item_body
    top = ProbLoop.top


def mapped(tmp_path, target=CP_ID):
    from tests.mapping_support import make_app
    app = make_app(tmp_path, provider(reply()), rules=real_rules())
    return MappedProbLoop(app, target=target, text=TEXT)


def test_pasted_probability_text_maps_supported_and_reaches_complete(tmp_path):
    loop = mapped(tmp_path)
    assert (loop.job["status"], loop.job["error_code"]) == ("done", None)
    nodes = {n["id"]: n for n in loop.get("/graph").json()["nodes"]}
    assert nodes[CP_ID]["supported"] is True and nodes[CP_ID]["mapping"]["catalog_id"] == "probability"
    detail = loop.get(f"/concepts/{CP_ID}").json()["mapping"]
    assert detail["evidence"] and detail["evidence"][0]["page"] == 1, "source excerpts and pages are kept"
    assert all(e["quote"] in TEXT for e in detail["evidence"])
    assert nodes["gradient-boosting"]["supported"] is False and nodes["gradient-boosting"]["mapping"]["status"] == "unsupported"
    assert nodes["sample-space"]["supported"] is False
    assert loop.baseline().json()["supported"] is True
    assert loop.app.state.sessions.get(loop.sid).catalog_id == "probability"
    assert loop.advance("start_assessing").json()["state"] == "ASSESSING"
    loop.diagnose("P_REVERSED")
    assert loop.top() == "CONDITIONAL_REVERSED"
    loop.to_transfer("P_REVERSED")
    assert loop.transfer("P_REVERSED", "after")["graded"]["verdict"] == "shown"
    assert loop.advance("finish").json()["state"] == "COMPLETE"
    stored = loop.app.state.items.list_for_session(loop.sid)[0]
    assert stored["template_id"] == "cond_prob_table" and stored["concept_id"] == CP_ID


def test_unrelated_concept_stays_unsupported_and_has_no_diagnosis(tmp_path):
    loop = mapped(tmp_path, target="gradient-boosting")
    out = loop.baseline().json()
    assert out["supported"] is False
    assert loop.app.state.sessions.get(loop.sid).catalog_id is None
    assert loop.advance("start_assessing").json()["error"]["code"] == "diagnosis_unavailable"


def test_bayes_theorem_is_ambiguous_and_only_confirmable_to_its_candidate(tmp_path):
    loop = mapped(tmp_path, target=BAYES_ID)
    node = next(n for n in loop.get("/graph").json()["nodes"] if n["id"] == BAYES_ID)
    assert node["mapping"]["status"] == "ambiguous" and node["supported"] is False
    detail = loop.get(f"/concepts/{BAYES_ID}").json()["mapping"]
    assert [c["catalog_id"] for c in detail["candidates"]] == ["probability"]
    assert loop.baseline().json()["supported"] is False
    url = f"concepts/{BAYES_ID}/mapping/confirm"
    assert loop.post(url, {"catalog_id": "gradient_descent"}).status_code in (409, 422)
    ok = loop.post(url, {"catalog_id": "probability"})
    assert ok.status_code == 200 and ok.json()["supported"] is True
    assert loop.app.state.sessions.get(loop.sid).catalog_id == "probability"  # confirm unlocks the saved target
    assert loop.advance("start_assessing").json()["state"] == "ASSESSING"
    assert loop.post("items/next").json()["input_spec"]["step_fields"][0]["key"] == "numerator"
