"""Teach-back evaluation: deterministic rules, negation, contradictions, uncertainty, advisory model merge."""
import copy
import json
import re
from pathlib import Path

import pytest

from app.domain import teachback as tb

CATALOG = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"
BANNED = re.compile(r"\b(diagnosed|proven|certain|guaranteed)\b", re.IGNORECASE)
KEYS = {"correct_claims", "missing_ideas", "remaining_misconceptions", "contradictions", "suggested_next_action",
        "coverage", "confidence", "uncertain", "counts_as_mastery", "notes", "method"}


@pytest.fixture(scope="module")
def doc():
    return json.loads((CATALOG / "teachback.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def gd(doc):
    return doc["families"]["gradient_descent"]


@pytest.fixture(scope="module")
def prob(doc):
    return doc["families"]["probability"]


GD_FULL = ("The gradient is the slope of the function and it points uphill. Gradient descent updates x by subtracting "
           "the learning rate times the gradient, so each step moves against the gradient. The learning rate scales "
           "the size of each step. We repeat the update until we reach the minimum.")
PR_FULL = ("Conditional probability P(A | B) is the chance of A when we already know B happened. Knowing B shrinks the "
           "sample space to only the outcomes in B, the reduced sample space. So P(A | B) = P(A and B) / P(B). "
           "The order matters, because P(A | B) is different from P(B | A). Independent events are not the same as "
           "mutually exclusive events.")


def ids(result, key="correct_claims"):
    return {c["id"] for c in result[key]}


def codes(result):
    return {m["code"] for m in result["remaining_misconceptions"]}


# ---- structure ------------------------------------------------------------

def test_rubric_structure(doc):
    assert set(doc["families"]) == {"gradient_descent", "probability"}
    for fam, r in doc["families"].items():
        assert r["min_length"] >= 20
        assert len(r["essential_ideas"]) >= 4
        assert sum(i["weight"] for i in r["essential_ideas"]) == pytest.approx(1.0)
        for idea in r["essential_ideas"]:
            assert idea["id"] and idea["label"] and idea["patterns"]
            for p in idea["patterns"]:
                re.compile(p)
        for m in r["misconceptions"]:
            assert m["code"] in r["next_actions"] and m["message"] and m["patterns"]
            for p in m["patterns"]:
                re.compile(p)
        for c in r["contradictions"]:
            assert c["patterns_a"] and c["patterns_b"] and c["message"]
            for p in c["patterns_a"] + c["patterns_b"]:
                re.compile(p)
        for key in ("_uncertain", "_contradiction", "_missing", "_complete"):
            assert r["next_actions"][key].strip()
    assert not any(BANNED.search(s) for s in _strings(doc))


def _strings(o):
    if isinstance(o, str):
        yield o
    elif isinstance(o, dict):
        for v in o.values():
            yield from _strings(v)
    elif isinstance(o, list):
        for v in o:
            yield from _strings(v)


def test_misconception_codes_belong_to_the_catalogs(doc):
    for fam, cat_file in (("gradient_descent", "gradient_descent.json"), ("probability", "probability.json")):
        cat = json.loads((CATALOG / cat_file).read_text(encoding="utf-8"))
        valid = {h["code"] for h in cat["hypotheses"]}
        r = doc["families"][fam]
        assert {m["code"] for m in r["misconceptions"]} <= valid
        assert {k for k in r["next_actions"] if not k.startswith("_")} == valid


# ---- positive -------------------------------------------------------------

def test_good_gradient_descent_explanation(gd):
    r = tb.evaluate(GD_FULL, gd)
    assert set(r) == KEYS
    assert ids(r) == {i["id"] for i in gd["essential_ideas"]}
    assert r["missing_ideas"] == [] and r["remaining_misconceptions"] == [] and r["contradictions"] == []
    assert r["coverage"] == pytest.approx(1.0)
    assert r["confidence"] == "high" and r["uncertain"] is False
    assert r["counts_as_mastery"] is False and r["method"] == "rules"
    assert r["suggested_next_action"] == gd["next_actions"]["_complete"]


def test_good_probability_explanation(prob):
    r = tb.evaluate(PR_FULL, prob)
    assert r["coverage"] == pytest.approx(1.0) and r["confidence"] == "high"
    assert r["remaining_misconceptions"] == [] and r["contradictions"] == []
    assert r["counts_as_mastery"] is False


def test_excerpts_are_verbatim_slices_of_the_students_text(gd, prob):
    for text, rub in ((GD_FULL, gd), (PR_FULL, prob),
                      ("I add the gradient to x each time and the learning rate scales it somehow.", gd)):
        r = tb.evaluate(text, rub)
        for item in r["correct_claims"] + r["remaining_misconceptions"]:
            assert item["evidence_excerpt"].strip() and item["evidence_excerpt"] in text


def test_unicode_and_formula_forms_are_recognised(gd):
    for formula in ("x_new = x_old - lr * gradient", "θ ← θ − α ∇J(θ)", "theta := theta - alpha * grad", "x = x − η∇f(x)"):
        text = f"The update rule is {formula} and we keep applying it."
        assert "move_against_gradient" in ids(tb.evaluate(text, gd)), formula


def test_partial_explanation_lists_missing_ideas(gd):
    text = "We subtract the learning rate times the gradient from x, so each step moves against the gradient."
    r = tb.evaluate(text, gd)
    assert "move_against_gradient" in ids(r)
    assert {m["id"] for m in r["missing_ideas"]} == {i["id"] for i in gd["essential_ideas"]} - ids(r)
    assert 0 < r["coverage"] < 1


# ---- misconceptions and negation -----------------------------------------

@pytest.mark.parametrize("text,code", [
    ("I add the gradient to x and the learning rate scales that step size.", "UPDATE_DIRECTION"),
    ("The step is just the gradient, so I ignore the learning rate when I update x.", "LR_MISUSE"),
    ("The derivative of (x - 3)^2 is just (x - 3), and the learning rate scales the step.", "DERIV_ERROR"),
])
def test_gradient_descent_misconceptions_are_found(gd, text, code):
    assert code in codes(tb.evaluate(text, gd))


@pytest.mark.parametrize("text", [
    "I do not add the gradient. I subtract it times the learning rate, moving against the gradient.",
    "We never add the gradient to x, we subtract the learning rate times the gradient to move downhill.",
    "I don't add the gradient: the learning rate scales it and then I subtract it from x.",
    "I don\u2019t add the gradient, the learning rate scales the step and I move against the gradient.",
    "Instead of adding the gradient we subtract it, scaled by the learning rate.",
    "It would be wrong to add the gradient; the learning rate scales it and we subtract.",
])
def test_negated_misconceptions_are_not_counted(gd, text):
    r = tb.evaluate(text, gd)
    assert "UPDATE_DIRECTION" not in codes(r), text
    assert r["contradictions"] == [], text


def test_negation_only_covers_the_nearby_clause(gd):
    text = "I do not like maths. Then I add the gradient to x and the learning rate scales the step."
    assert "UPDATE_DIRECTION" in codes(tb.evaluate(text, gd))


@pytest.mark.parametrize("text,code", [
    ("I think P(A | B) is the same as P(B | A), and the sample space is the outcomes in B.", "CONDITIONAL_REVERSED"),
    ("To get a conditional probability I always divide by the total number of people in the whole group.", "WRONG_SAMPLE_SPACE"),
    ("Independent events are the same as mutually exclusive events because they cannot happen together.", "INDEPENDENCE_EXCLUSIVE_CONFUSION"),
])
def test_probability_misconceptions_are_found(prob, text, code):
    r = tb.evaluate(text, prob)
    assert code in codes(r)
    assert r["suggested_next_action"] == prob["next_actions"][code]


def test_probability_negation(prob):
    text = ("It is not true that P(A | B) is the same as P(B | A). The order matters, and the sample space shrinks "
            "to the outcomes in B.")
    r = tb.evaluate(text, prob)
    assert "CONDITIONAL_REVERSED" not in codes(r) and r["contradictions"] == []


# ---- contradictions -------------------------------------------------------

def test_contradictory_statements_are_listed_and_make_the_result_uncertain(gd):
    text = ("We subtract the learning rate times the gradient to move against the gradient. "
            "Later I say that we add the gradient to x to get the next point.")
    r = tb.evaluate(text, gd)
    assert r["contradictions"] and r["uncertain"] is True and r["confidence"] == "low"
    assert "UPDATE_DIRECTION" in codes(r)
    assert r["suggested_next_action"] == gd["next_actions"]["_contradiction"]
    assert {"id", "message"} == set(r["contradictions"][0])


def test_probability_contradiction(prob):
    text = ("The order matters because P(A | B) differs from P(B | A). Actually the order does not matter "
            "and they are the same thing, P(A | B) = P(B | A).")
    r = tb.evaluate(text, prob)
    assert r["contradictions"] and r["uncertain"] is True


# ---- short, unsupported, uncertain ---------------------------------------

@pytest.mark.parametrize("text", [None, "", "   ", "subtract it", 42])
def test_short_or_missing_text_is_low_confidence_and_uncertain(gd, text):
    r = tb.evaluate(text, gd)
    assert r["confidence"] == "low" and r["uncertain"] is True
    assert r["counts_as_mastery"] is False
    assert r["correct_claims"] == [] and r["coverage"] == 0
    assert len(r["missing_ideas"]) == len(gd["essential_ideas"])
    assert any("short" in n or "recogni" in n for n in r["notes"])


def test_one_idea_is_not_enough_for_confidence(gd):
    r = tb.evaluate("We subtract the gradient from x every time we update the point in the program.", gd)
    assert len(r["correct_claims"]) == 1
    assert r["confidence"] == "low" and r["uncertain"] is True
    assert r["suggested_next_action"] == gd["next_actions"]["_uncertain"]


@pytest.mark.parametrize("text", [
    "asdf qwer zxcv uiop hjkl bnm qwerty asdfgh zxcvbn lorem ipsum dolor sit amet",
    "\u0dc1\u0dd2\u0dc2\u0dca\u0dba\u0dba\u0dcf \u0d9c\u0dca\u200d\u0dbb\u0dd1\u0da9\u0dd2\u0dba\u0db1\u0dca\u0da7\u0dca \u0db8\u0dd9\u0db1\u0dca\u0db1 \u0d92 \u0d9c\u0dd0\u0db1 \u0d9a\u0dd2\u0dba\u0dbd\u0dcf \u0daf\u0dd9\u0db1\u0dca\u0db1 \u0db6\u0dd0\u0dbb\u0dd2 \u0dc0\u0dd4\u0dab\u0dcf",
    "\u68af\u5ea6\u4e0b\u964d\u662f\u4e00\u79cd\u4f18\u5316\u7b97\u6cd5\uff0c\u6bcf\u4e00\u6b65\u90fd\u671d\u7740\u8d1f\u68af\u5ea6\u65b9\u5411\u79fb\u52a8\u3002",
    "!!!??? ,,,,,,, ..... ----- ===== +++++ !!!! ????",
])
def test_gibberish_and_unsupported_language(gd, text):
    r = tb.evaluate(text, gd)
    assert r["confidence"] == "low" and r["uncertain"] is True
    assert r["correct_claims"] == [] and r["remaining_misconceptions"] == []
    assert any("recogni" in n for n in r["notes"])
    assert r["suggested_next_action"] == gd["next_actions"]["_uncertain"]


def test_a_very_long_input_is_handled_quickly(gd):
    r = tb.evaluate("subtract the gradient " * 5000, gd)
    assert r["method"] == "rules"


def test_hypothesis_code_picks_the_next_action_when_nothing_is_wrong(gd):
    text = ("The gradient is the slope. We subtract the learning rate times the gradient, moving against the "
            "gradient, so the point goes downhill.")
    r = tb.evaluate(text, gd, hypothesis_code="LR_MISUSE")
    assert r["missing_ideas"] and r["remaining_misconceptions"] == []
    assert r["suggested_next_action"] == gd["next_actions"]["LR_MISUSE"]
    assert tb.evaluate(text, gd)["suggested_next_action"] == gd["next_actions"]["_missing"]
    assert tb.evaluate(text, gd, hypothesis_code="NOT_A_CODE")["suggested_next_action"] == gd["next_actions"]["_missing"]


def test_copying_the_lesson_is_flagged(gd):
    lesson = json.loads((CATALOG / "gradient_descent.json").read_text(encoding="utf-8"))["lessons"]["UPDATE_DIRECTION"]["body_md"]
    rubric = {**gd, "reference_texts": [lesson]}
    r = tb.evaluate(lesson, rubric)
    assert r["confidence"] == "low" and r["uncertain"] is True
    assert "copied from the lesson" in r["notes"]
    assert r["correct_claims"]  # the copied statements still match the ideas
    own = tb.evaluate(GD_FULL, rubric)
    assert "copied from the lesson" not in own["notes"] and own["confidence"] == "high"
    part = tb.evaluate(" ".join(lesson.split()[:20]) + " " + GD_FULL, rubric)
    assert "copied from the lesson" not in part["notes"]


def test_with_references_attaches_lesson_texts_without_mutating(gd):
    cat = json.loads((CATALOG / "gradient_descent.json").read_text(encoding="utf-8"))
    bodies = [lesson["body_md"] for lesson in cat["lessons"].values()]
    before = copy.deepcopy(gd)
    r = tb.with_references(gd, bodies + [None, " "])
    assert len(r["reference_texts"]) == 5 and "reference_texts" not in gd and gd == before

def test_outputs_never_use_banned_certainty_words(gd, prob):
    texts = [GD_FULL, PR_FULL, "I add the gradient to x.", "", "random words here and there, nothing relevant at all"]
    for t in texts:
        for rub in (gd, prob):
            assert not any(BANNED.search(s) for s in _strings(tb.evaluate(t, rub)))


def test_evaluate_is_deterministic_and_does_not_mutate_the_rubric(gd):
    before = copy.deepcopy(gd)
    assert tb.evaluate(GD_FULL, gd) == tb.evaluate(GD_FULL, gd)
    assert gd == before


# ---- advisory merge -------------------------------------------------------

def _model(text, **over):
    base = {"correct_claims": [{"id": "mentions_loss", "label": "Links the step to a lower loss",
                                "evidence_excerpt": "so the point goes downhill"}],
            "remaining_misconceptions": [], "contradictions": [], "missing_ideas": [], "notes": ["Clear wording."],
            "coverage": 1.0, "confidence": "high", "uncertain": False, "counts_as_mastery": True,
            "suggested_next_action": "Skip practice.", "method": "model"}
    return {**base, **over}


TEXT = ("The gradient is the slope. We subtract the learning rate times the gradient, moving against the gradient, "
        "so the point goes downhill. But I also add the gradient to x sometimes.")


def test_merge_adds_only_claims_with_verbatim_evidence(gd):
    rules = tb.evaluate(TEXT, gd)
    model = _model(TEXT, correct_claims=[
        {"id": "ok", "label": "Downhill", "evidence_excerpt": "so the point goes downhill"},
        {"id": "fake", "label": "Invented", "evidence_excerpt": "I understand backpropagation"},
        {"id": "empty", "label": "Empty", "evidence_excerpt": ""},
    ])
    merged = tb.merge_with_model(rules, model, TEXT)
    assert "ok" in ids(merged) and "fake" not in ids(merged) and "empty" not in ids(merged)
    assert all(c["evidence_excerpt"] in TEXT for c in merged["correct_claims"])
    assert merged["method"] == "rules+model"


def test_merge_cannot_clear_misconceptions_or_contradictions_or_raise_trust(gd):
    rules = tb.evaluate(TEXT, gd)
    assert rules["remaining_misconceptions"] and rules["contradictions"]
    merged = tb.merge_with_model(rules, _model(TEXT), TEXT)
    assert merged["remaining_misconceptions"] == rules["remaining_misconceptions"]
    assert merged["contradictions"] == rules["contradictions"]
    assert merged["missing_ideas"] == rules["missing_ideas"]
    for key in ("coverage", "confidence", "uncertain", "suggested_next_action"):
        assert merged[key] == rules[key], key
    assert merged["counts_as_mastery"] is False


def test_merge_cannot_add_misconceptions_or_change_mastery(gd):
    clean = tb.evaluate(GD_FULL, gd)
    model = _model(GD_FULL, remaining_misconceptions=[{"code": "LR_MISUSE", "message": "x", "evidence_excerpt": GD_FULL[:20]}],
                   contradictions=[{"id": "z", "message": "z"}], counts_as_mastery=True, correct_claims=[])
    merged = tb.merge_with_model(clean, model, GD_FULL)
    assert merged["remaining_misconceptions"] == [] and merged["contradictions"] == []
    assert merged["counts_as_mastery"] is False


def test_merge_notes_are_limited_and_filtered(gd):
    rules = tb.evaluate(GD_FULL, gd)
    model = _model(GD_FULL, notes=["Clear wording.", "This is proven and certain.", 5, "x" * 500, "a", "b", "c", "d"])
    merged = tb.merge_with_model(rules, model, GD_FULL)
    added = [n for n in merged["notes"] if n not in rules["notes"]]
    assert "Clear wording." in added
    assert not any(BANNED.search(n) for n in merged["notes"])
    assert all(isinstance(n, str) and len(n) <= 200 for n in merged["notes"])
    assert len(added) <= 3 + 1  # at most three model notes plus the advisory marker


@pytest.mark.parametrize("bad", [None, [], "text", {"correct_claims": "nope"}, {"correct_claims": [None, 5, {"id": 1}]}])
def test_merge_ignores_malformed_model_output(gd, bad):
    rules = tb.evaluate(GD_FULL, gd)
    merged = tb.merge_with_model(rules, bad, GD_FULL)
    assert merged["correct_claims"] == rules["correct_claims"]
    assert merged["counts_as_mastery"] is False and merged["confidence"] == rules["confidence"]


def test_merge_does_not_mutate_the_rules_result(gd):
    rules = tb.evaluate(TEXT, gd)
    snapshot = copy.deepcopy(rules)
    tb.merge_with_model(rules, _model(TEXT), TEXT)
    assert rules == snapshot


def test_merge_drops_claims_whose_evidence_is_inside_a_detected_misconception(gd):
    rules = tb.evaluate(TEXT, gd)
    bad = rules["remaining_misconceptions"][0]["evidence_excerpt"]
    model = _model(TEXT, correct_claims=[{"id": "sneaky", "label": "Add is fine", "evidence_excerpt": bad}])
    assert "sneaky" not in ids(tb.merge_with_model(rules, model, TEXT))


def test_merge_claim_for_a_missing_rubric_idea_is_not_counted(gd):
    rules = tb.evaluate(TEXT, gd)
    missing = rules["missing_ideas"][0]["id"]
    model = _model(TEXT, correct_claims=[{"id": missing, "label": "x", "evidence_excerpt": "so the point goes downhill"}])
    merged = tb.merge_with_model(rules, model, TEXT)
    assert missing not in ids(merged)
    assert merged["missing_ideas"] == rules["missing_ideas"]
