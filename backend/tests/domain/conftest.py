"""In-test catalog built from the numbers in design.md 7.1/7.2 (the JSON file is not read)."""
import pytest

CODES = ["DERIV_ERROR", "UPDATE_DIRECTION", "LR_MISUSE", "ARITHMETIC_SLIP", "OTHER"]


def row(*values):
    return dict(zip(CODES, values))


def make_catalog():
    dk = row(1.0, 1.0, 1.0, 1.0, 1.0)
    return {
        "id": "gradient_descent",
        "version": 1,
        "template": "gd_quadratic",
        "hypotheses": [
            {"code": c, "prior": p}
            for c, p in zip(CODES, [0.30, 0.30, 0.15, 0.15, 0.10])
        ],
        "answer_likelihoods": {
            "uphill": row(0.50, 0.50, 0.02, 0.05, 0.10),
            "no_lr": row(0.10, 0.10, 0.60, 0.10, 0.10),
            "other_wrong": row(0.20, 0.20, 0.20, 0.30, 0.40),
        },
        "claim_likelihoods": {
            "deriv_wrong": row(0.50, 0.15, 0.10, 0.10, 0.20),
            "deriv_right_add": row(0.10, 0.55, 0.10, 0.10, 0.15),
            "deriv_right_subtract_result_wrong": row(0.05, 0.05, 0.25, 0.50, 0.15),
        },
        "probes": [
            {"id": "P_DERIV", "template": "derivative_at", "outcomes": {
                "correct": row(0.05, 0.95, 0.90, 0.70, 0.40),
                "sign_flipped": row(0.65, 0.02, 0.03, 0.10, 0.10),
                "other_wrong": row(0.30, 0.03, 0.07, 0.20, 0.50),
                "dont_know": dict(dk)}},
            {"id": "P_DIRECTION", "template": "update_step", "outcomes": {
                "correct": row(0.90, 0.05, 0.60, 0.60, 0.35),
                "moved_uphill": row(0.03, 0.90, 0.05, 0.05, 0.15),
                "other_wrong": row(0.07, 0.05, 0.35, 0.35, 0.50),
                "dont_know": dict(dk)}},
            {"id": "P_LR", "template": "step_size", "outcomes": {
                "correct": row(0.80, 0.80, 0.10, 0.70, 0.40),
                "ignored_lr": row(0.10, 0.10, 0.80, 0.10, 0.20),
                "other_wrong": row(0.10, 0.10, 0.10, 0.20, 0.40),
                "dont_know": dict(dk)}},
            {"id": "P_ARITH", "template": "arithmetic", "outcomes": {
                "correct": row(0.90, 0.90, 0.90, 0.10, 0.50),
                "other_wrong": row(0.10, 0.10, 0.10, 0.90, 0.50),
                "dont_know": dict(dk)}},
        ],
    }


@pytest.fixture
def catalog():
    return make_catalog()


@pytest.fixture
def priors(catalog):
    return {h["code"]: h["prior"] for h in catalog["hypotheses"]}


@pytest.fixture
def probes(catalog):
    return catalog["probes"]


@pytest.fixture
def after_answer(priors, catalog):
    from app.domain import bayes
    return bayes.update(priors, catalog["answer_likelihoods"]["uphill"])


@pytest.fixture
def post_a(after_answer, catalog):
    from app.domain import bayes
    return bayes.update(after_answer, catalog["claim_likelihoods"]["deriv_wrong"])


@pytest.fixture
def post_b(after_answer, catalog):
    from app.domain import bayes
    return bayes.update(after_answer, catalog["claim_likelihoods"]["deriv_right_add"])
