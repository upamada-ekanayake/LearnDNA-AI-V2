import pytest

from app.domain.flow import Facts, InvalidTransition, State, dispute_grant, instruction_event_for, next_state


def go(state, event, **facts):
    return next_state(state, event, Facts(**facts))


def test_material_chain():
    assert go(State.CREATED, "material_ingested") == State.MATERIAL_READY
    assert go(State.MATERIAL_READY, "graph_built") == State.GRAPH_READY
    assert go(State.GRAPH_READY, "ratings_saved") == State.PROFILED


def test_profiled_beginner_goes_to_teaching():
    assert go(State.PROFILED, "start", is_beginner=True) == State.TEACHING


def test_profiled_non_beginner_goes_to_assessing():
    assert go(State.PROFILED, "start", is_beginner=False) == State.ASSESSING


def test_teaching_done_goes_to_assessing():
    assert go(State.TEACHING, "teaching_done") == State.ASSESSING


def test_correct_answer_updates_profile():
    assert go(State.ASSESSING, "answer_submitted", answer_correct=True) == State.PROFILE_UPDATED


def test_wrong_answer_hypothesizes():
    assert go(State.ASSESSING, "answer_submitted", answer_correct=False) == State.HYPOTHESIZING


def test_answer_without_grading_is_invalid():
    with pytest.raises(InvalidTransition):
        go(State.ASSESSING, "answer_submitted")


def test_hypothesizing_to_probing():
    assert go(State.HYPOTHESIZING, "begin_probing", probes_answered=0) == State.PROBING


def test_probe_answered_stays_probing_without_decision():
    s = go(State.PROBING, "probe_answered", probes_asked=1, probes_answered=1, probe_budget=3, unasked_probes=3)
    assert s == State.PROBING


def test_probe_answered_concludes_when_threshold_met():
    s = go(State.PROBING, "probe_answered", probes_asked=1, probes_answered=1, probe_budget=3,
           unasked_probes=3, threshold_met=True)
    assert s == State.CONCLUDED


def test_threshold_without_probe_never_concludes():
    s = go(State.PROBING, "probe_answered", probes_asked=1, probes_answered=0, probe_budget=3,
           unasked_probes=3, threshold_met=True)
    assert s == State.PROBING


def test_budget_used_is_inconclusive():
    s = go(State.PROBING, "probe_answered", probes_asked=3, probes_answered=3, probe_budget=3, unasked_probes=1)
    assert s == State.INCONCLUSIVE


def test_no_unasked_probe_is_inconclusive():
    s = go(State.PROBING, "probe_answered", probes_asked=2, probes_answered=2, probe_budget=3, unasked_probes=0)
    assert s == State.INCONCLUSIVE


def test_extra_dispute_probes_are_all_asked_before_reevaluating():
    s = go(State.PROBING, "probe_answered", probes_asked=2, probes_answered=2, probe_budget=3,
           unasked_probes=2, threshold_met=True, dispute_remaining=1)
    assert s == State.PROBING


@pytest.mark.parametrize("state", [State.CONCLUDED, State.INCONCLUSIVE])
def test_to_remediation(state):
    assert go(state, "to_remediation") == State.REMEDIATING


def test_remediation_chain():
    assert go(State.REMEDIATING, "remediation_viewed") == State.PRACTICING
    assert go(State.PRACTICING, "practice_done") == State.TRANSFER
    assert go(State.PRACTICING, "practice_skipped") == State.TRANSFER
    assert go(State.TRANSFER, "transfer_recorded") == State.PROFILE_UPDATED


def test_finish_after_supported_flow_is_complete():
    assert go(State.PROFILE_UPDATED, "finish") == State.COMPLETE


@pytest.mark.parametrize("state", [State.PROFILED, State.TEACHING])
def test_finish_unsupported_concept(state):
    assert go(state, "finish", supported=False) == State.FINISHED


def test_finish_supported_concept_early_is_invalid():
    with pytest.raises(InvalidTransition):
        go(State.PROFILED, "finish", supported=True)


def test_unsupported_concept_cannot_assess():
    with pytest.raises(InvalidTransition):
        go(State.PROFILED, "start", is_beginner=False, supported=False)


@pytest.mark.parametrize("verdict", ["not_yet_shown", "incomplete"])
def test_start_repeat_when_not_shown_and_loop_zero(verdict):
    assert go(State.PROFILE_UPDATED, "start_repeat", verdict=verdict, loop=0) == State.HYPOTHESIZING


@pytest.mark.parametrize("kwargs", [
    {"verdict": "shown", "loop": 0},
    {"verdict": "not_yet_shown", "loop": 1},
    {"verdict": None, "loop": 0},
])
def test_start_repeat_illegal(kwargs):
    with pytest.raises(InvalidTransition):
        go(State.PROFILE_UPDATED, "start_repeat", **kwargs)


@pytest.mark.parametrize("state,event", [
    (State.CREATED, "finish"),
    (State.ASSESSING, "practice_done"),
    (State.TRANSFER, "remediation_viewed"),
    (State.COMPLETE, "finish"),
    (State.FINISHED, "start"),
    (State.PROBING, "to_remediation"),
    (State.CREATED, "no_such_event"),
])
def test_invalid_transitions_raise(state, event):
    with pytest.raises(InvalidTransition):
        go(state, event)


@pytest.mark.parametrize("state", [State.CONCLUDED, State.INCONCLUSIVE])
def test_dispute_with_grant_returns_to_probing(state):
    assert go(state, "dispute", disputes_before=0, probes_asked=1, unasked_probes=3) == State.PROBING


def test_dispute_with_zero_grant_stays_put():
    assert go(State.CONCLUDED, "dispute", disputes_before=0, probes_asked=4, unasked_probes=0) == State.CONCLUDED


def test_second_dispute_is_recorded_only():
    assert go(State.CONCLUDED, "dispute", disputes_before=1, probes_asked=1, unasked_probes=3) == State.CONCLUDED


@pytest.mark.parametrize("state", [State.PROBING, State.ASSESSING, State.REMEDIATING, State.PROFILE_UPDATED])
def test_dispute_illegal_outside_concluded_or_inconclusive(state):
    with pytest.raises(InvalidTransition):
        go(state, "dispute", disputes_before=0, probes_asked=1, unasked_probes=3)


def test_dispute_grants_two_one_zero():
    assert dispute_grant(asked=1, unasked=3, first=True) == 2
    assert dispute_grant(asked=3, unasked=1, first=True) == 1
    assert dispute_grant(asked=4, unasked=0, first=True) == 0


def test_dispute_grant_never_exceeds_five_total():
    for asked in range(0, 7):
        for unasked in range(0, 5):
            assert asked + dispute_grant(asked, unasked, True) <= max(5, asked)


def test_second_dispute_grants_nothing():
    assert dispute_grant(asked=1, unasked=3, first=False) == 0


def test_instruction_event_mapping():
    assert instruction_event_for("teaching_done") == "teaching_viewed"
    assert instruction_event_for("practice_done") == "remediation_completed"
    assert instruction_event_for("practice_skipped") == "remediation_completed"
    assert instruction_event_for("remediation_viewed") is None
    assert instruction_event_for("finish") is None
