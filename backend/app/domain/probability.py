"""Template problem `cond_prob_table`: P(A | B) from a 2x2 count table (second diagnostic family).

Pure functions with the same semantics as `problems.py`. All exact values use fractions.Fraction and are
rounded half-up to 3 decimals only for answers. Params are integers:
n_ab, n_a_nb, n_na_b, n_na_nb (cell counts), N (their sum) and ctx (index into CONTEXTS).
"""
from __future__ import annotations

import math
import random
from fractions import Fraction
from typing import Any, Iterable, Mapping, Optional

TEMPLATE = "cond_prob_table"
TOL = 0.0005
DONT_KNOW = "dont_know"
STEP_FIELDS = ("numerator", "denominator", "result")
SUBSKILLS = ("sample_space", "conditioning_direction", "arithmetic")
PROBE_TEMPLATES = ("reduced_space", "reverse_cond", "independence_gap", "ratio_arithmetic")
COUNT_KEYS = ("n_ab", "n_a_nb", "n_na_b", "n_na_nb")
TABLE_KEYS = (*COUNT_KEYS, "N")
PERSONAS = ("P_REVERSED", "P_SAMPLE_SPACE", "P_INDEPENDENCE", "P_REVERSED_RETAINS", "P_SAMPLE_SPACE_RETAINS",
            "P_DONT_KNOW", "P_OMIT_FIELD", "P_CONFLICT")

CONTEXTS = (
    {"context": "A school surveyed {N} students.", "unit": "students", "unit_one": "student",
     "A_name": "passed the quiz", "B_name": "used the practice app"},
    {"context": "A clinic reviewed {N} patients.", "unit": "patients", "unit_one": "patient",
     "A_name": "recovered within a week", "B_name": "followed the exercise plan"},
    {"context": "A city counted {N} commuters.", "unit": "commuters", "unit_one": "commuter",
     "A_name": "arrived on time", "B_name": "took the train"},
    {"context": "A shop checked {N} orders.", "unit": "orders", "unit_one": "order",
     "A_name": "was delivered late", "B_name": "was shipped from the north depot"},
    {"context": "A library asked {N} members.", "unit": "members", "unit_one": "member",
     "A_name": "borrowed a novel", "B_name": "joined the book club"},
    {"context": "A garden club planted {N} seeds.", "unit": "seeds", "unit_one": "seed",
     "A_name": "sprouted", "B_name": "received extra water"},
    {"context": "A league recorded {N} matches.", "unit": "matches", "unit_one": "match",
     "A_name": "was won by the home team", "B_name": "was played in the rain"},
    {"context": "A company reviewed {N} emails.", "unit": "emails", "unit_one": "email",
     "A_name": "was marked as spam", "B_name": "contained a link"},
)

DIAGNOSTIC_PROMPT = (
    "{context}\n\n{table}\n\n"
    "Event A: the {unit_one} {A_name}. Event B: the {unit_one} {B_name}.\n"
    "Compute P(A | B), the probability of A given B, as a decimal rounded to 3 places."
)


# ---- helpers --------------------------------------------------------------

def _num(value: Any) -> Optional[float]:
    if isinstance(value, bool) or value is None:
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _round3(fr: Fraction) -> float:
    sign = -1 if fr < 0 else 1  # half away from zero
    return sign * math.floor(abs(fr) * 1000 + Fraction(1, 2)) / 1000


def _close(a: float, exact: Fraction) -> bool:
    return abs(a - float(exact)) <= TOL + 1e-9


def _t(p: Mapping[str, Any]) -> dict[str, int]:
    ab, a_nb, na_b, na_nb = (int(p[k]) for k in COUNT_KEYS)
    return {"ab": ab, "a_nb": a_nb, "na_b": na_b, "na_nb": na_nb,
            "A": ab + a_nb, "B": ab + na_b, "notA": na_b + na_nb, "notB": a_nb + na_nb,
            "N": ab + a_nb + na_b + na_nb}


def _ratio(num: int, den: int) -> Fraction:
    return Fraction(num, den)


def _main_values(t: Mapping[str, int]) -> list[Fraction]:
    n = t["N"]
    pa, pb = _ratio(t["A"], n), _ratio(t["B"], n)
    return [_ratio(t["ab"], t["B"]), _ratio(t["ab"], t["A"]), _ratio(t["ab"], n), _ratio(t["ab"], t["notB"]),
            pa, pa * pb, pa + pb]


def _spread(values: Iterable[Fraction], gap: Fraction = Fraction(2, 100)) -> bool:
    vals = list(values)
    return all(abs(a - b) >= gap for i, a in enumerate(vals) for b in vals[i + 1:])


# ---- truth and classes ----------------------------------------------------

def truth(template: str, params: Mapping[str, Any]) -> float:
    """Ground-truth answer of the main item, a probe or a practice template."""
    if template == "ratio_arithmetic":
        return _round3(_ratio(int(params["a"]), int(params["a"]) + int(params["b"])))
    t = _t(params)
    if template == TEMPLATE:
        return _round3(_ratio(t["ab"], t["B"]))
    if template == "reduced_space":
        return float(t["B"])
    if template == "reverse_cond":
        return _round3(_ratio(t["ab"], t["A"]))
    if template == "independence_gap":
        return _round3(_ratio(t["A"] * t["B"], t["N"] ** 2) - _ratio(t["ab"], t["N"]))
    raise ValueError(f"unknown template: {template}")


def diagnostic_expected(params: Mapping[str, Any]) -> dict:
    """The correct step fields for the main item."""
    t = _t(params)
    return {"numerator": t["ab"], "denominator": t["B"], "result": truth(TEMPLATE, params)}


def answer_class(params: Mapping[str, Any], answer: Any) -> str:
    """correct, reversed, whole_sample, complement_sample, independence_product, exclusive_sum,
    ambiguous_wrong (fits more than one known error) or other_wrong."""
    a = _num(answer)
    if a is None:
        return "other_wrong"
    t = _t(params)
    n = t["N"]
    if _close(a, _ratio(t["ab"], t["B"])):
        return "correct"
    pa, pb = _ratio(t["A"], n), _ratio(t["B"], n)
    matches = []
    if _close(a, _ratio(t["ab"], t["A"])):
        matches.append("reversed")
    if _close(a, _ratio(t["ab"], n)):
        matches.append("whole_sample")
    if _close(a, _ratio(t["ab"], t["notB"])):
        matches.append("complement_sample")
    if _close(a, pa) or _close(a, pa * pb):
        matches.append("independence_product")
    if _close(a, pa + pb):
        matches.append("exclusive_sum")
    if not matches:
        return "other_wrong"
    return matches[0] if len(matches) == 1 else "ambiguous_wrong"


def classify_outcome(template: str, params: Mapping[str, Any], answer: Any, dont_know: bool = False) -> str:
    if template not in (TEMPLATE, *PROBE_TEMPLATES):
        raise ValueError(f"unknown template: {template}")
    if dont_know:
        return DONT_KNOW
    a = _num(answer)
    if a is None:
        return "other_wrong"
    if template == TEMPLATE:
        return answer_class(params, answer)
    if template == "ratio_arithmetic":
        return "correct" if _close(a, _ratio(int(params["a"]), int(params["a"]) + int(params["b"]))) else "other_wrong"
    t = _t(params)
    n = t["N"]
    if template == "reduced_space":
        for cls, value in (("correct", t["B"]), ("whole_group", n), ("complement_group", t["notB"])):
            if abs(a - value) <= 1e-6:
                return cls
        return "other_wrong"
    if template == "reverse_cond":  # P(B | A)
        for cls, value in (("correct", _ratio(t["ab"], t["A"])), ("reversed", _ratio(t["ab"], t["B"])),
                           ("whole_sample", _ratio(t["ab"], n)), ("complement_sample", _ratio(t["ab"], t["notA"])),
                           ("marginal", _ratio(t["B"], n))):
            if _close(a, value):
                return cls
        return "other_wrong"
    pa_pb = _ratio(t["A"] * t["B"], n * n)  # independence_gap: P(A) * P(B) - P(A and B)
    for cls, value in (("correct", pa_pb - _ratio(t["ab"], n)), ("zero", Fraction(0)), ("product_only", pa_pb)):
        if _close(a, value):
            return cls
    return "other_wrong"


# ---- claims ---------------------------------------------------------------

def _field(fields: Mapping[str, Any], name: str) -> Optional[float]:
    value = fields.get(name)
    return None if value == DONT_KNOW else _num(value)


def claim_pattern(params: Mapping[str, Any], fields: Mapping[str, Any]) -> Optional[str]:
    """Which claim-likelihood row applies to the student's step fields, or None when they are consistent."""
    t = _t(params)
    num, den, res = (_field(fields, k) for k in STEP_FIELDS)
    if num is not None and den is not None and num == t["A"] and den == t["N"]:
        return "marginal_counts"
    if num is not None and num != t["ab"]:
        return "counts_wrong"
    if den is not None and den != t["B"]:
        groups = [g for g in ("A", "N", "notB") if den == t[g]]
        if not groups:
            return "counts_wrong"
        if len(groups) > 1:
            return "denominator_ambiguous"
        return "denominator_event_a" if groups[0] == "A" else "denominator_other_group"
    if num is not None and den is not None and res is not None and not _close(res, _ratio(t["ab"], t["B"])):
        return "ratio_slip"
    return None


# ---- scoring --------------------------------------------------------------

def score_transfer(params: Mapping[str, Any], fields: Mapping[str, Any], conflicts: Iterable[str] = ()) -> dict:
    """Three sub-skills, each from its own fields, plus the verdict (same rules as problems.score_transfer).

    sample_space: needs the denominator; correct when it is |B| and a given numerator is |A and B|.
    conditioning_direction: correct for denominator |B|, incorrect for |A| (reversed); otherwise judged from the
    result (matches the reversed value: incorrect; matches the truth: correct), else not_scored.
    arithmetic: needs numerator, denominator and result; the result must equal the student's own ratio.
    """
    conflicts = set(conflicts)

    def get(name: str) -> Optional[float]:
        return None if name in conflicts else _field(fields, name)

    t = _t(params)
    num, den, res = get("numerator"), get("denominator"), get("result")
    skills = {s: "not_scored" for s in SUBSKILLS}
    if den is not None:
        ok = den == t["B"] and (num is None or num == t["ab"])
        skills["sample_space"] = "correct" if ok else "incorrect"
    if den is not None and den == t["B"]:
        skills["conditioning_direction"] = "correct"
    elif den is not None and den == t["A"]:
        skills["conditioning_direction"] = "incorrect"
    elif res is not None:
        if _close(res, _ratio(t["ab"], t["B"])):
            skills["conditioning_direction"] = "correct"
        elif _close(res, _ratio(t["ab"], t["A"])):
            skills["conditioning_direction"] = "incorrect"
    if num is not None and den is not None and res is not None and den != 0:
        skills["arithmetic"] = "correct" if _close(res, Fraction(num) / Fraction(den)) else "incorrect"
    values = set(skills.values())
    if values == {"correct"}:
        verdict = "shown"
    elif "incorrect" in values:
        verdict = "not_yet_shown"
    else:
        verdict = "incomplete"
    return {"subskills": skills, "verdict": verdict}


def verdict_is_correct(verdict: str) -> bool:
    """The BKT transfer observation is correct only for `shown`."""
    return verdict == "shown"


# ---- generators -----------------------------------------------------------

def shared_wrong_answer(params: Mapping[str, Any]) -> Optional[float]:
    """The one wrong answer that both the reversed-conditional and the wrong-sample-space errors give, or None.

    P(B | A) = n_ab / |A| and the complement-group error n_ab / |not B| are equal exactly when |A| = |not B|,
    i.e. n_ab = n_na_nb. The value is also None when that common answer happens to be the correct one.
    """
    t = _t(params)
    if t["A"] != t["notB"]:
        return None
    shared = _round3(_ratio(t["ab"], t["A"]))
    return None if _close(shared, _ratio(t["ab"], t["B"])) else shared


def _draw_table(rng: random.Random) -> dict[str, int]:
    counts = {k: rng.randint(2, 30) for k in COUNT_KEYS}
    return {**counts, "N": sum(counts.values()), "ctx": rng.randrange(len(CONTEXTS))}


def _table_ok(template: str, p: Mapping[str, int]) -> bool:
    t = _t(p)
    n = t["N"]
    if template in (TEMPLATE, "diagnostic"):
        return _spread(_main_values(t))
    if template == "reduced_space":
        return len({t["B"], n, t["notB"]}) == 3
    if template == "reverse_cond":
        return _spread([_ratio(t["ab"], t["A"]), _ratio(t["ab"], t["B"]), _ratio(t["ab"], n),
                        _ratio(t["ab"], t["notA"]), _ratio(t["B"], n)])
    if template == "independence_gap":
        pa_pb = _ratio(t["A"] * t["B"], n * n)
        gap = pa_pb - _ratio(t["ab"], n)
        return abs(gap) >= Fraction(1, 50) and _spread([gap, Fraction(0), pa_pb], Fraction(1, 50))
    raise ValueError(f"unknown template: {template}")


def _differs(params: Mapping[str, Any], earlier: Iterable[Mapping[str, Any]], keys: Iterable[str]) -> bool:
    return all(params[k] != e[k] for e in earlier for k in keys if k in params and k in e)


def _fresh_table(template: str, seed: int, earlier: Iterable[Mapping[str, Any]], attempts: int) -> dict[str, int]:
    earlier = list(earlier)
    rng = random.Random(seed)
    strict = max(1, attempts * 2 // 3)  # prefer a different context, then settle for different counts
    for i in range(attempts):
        p = _draw_table(rng)
        keys = (*TABLE_KEYS, "ctx") if i < strict else TABLE_KEYS
        if _table_ok(template, p) and _differs(p, earlier, keys):
            return p
    raise RuntimeError("could not draw fresh table parameters")


def make_diagnostic(seed: int, earlier: Iterable[Mapping[str, Any]], attempts: int = 3000) -> dict[str, int]:
    """Repeat-loop diagnostic: a table whose counts and context differ from every earlier item."""
    return _fresh_table(TEMPLATE, seed, earlier, attempts)


def make_transfer(seed: int, earlier: Iterable[Mapping[str, Any]], attempts: int = 3000) -> dict[str, int]:
    """Transfer item: a different table and context from every earlier item, all error classes distinguishable."""
    return _fresh_table(TEMPLATE, seed + 10_000, earlier, attempts)


def make_shared_wrong_table(seed: int, earlier: Iterable[Mapping[str, Any]], attempts: int = 3000) -> dict[str, int]:
    """Demo table where both scripted errors (reversed conditional, wrong sample space) give the same wrong answer.

    By construction n_ab = n_na_nb, so |A| = |not B|. All other answer classes stay at least 0.02 apart from
    that shared answer and from the correct one. Counts and context differ from every earlier table.
    """
    earlier = list(earlier)
    rng = random.Random(seed + 20_000)
    for i in range(attempts):
        k = rng.randint(2, 30)
        counts = {"n_ab": k, "n_a_nb": rng.randint(2, 30), "n_na_b": rng.randint(2, 30), "n_na_nb": k}
        p = {**counts, "N": sum(counts.values()), "ctx": rng.randrange(len(CONTEXTS))}
        values = [v for j, v in enumerate(_main_values(_t(p))) if j != 3]  # index 3 equals the reversed value
        keys = (*TABLE_KEYS, "ctx") if i < attempts * 2 // 3 else TABLE_KEYS
        if _spread(values) and shared_wrong_answer(p) is not None and _differs(p, earlier, keys):
            return p
    raise RuntimeError("could not draw a shared-wrong-answer table")


def make_probe_item(template: str, seed: int, earlier: Iterable[Mapping[str, Any]], attempts: int = 3000) -> dict:
    """Probe item whose shared parameters differ from every earlier item (deterministic for a seed)."""
    if template == "ratio_arithmetic":
        earlier = list(earlier)
        rng = random.Random(seed)
        for _ in range(attempts):
            params = {"a": rng.randint(2, 30), "b": rng.randint(2, 30)}
            if params["a"] != params["b"] and _differs(params, earlier, ("a", "b")):
                return {"template": template, "params": params, "truth": truth(template, params)}
        raise RuntimeError("could not draw fresh probe parameters")
    if template not in PROBE_TEMPLATES:
        raise ValueError(f"unknown probe template: {template}")
    params = _fresh_table(template, seed, earlier, attempts)
    return {"template": template, "params": params, "truth": truth(template, params)}


# ---- rendering ------------------------------------------------------------

class _Keep(dict):
    def __missing__(self, key):
        return "{" + key + "}"


def _table_text(t: Mapping[str, int], ctx: Mapping[str, str]) -> str:
    rows = [
        ["", "A", "not A", "Total"],
        ["B", t["ab"], t["na_b"], t["B"]],
        ["not B", t["a_nb"], t["na_nb"], t["a_nb"] + t["na_nb"]],
        ["Total", t["A"], t["notA"], t["N"]],
    ]
    cells = [[str(c) for c in r] for r in rows]
    widths = [max(len(r[i]) for r in cells) for i in range(4)]
    lines = [" | ".join(c.rjust(w) if i else c.ljust(w) for i, (c, w) in enumerate(zip(r, widths))) for r in cells]
    legend = f"A: {ctx['A_name']}. B: {ctx['B_name']}."
    return "\n".join(lines) + "\n" + legend


def render_prompt(prompt: str, params: Mapping[str, Any]) -> str:
    """Fill {placeholders}. Table params also provide context, table, unit, unit_one, A_name and B_name."""
    values: dict[str, Any] = dict(params)
    if all(k in params for k in COUNT_KEYS):
        t = _t(params)
        ctx = CONTEXTS[int(params.get("ctx", 0)) % len(CONTEXTS)]
        derived = {"context": ctx["context"].format(N=t["N"]), "unit": ctx["unit"], "unit_one": ctx["unit_one"],
                   "A_name": ctx["A_name"], "B_name": ctx["B_name"], "table": _table_text(t, ctx),
                   "A_total": t["A"], "B_total": t["B"], "notB_total": t["notB"]}
        values = {**derived, **values}
    return prompt.format_map(_Keep(values))


# ---- personas (demo, negative controls) -----------------------------------

def _answer_for(kind: str, p: Mapping[str, Any], mode: str) -> tuple[Any, dict]:
    """Answer and step fields of a persona. Only item params are used."""
    if kind == "ratio_arithmetic":
        return truth(kind, p), {}
    t = _t(p)
    n = t["N"]
    if kind == TEMPLATE:
        num, den = {"correct": (t["ab"], t["B"]), "reversed": (t["ab"], t["A"]),
                    "sample_space": (t["ab"], t["notB"]), "independence": (t["A"], n)}[mode]
        result = _round3(_ratio(num, den))
        return result, {"numerator": num, "denominator": den, "result": result}
    if kind == "reduced_space":
        return float({"sample_space": t["notB"]}.get(mode, t["B"])), {}
    if kind == "reverse_cond":  # P(B | A)
        value = {"correct": _ratio(t["ab"], t["A"]), "reversed": _ratio(t["ab"], t["B"]),
                 "sample_space": _ratio(t["ab"], t["notA"]), "independence": _ratio(t["B"], n)}[mode]
        return _round3(value), {}
    if kind == "independence_gap":
        return (0 if mode == "independence" else truth(kind, p)), {}
    raise ValueError(f"unknown item kind: {kind}")


def _response(answer, reasoning, confidence, fields, dont_know=False) -> dict:
    return {"answer": answer, "reasoning": reasoning, "confidence": confidence,
            "step_fields": fields, "dont_know": dont_know}


def persona_response(persona: str, phase: str, item: Mapping[str, Any]) -> dict:
    """Proposed response for an item. item = {"kind": template name, "params": {...}}."""
    if persona not in PERSONAS:
        raise ValueError(f"unknown persona: {persona}")
    if phase not in ("before", "after"):
        raise ValueError(f"unknown phase: {phase}")
    kind, p = item["kind"], item["params"]
    if kind not in (TEMPLATE, *PROBE_TEMPLATES):
        raise ValueError(f"unknown item kind: {kind}")
    if persona == "P_DONT_KNOW":
        fields = {k: DONT_KNOW for k in STEP_FIELDS} if kind == TEMPLATE else {}
        return _response(None, "I don't know.", 1, fields, True)
    retains = persona.endswith("_RETAINS")
    errs = phase == "before" or retains
    mode = "correct"
    if errs and persona.startswith("P_REVERSED"):
        mode = "reversed"
    elif errs and persona.startswith("P_SAMPLE_SPACE"):
        mode = "sample_space"
    elif errs and persona == "P_INDEPENDENCE":
        mode = "independence"
    answer, fields = _answer_for(kind, p, mode)
    reasoning = ""
    if kind == TEMPLATE:
        reasoning = (f"The favourable count is {fields['numerator']} out of {fields['denominator']}, "
                     f"so P(A | B) = {fields['result']:g}.")
        if persona == "P_OMIT_FIELD":
            fields = {"numerator": fields["numerator"], "denominator": fields["denominator"]}
            reasoning = f"I use {fields['numerator']} out of {fields['denominator']}."
        elif persona == "P_CONFLICT":
            reasoning = (f"The sample space has {_t(p)['A']} outcomes, so I divide "
                         f"{fields['numerator']} by {_t(p)['A']}.")
    return _response(answer, reasoning, 4 if kind == TEMPLATE else 3, fields)



