"""Teach-back evaluation: deterministic, rules-only (stdlib). Never mastery evidence.

`evaluate(text, rubric, hypothesis_code)` matches the student's own words against the rubric of a family.
`merge_with_model` accepts a validated model dict as advisory only.
"""
from __future__ import annotations

import copy
import re
from typing import Any, Iterable, Mapping, Optional

MAX_CHARS = 4000
NOTE_MAX = 200
MAX_MODEL_NOTES = 3
COPY_RATIO = 0.60
SHINGLE = 4
_BANNED = re.compile(r"\b(diagnosed|proven|certain|guaranteed)\b", re.IGNORECASE)
_CHAR_MAP = str.maketrans({"\u2212": "-", "\u2013": "-", "\u2014": "-", "\u2010": "-", "\u2011": "-",
                           "\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"', "\u2254": ":"})
_NEGATIONS = {"not", "no", "never", "without", "cannot", "dont", "doesnt", "isnt", "arent", "wont", "shouldnt",
              "wouldnt", "didnt", "nor", "neither", "avoid", "stop"}
_NEG_PHRASES = ("instead of", "rather than", "wrong to", "mistake to", "incorrect to", "mistake is to",
                "it is false that", "unlike")
_CLAUSE_BREAK = re.compile(r"[,;:]|\bbut\b|\bhowever\b|\bso\b|\bthen\b")
_SENT_END = re.compile(r"[.!?\n]")
_WINDOW_WORDS = 6


# ---- text helpers ---------------------------------------------------------

def _clean(text: Any) -> str:
    if not isinstance(text, str):
        return ""
    return text[:MAX_CHARS]


def _norm(text: str) -> str:
    """Length-preserving normalisation so match offsets index the original text."""
    out = []
    for ch in text.translate(_CHAR_MAP):
        low = ch.lower()
        out.append(low if len(low) == 1 else ch)
    return "".join(out)


def _sentence_bounds(norm: str, start: int, end: int) -> tuple[int, int]:
    ends = [m.end() for m in _SENT_END.finditer(norm, 0, start)]
    left = ends[-1] if ends else 0
    m = _SENT_END.search(norm, end)
    right = m.end() if m else len(norm)
    return left, right


def _excerpt(text: str, norm: str, start: int, end: int) -> str:
    left, right = _sentence_bounds(norm, start, end)
    if right - left > 200:
        left, right = max(left, start - 80), min(right, end + 80)
    return text[left:right].strip()


def _negated(norm: str, start: int) -> bool:
    left, _ = _sentence_bounds(norm, start, start)
    before = norm[left:start]
    breaks = list(_CLAUSE_BREAK.finditer(before))
    if breaks:
        before = before[breaks[-1].end():]
    if any(phrase in before for phrase in _NEG_PHRASES):
        return True
    tokens = re.findall(r"[a-z']+", before)[-_WINDOW_WORDS:]
    for tok in tokens:
        plain = tok.replace("'", "")
        if plain in _NEGATIONS or plain.endswith("nt") and plain[:-2] in {"do", "does", "did", "is", "are", "was",
                                                                          "should", "would", "can", "could", "wo"}:
            return True
    return False


def _find(norm: str, patterns: Iterable[str]) -> list[tuple[int, int, bool]]:
    """Every match of any pattern as (start, end, negated)."""
    hits = []
    for pat in patterns:
        for m in re.finditer(pat, norm, re.IGNORECASE):
            if m.end() > m.start():
                hits.append((m.start(), m.end(), _negated(norm, m.start())))
    return sorted(hits)


def _first_live(hits: list[tuple[int, int, bool]]) -> Optional[tuple[int, int]]:
    for start, end, negated in hits:
        if not negated:
            return start, end
    return None


def _shingles(text: str) -> set[tuple[str, ...]]:
    words = re.findall(r"[a-z0-9']+", _norm(text))
    return {tuple(words[i:i + SHINGLE]) for i in range(max(0, len(words) - SHINGLE + 1))}


def _copied(text: str, references: Iterable[str]) -> bool:
    mine = _shingles(text)
    for ref in references or []:
        ref_sh = _shingles(ref)
        if ref_sh and len(ref_sh & mine) / len(ref_sh) > COPY_RATIO:
            return True
    return False


# ---- evaluation -----------------------------------------------------------

def evaluate(text: Any, rubric: Mapping[str, Any], hypothesis_code: Optional[str] = None) -> dict:
    """Rules-only teach-back feedback. Deterministic. `counts_as_mastery` is always False."""
    raw = _clean(text)
    norm = _norm(raw)
    notes: list[str] = []
    actions = rubric.get("next_actions", {})

    claims, missing = [], []
    covered_weight, total_weight = 0.0, 0.0
    for idea in rubric.get("essential_ideas", []):
        weight = float(idea.get("weight", 1.0))
        total_weight += weight
        hit = _first_live(_find(norm, idea["patterns"]))
        if hit:
            covered_weight += weight
            claims.append({"id": idea["id"], "label": idea["label"], "evidence_excerpt": _excerpt(raw, norm, *hit)})
        else:
            missing.append({"id": idea["id"], "label": idea["label"]})

    misconceptions = []
    for m in rubric.get("misconceptions", []):
        hit = _first_live(_find(norm, m["patterns"]))
        if hit:
            misconceptions.append({"code": m["code"], "message": m["message"],
                                   "evidence_excerpt": _excerpt(raw, norm, *hit)})

    contradictions = []
    for c in rubric.get("contradictions", []):
        if _first_live(_find(norm, c["patterns_a"])) and _first_live(_find(norm, c["patterns_b"])):
            contradictions.append({"id": c["id"], "message": c["message"]})

    recognised = len(claims) + len(misconceptions)
    short = len(raw.strip()) < int(rubric.get("min_length", 40))
    copied = _copied(raw, rubric.get("reference_texts", []))
    coverage = round(covered_weight / total_weight, 4) if total_weight else 0.0

    if short:
        notes.append("The explanation is too short to judge.")
    if recognised < 2:
        notes.append("Fewer than two ideas were recognised in the text.")
    if contradictions:
        notes.append("The explanation contains statements that disagree with each other.")
    if copied:
        notes.append("copied from the lesson")

    if short or recognised < 2 or contradictions or copied:
        confidence = "low"
    elif coverage >= 0.75 and recognised >= 3 and not misconceptions:
        confidence = "high"
    else:
        confidence = "medium"
    uncertain = confidence == "low"

    if contradictions:
        action = actions.get("_contradiction", "")
    elif misconceptions:
        action = actions.get(misconceptions[0]["code"], actions.get("_missing", ""))
    elif uncertain:
        action = actions.get("_uncertain", "")
    elif missing:
        action = actions.get(hypothesis_code, actions.get("_missing", "")) if hypothesis_code else actions.get("_missing", "")
    else:
        action = actions.get("_complete", "")

    return {"correct_claims": claims, "missing_ideas": missing, "remaining_misconceptions": misconceptions,
            "contradictions": contradictions, "suggested_next_action": action, "coverage": coverage,
            "confidence": confidence, "uncertain": uncertain, "counts_as_mastery": False, "notes": notes,
            "method": "rules"}


# ---- advisory model merge -------------------------------------------------

def _overlaps(a: str, b: str) -> bool:
    return bool(a) and bool(b) and (a in b or b in a)


def merge_with_model(rules_result: Mapping[str, Any], model_result: Any, text: Any) -> dict:
    """Add advisory claims and notes from a validated model dict, never changing rule findings.

    A model claim is added only if its evidence_excerpt is a verbatim substring of the student's text, its id is
    not a rubric idea the rules found missing, and it does not overlap a detected misconception. Misconceptions,
    contradictions, missing ideas, coverage, confidence, uncertainty and the next action are never changed.
    """
    merged = copy.deepcopy(dict(rules_result))
    merged["counts_as_mastery"] = False
    if not isinstance(model_result, Mapping):
        return merged
    raw = _clean(text)
    known = {c["id"] for c in merged["correct_claims"]} | {m["id"] for m in merged["missing_ideas"]}
    blocked = [m["evidence_excerpt"] for m in merged["remaining_misconceptions"]]
    added = 0
    claims = model_result.get("correct_claims")
    for claim in claims if isinstance(claims, list) else []:
        if not isinstance(claim, Mapping):
            continue
        cid, label, excerpt = claim.get("id"), claim.get("label"), claim.get("evidence_excerpt")
        if not all(isinstance(v, str) and v.strip() for v in (cid, label, excerpt)):
            continue
        if len(cid) > 60 or len(label) > 120 or _BANNED.search(label) or cid in known:
            continue
        if len(excerpt.strip()) < 8 or excerpt not in raw or any(_overlaps(excerpt, b) for b in blocked):
            continue
        merged["correct_claims"].append({"id": cid, "label": label, "evidence_excerpt": excerpt})
        known.add(cid)
        added += 1
    notes = model_result.get("notes")
    kept = 0
    for note in notes if isinstance(notes, list) else []:
        if kept >= MAX_MODEL_NOTES:
            break
        if isinstance(note, str) and 0 < len(note.strip()) <= NOTE_MAX and not _BANNED.search(note):
            merged["notes"].append(note.strip())
            kept += 1
    if added or kept:
        merged["notes"].append("Model suggestions are advisory and were not used for the rating.")
        merged["method"] = "rules+model"
    return merged


# ---- rubric helpers -------------------------------------------------------

def with_references(rubric: Mapping[str, Any], lesson_texts: Iterable[str]) -> dict:
    """Copy of the rubric with the catalog lesson bodies attached as reference_texts (copy detection)."""
    out = copy.deepcopy(dict(rubric))
    out["reference_texts"] = [t for t in lesson_texts if isinstance(t, str) and t.strip()]
    return out