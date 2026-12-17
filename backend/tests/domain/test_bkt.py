import pytest

from app.domain import bkt

TOL = 5e-4
S = G = 0.10
T = 0.15


def obs(p, ok):
    return bkt.observe(p, ok, S, G)


def test_p_init_from_rating():
    assert [bkt.p_init_from_rating(r) for r in range(1, 6)] == [0.10, 0.20, 0.35, 0.50, 0.65]


def test_p_init_rejects_bad_rating():
    with pytest.raises(ValueError):
        bkt.p_init_from_rating(6)


def test_t1_full_path():
    p = bkt.p_init_from_rating(3)
    p = obs(p, False)
    assert p == pytest.approx(0.0565, abs=TOL)
    p = bkt.transition(p, T)
    assert p == pytest.approx(0.1980, abs=TOL)
    p = obs(p, True)
    assert p == pytest.approx(0.6896, abs=TOL)


def test_t2_no_transition_between_assessments():
    p = obs(0.35, True)
    assert p == pytest.approx(0.8289, abs=TOL)
    assert obs(p, True) == pytest.approx(0.9776, abs=TOL)


def test_t3_buggy_policies_differ_from_correct():
    correct = obs(bkt.transition(obs(0.35, False), T), True)
    # (a) transition after every observation and also on remediation
    a = bkt.transition(obs(0.35, False), T)
    a = bkt.transition(a, T)
    a = bkt.transition(obs(a, True), T)
    # (b) one extra transition after the transfer observation
    b = bkt.transition(obs(bkt.transition(obs(0.35, False), T), True), T)
    assert correct == pytest.approx(0.6896, abs=TOL)
    assert a == pytest.approx(0.8366, abs=TOL)
    assert b == pytest.approx(0.7362, abs=TOL)
    assert abs(correct - a) > 0.1 and abs(correct - b) > 0.04


def test_t4_negative_control_stays_struggling():
    p = bkt.transition(obs(0.35, False), T)
    p = obs(p, False)
    assert p == pytest.approx(0.0267, abs=TOL)
    assert bkt.mastery_state(p, n_obs=2, n_correct=0) == "struggling"


def test_t5_assisted_practice_is_not_an_observation():
    ledger = bkt.InstructionLedger()
    p, _ = ledger.apply(0.0565, "gradient_descent", "remediation_completed", 0, T)
    before = p
    # assisted practice responses do not call observe/transition at all
    assert before == pytest.approx(0.1980, abs=TOL)
    assert bkt.counts_as_observation("assisted") is False
    assert bkt.counts_as_observation("independent") is True


def test_t6_probes_are_not_observations():
    assert bkt.counts_as_observation("probe") is False


def test_t7_instruction_event_idempotent():
    ledger = bkt.InstructionLedger()
    p, applied = ledger.apply(0.0565, "gd", "remediation_completed", 0, T)
    assert applied is True
    p2, applied2 = ledger.apply(p, "gd", "remediation_completed", 0, T)
    assert applied2 is False
    assert p2 == p == pytest.approx(0.1980, abs=TOL)


def test_instruction_event_keyed_by_loop():
    ledger = bkt.InstructionLedger()
    p, _ = ledger.apply(0.1, "gd", "remediation_completed", 0, T)
    p2, applied = ledger.apply(p, "gd", "remediation_completed", 1, T)
    assert applied is True and p2 > p


def test_instruction_event_keyed_by_kind_and_concept():
    ledger = bkt.InstructionLedger()
    ledger.apply(0.1, "gd", "teaching_viewed", 0, T)
    assert ledger.apply(0.1, "gd", "remediation_completed", 0, T)[1] is True
    assert ledger.apply(0.1, "other", "teaching_viewed", 0, T)[1] is True


def test_instruction_unknown_kind_rejected():
    with pytest.raises(ValueError):
        bkt.InstructionLedger().apply(0.1, "gd", "nap", 0, T)


def test_t8_rating_bounds():
    assert obs(0.65, True) == pytest.approx(0.9435, abs=TOL)
    assert obs(0.65, False) == pytest.approx(0.1711, abs=TOL)


def test_t9_secure_only_after_third_observation():
    p = 0.35
    states = []
    for n in range(1, 4):
        p = obs(p, True)
        states.append((round(p, 4), bkt.mastery_state(p, n_obs=n, n_correct=n)))
    assert states[0][0] == pytest.approx(0.8289, abs=TOL)
    assert states[1][0] == pytest.approx(0.9776, abs=TOL)
    assert states[2][0] == pytest.approx(0.9975, abs=TOL)
    assert [s for _, s in states] == ["developing", "developing", "secure"]


def test_mastery_states():
    assert bkt.mastery_state(0.9, 0, 0) == "not_assessed"
    assert bkt.mastery_state(0.39, 2, 1) == "struggling"
    assert bkt.mastery_state(0.40, 2, 1) == "developing"
    assert bkt.mastery_state(0.85, 3, 1) == "developing"
    assert bkt.mastery_state(0.85, 3, 2) == "secure"


def test_low_evidence_tag():
    assert bkt.low_evidence(1) is True
    assert bkt.low_evidence(2) is False


def test_guess_defaults_for_entry_kinds():
    assert bkt.GUESS_FREE_ENTRY == 0.10 and bkt.GUESS_MULTIPLE_CHOICE == 0.25
