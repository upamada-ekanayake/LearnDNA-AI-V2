import pytest

from app.domain import problems as pr

DEMO = {"c": 3, "x0": 5, "lr": 0.1}
TRANSFER = {"c": -2, "x0": -4, "lr": 0.25}


def fields(derivative="missing", operation="missing", result="missing"):
    out = {}
    if derivative != "missing":
        out["derivative"] = derivative
    if operation != "missing":
        out["operation"] = operation
    if result != "missing":
        out["result"] = result
    return out


def test_demo_ground_truth():
    assert pr.gradient(DEMO) == 4
    assert pr.next_x(DEMO) == pytest.approx(4.6)


def test_transfer_example_ground_truth():
    assert pr.gradient(TRANSFER) == -4
    assert pr.next_x(TRANSFER) == pytest.approx(-3)


def test_54_reachable_from_two_different_errors():
    g = pr.gradient(DEMO)
    sign_flipped_derivative = DEMO["x0"] - DEMO["lr"] * (-g)
    add_instead_of_subtract = DEMO["x0"] + DEMO["lr"] * g
    assert sign_flipped_derivative == pytest.approx(5.4)
    assert add_instead_of_subtract == pytest.approx(5.4)
    assert pr.answer_class(DEMO, 5.4) == "uphill"


def test_answer_classes():
    assert pr.answer_class(DEMO, 4.6) == "correct"
    assert pr.answer_class(DEMO, 1.0) == "no_lr"
    assert pr.answer_class(DEMO, 99) == "other_wrong"


def test_claim_pattern_derivative_wrong():
    assert pr.claim_pattern(DEMO, derivative=-4, operation="subtract", result=5.4) == "deriv_wrong"


def test_claim_pattern_add():
    assert pr.claim_pattern(DEMO, derivative=4, operation="add", result=5.4) == "deriv_right_add"


def test_claim_pattern_subtract_wrong_result():
    got = pr.claim_pattern(DEMO, derivative=4, operation="subtract", result=4.0)
    assert got == "deriv_right_subtract_result_wrong"


def test_claim_pattern_none_when_all_right():
    assert pr.claim_pattern(DEMO, derivative=4, operation="subtract", result=4.6) is None


def test_probe_params_differ_from_every_earlier_item():
    earlier = [dict(DEMO)]
    for seed in range(30):
        item = pr.make_probe_item("derivative_at", seed, earlier)
        for e in earlier:
            for k, v in item["params"].items():
                if k in e:
                    assert v != e[k]


def test_probe_generation_is_deterministic():
    a = pr.make_probe_item("update_step", 7, [DEMO])
    b = pr.make_probe_item("update_step", 7, [DEMO])
    assert a == b


@pytest.mark.parametrize("template", ["derivative_at", "update_step", "step_size", "arithmetic"])
def test_probe_item_has_truth_and_correct_classification(template):
    item = pr.make_probe_item(template, 3, [DEMO])
    assert pr.classify_outcome(template, item["params"], item["truth"]) == "correct"


def test_derivative_probe_classes():
    p = {"c": 1, "x0": 4}
    assert pr.classify_outcome("derivative_at", p, 6) == "correct"
    assert pr.classify_outcome("derivative_at", p, -6) == "sign_flipped"
    assert pr.classify_outcome("derivative_at", p, 1) == "other_wrong"


def test_update_step_probe_classes():
    p = {"x0": 2, "g": 3, "lr": 0.5}
    assert pr.classify_outcome("update_step", p, 0.5) == "correct"
    assert pr.classify_outcome("update_step", p, 3.5) == "moved_uphill"
    assert pr.classify_outcome("update_step", p, 9) == "other_wrong"


def test_step_size_probe_classes():
    p = {"g": 4, "lr": 0.25}
    assert pr.classify_outcome("step_size", p, 1.0) == "correct"
    assert pr.classify_outcome("step_size", p, 4) == "ignored_lr"
    assert pr.classify_outcome("step_size", p, 7) == "other_wrong"


def test_arithmetic_probe_classes():
    p = {"x0": 5, "lr": 0.1, "g": 4}
    assert pr.classify_outcome("arithmetic", p, 4.6) == "correct"
    assert pr.classify_outcome("arithmetic", p, 4.4) == "other_wrong"


def test_dont_know_outcome_class():
    assert pr.classify_outcome("derivative_at", {"c": 1, "x0": 4}, None, dont_know=True) == "dont_know"


def test_non_numeric_answer_is_other_wrong():
    assert pr.classify_outcome("derivative_at", {"c": 1, "x0": 4}, "abc") == "other_wrong"


def test_transfer_has_negative_gradient_and_fresh_params():
    earlier = [dict(DEMO), {"c": 1, "x0": 4, "lr": 0.25}]
    for seed in range(40):
        t = pr.make_transfer(seed, earlier)
        assert t["x0"] < t["c"]
        assert pr.gradient(t) < 0
        for e in earlier:
            assert t["c"] != e["c"] and t["x0"] != e["x0"] and t["lr"] != e["lr"]


def test_transfer_deterministic_for_seed():
    assert pr.make_transfer(5, [DEMO]) == pr.make_transfer(5, [DEMO])


def test_a_before_remediation_worked_value():
    s = pr.score_transfer(TRANSFER, fields(4, "subtract", -5))
    assert s["skills"] == {"derivative": "incorrect", "update_direction": "correct", "arithmetic": "correct"}
    assert s["verdict"] == "not_yet_shown"


def test_b_before_remediation_worked_value():
    s = pr.score_transfer(TRANSFER, fields(-4, "add", -5))
    assert s["skills"] == {"derivative": "correct", "update_direction": "incorrect", "arithmetic": "correct"}
    assert s["verdict"] == "not_yet_shown"


def test_all_correct_is_shown():
    s = pr.score_transfer(TRANSFER, fields(-4, "subtract", -3))
    assert set(s["skills"].values()) == {"correct"}
    assert s["verdict"] == "shown"


def test_missing_result_is_incomplete():
    s = pr.score_transfer(TRANSFER, fields(-4, "subtract"))
    assert s["skills"]["arithmetic"] == "not_scored"
    assert s["skills"]["derivative"] == "correct"
    assert s["verdict"] == "incomplete"


def test_dont_know_field_is_incomplete():
    s = pr.score_transfer(TRANSFER, fields("dont_know", "dont_know", "dont_know"))
    assert set(s["skills"].values()) == {"not_scored"}
    assert s["verdict"] == "incomplete"


def test_conflict_makes_dependent_skills_not_scored():
    s = pr.score_transfer(TRANSFER, fields(-4, "subtract", -3), conflicts={"derivative"})
    assert s["skills"]["derivative"] == "not_scored"
    assert s["skills"]["update_direction"] == "correct"
    assert s["skills"]["arithmetic"] == "not_scored"
    assert s["verdict"] == "incomplete"


def test_wrong_direction_hidden_neither_way():
    # wrong gradient and correct operation: direction stays correct
    s = pr.score_transfer(TRANSFER, fields(7, "subtract", -4 - 0.25 * 7))
    assert s["skills"]["update_direction"] == "correct"
    assert s["skills"]["arithmetic"] == "correct"


def test_incorrect_beats_not_scored_in_verdict():
    s = pr.score_transfer(TRANSFER, fields(4, "subtract"))
    assert s["verdict"] == "not_yet_shown"


def test_bkt_observation_correct_only_for_shown():
    assert pr.verdict_is_correct("shown") is True
    assert pr.verdict_is_correct("not_yet_shown") is False
    assert pr.verdict_is_correct("incomplete") is False


def test_independence_all_clear():
    assert pr.is_independent(DEMO, lesson_params=[{"c": 1, "x0": 4, "lr": 0.25}]) is True


@pytest.mark.parametrize("flag", ["hint_available", "hint_used", "shown_before", "feedback_before_submit"])
def test_independence_fails_on_each_flag(flag):
    assert pr.is_independent(DEMO, lesson_params=[], **{flag: True}) is False


def test_independence_fails_when_duplicate_of_lesson():
    assert pr.is_independent(DEMO, lesson_params=[dict(DEMO)]) is False


def test_render_prompt_fills_placeholders():
    assert pr.render_prompt("f'(x) at x = {x0}, c = {c}", {"c": 1, "x0": 4}) == "f'(x) at x = 4, c = 1"
