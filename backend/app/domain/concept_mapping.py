"""Map an extracted concept to a diagnosis catalog family with deterministic, explainable rules.

Pure functions, stdlib only. No model is called. A model suggestion may be passed as `advisory_suggestions`;
it can add reasons or lower the confidence, but it can never raise a status or create a candidate.
Evidence is the concept's own source refs, copied verbatim, and only the refs that contain matched terms.
"""
from __future__ import annotations

import re
from typing import Any, Iterable, Mapping, Optional, Sequence

SUPPORTED, AMBIGUOUS, UNSUPPORTED = "supported", "ambiguous", "unsupported"
FLOOR = 0.25  # below this a family is not a candidate at all
ADVISORY_PENALTY = 0.1
CONTEXT_STEP = 0.1
MAX_CONTEXT_BONUS = 4
DEFAULT_THRESHOLD = 0.7
DEFAULT_MARGIN = 0.15
_CAP_GAP = 0.01  # a capped confidence stays just under the supported threshold

_CHAR_MAP = {
    "\u2212": "-", "\u2013": "-", "\u2014": "-", "\u2010": "-", "\u2011": "-",
    "\u03b1": " alpha ", "\u03b7": " eta ", "\u03b8": " theta ",
    "\u2207": " grad ", "\u2254": ":=",
}


def _light(text: Any) -> str:
    """Casefold, map unicode minus and greek letters to ascii words, collapse whitespace. Keeps punctuation."""
    out = str(text or "").casefold()
    for src, dst in _CHAR_MAP.items():
        out = out.replace(src, dst)
    return re.sub(r"\s+", " ", out).strip()


def normalize(text: Any) -> str:
    """Words only: light normalisation, then every non-alphanumeric run becomes one space."""
    return re.sub(r"[^0-9a-z]+", " ", _light(text)).strip()


def _padded(text: str) -> str:
    return f" {text} "


def _has(padded_text: str, term_norm: str) -> bool:
    return bool(term_norm) and f" {term_norm} " in padded_text


def _terms(values: Iterable[Any]) -> list[str]:
    seen: dict[str, None] = {}
    for v in values or []:
        n = normalize(v)
        if n:
            seen[n] = None
    return list(seen)


def _remove(padded_text: str, terms: Sequence[str]) -> str:
    for t in terms:
        padded_text = padded_text.replace(f" {t} ", " ")
    return padded_text


def _patterns(rule: Mapping[str, Any]) -> list["re.Pattern[str]"]:
    out = []
    for raw in rule.get("formula_patterns", []) or []:
        try:
            out.append(re.compile(str(raw), re.IGNORECASE))
        except re.error:
            continue
    return out


def _score_family(catalog_id: str, rule: Mapping[str, Any], parts: Mapping[str, Any]) -> dict[str, Any]:
    """Score one family for one concept. `parts` holds the normalised name, definition and quote texts."""
    excludes = _terms(rule.get("exclude_terms"))
    name = _remove(parts["name"], excludes)
    definition = _remove(parts["definition"], excludes)
    quotes = _remove(parts["quotes"], excludes)
    aliases = _terms(rule.get("aliases"))
    strong = _terms(rule.get("strong_aliases"))
    all_aliases = list(dict.fromkeys(aliases + strong))
    reasons: list[str] = []

    excluded = [t for t in excludes if _has(parts["name"], t) or _has(parts["definition"], t)]
    base, matched = 0.0, []
    s_name = [t for t in strong if _has(name, t)]
    a_name = [t for t in all_aliases if _has(name, t)]
    s_def = [t for t in strong if _has(definition, t)]
    a_def = [t for t in all_aliases if _has(definition, t)]
    s_quo = [t for t in strong if _has(quotes, t)]
    a_quo = [t for t in all_aliases if _has(quotes, t)]
    for found, score, where in (
        (s_name, 0.6, "strong alias in the concept name"), (a_name, 0.45, "alias in the concept name"),
        (s_def, 0.4, "strong alias in the definition"), (a_def, 0.3, "alias in the definition"),
        (s_quo, 0.25, "strong alias in a source quote"), (a_quo, 0.2, "alias in a source quote"),
    ):
        if found:
            if score > base:
                base = score
                reasons.append(f"{where}: {found[0]}")
            matched += found

    variants = [t for t in _terms(rule.get("variant_terms")) if _has(name, t) or _has(definition, t)]
    haystack = _padded(" ".join((name.strip(), definition.strip(), quotes.strip())))
    context = [t for t in _terms(rule.get("context_terms")) if _has(haystack, t)]
    matched += context + variants
    formula_hits = []
    light_all = " ".join((parts["light_name"], parts["light_definition"], parts["light_quotes"]))
    for pat in _patterns(rule):
        if pat.search(light_all):
            formula_hits.append(pat.pattern)
    context_count = len(context) + len(formula_hits)
    min_ctx = int(rule.get("min_context_terms", 2))
    threshold = float(rule.get("supported_threshold", DEFAULT_THRESHOLD))

    confidence = 0.0
    if base > 0:
        confidence = base + CONTEXT_STEP * min(context_count, MAX_CONTEXT_BONUS)
        if formula_hits:
            reasons.append("formula pattern matched")
        reasons.append(f"{context_count} context signal(s), {min_ctx} needed")
    status = UNSUPPORTED
    if excluded:
        reasons.append(f"excluded term present: {excluded[0]}")
        confidence = min(confidence, FLOOR - _CAP_GAP)
    elif confidence >= FLOOR:
        status = SUPPORTED if confidence >= threshold else AMBIGUOUS
        if context_count < min_ctx:
            status = AMBIGUOUS
            confidence = min(confidence, threshold - _CAP_GAP)
            reasons.append("not enough mathematical context to validate the match")
        if variants:
            status = AMBIGUOUS
            confidence = min(confidence, threshold - _CAP_GAP)
            reasons.append(f"variant of the supported concept: {variants[0]}")
    return {
        "catalog_id": catalog_id, "status": status, "confidence": round(max(0.0, min(1.0, confidence)), 4),
        "canonical_concept_id": rule.get("canonical_concept_id"), "reasons": reasons,
        "matched": list(dict.fromkeys(matched)), "patterns": formula_hits,
        "threshold": threshold, "margin": float(rule.get("ambiguous_margin", DEFAULT_MARGIN)),
        "excluded": bool(excluded),
    }


def _evidence(refs: Sequence[Mapping[str, Any]], scored: Sequence[Mapping[str, Any]],
              rules: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Refs of the concept that contain a matched term or formula. Quotes are copied unchanged."""
    families = rules.get("families", {})
    terms: list[str] = []
    patterns: list["re.Pattern[str]"] = []
    for s in scored:
        terms += [t for t in s["matched"]]
        patterns += _patterns(families.get(s["catalog_id"], {}))
    out = []
    for ref in refs or []:
        quote = ref.get("quote")
        if not isinstance(quote, str) or not quote:
            continue
        padded, light = _padded(normalize(quote)), _light(quote)
        if any(_has(padded, t) for t in terms) or any(p.search(light) for p in patterns):
            out.append({"page": ref.get("page"), "quote": quote})
    return out


def _advisory(mapping: dict[str, Any], suggestions: Optional[Sequence[Mapping[str, Any]]],
              threshold: float) -> None:
    """Advisory suggestions add reasons or lower confidence. They never raise a status."""
    if not suggestions or mapping["status"] == UNSUPPORTED:
        return
    mine = {c["catalog_id"] for c in mapping["candidates"]}
    for s in suggestions:
        suggested = s.get("catalog_id") if isinstance(s, Mapping) else None
        if suggested in mine and (mapping["catalog_id"] in (None, suggested)):
            mapping["reasons"].append(f"advisory: the model also suggested {suggested}")
            continue
        mapping["reasons"].append(f"advisory: the model suggested {suggested!r}, which the rules do not support")
        mapping["confidence"] = round(max(0.0, mapping["confidence"] - ADVISORY_PENALTY), 4)
        if mapping["status"] == SUPPORTED and mapping["confidence"] < threshold:
            mapping["status"] = AMBIGUOUS


def map_concept(concept: Mapping[str, Any], rules: Mapping[str, Any],
                advisory_suggestions: Optional[Sequence[Mapping[str, Any]]] = None) -> dict[str, Any]:
    """Return {status, catalog_id, canonical_concept_id, confidence, candidates, evidence, reasons, concept_id}."""
    refs = list(concept.get("source_refs") or [])
    quotes = " ".join(str(r.get("quote", "")) for r in refs)
    parts = {
        "name": _padded(normalize(concept.get("name"))),
        "definition": _padded(normalize(concept.get("definition"))),
        "quotes": _padded(normalize(quotes)),
        "light_name": _light(concept.get("name")),
        "light_definition": _light(concept.get("definition")),
        "light_quotes": _light(quotes),
    }
    families = (rules or {}).get("families") or {}
    scored = [_score_family(cid, rule, parts) for cid, rule in sorted(families.items())]
    cands = sorted((s for s in scored if s["status"] != UNSUPPORTED),
                   key=lambda s: (-s["confidence"], s["catalog_id"]))
    out: dict[str, Any] = {
        "concept_id": concept.get("id"), "status": UNSUPPORTED, "catalog_id": None,
        "canonical_concept_id": None, "confidence": 0.0, "candidates": [], "evidence": [], "reasons": [],
    }
    if not cands:
        best = max(scored, key=lambda s: (s["confidence"], s["catalog_id"]), default=None)
        out["confidence"] = best["confidence"] if best else 0.0
        out["reasons"] = list(best["reasons"]) if best and best["excluded"] else ["no catalog family matches"]
        return out
    top = cands[0]
    out["candidates"] = [{"catalog_id": c["catalog_id"], "confidence": c["confidence"]} for c in cands]
    out["confidence"] = top["confidence"]
    out["reasons"] = list(top["reasons"])
    tied = [c for c in cands[1:] if top["confidence"] - c["confidence"] <= top["margin"]]
    if tied:
        out["status"] = AMBIGUOUS
        out["reasons"].append("more than one catalog family fits: " + ", ".join(
            c["catalog_id"] for c in [top] + tied))
        out["evidence"] = _evidence(refs, [top] + tied, rules)
        out["confidence"] = min(top["confidence"], top["threshold"] - _CAP_GAP)
    else:
        out["status"] = top["status"]
        out["catalog_id"] = top["catalog_id"]
        out["canonical_concept_id"] = top["canonical_concept_id"]
        out["evidence"] = _evidence(refs, [top], rules)
    _advisory(out, advisory_suggestions, top["threshold"])
    return out


def map_all(concepts: Iterable[Mapping[str, Any]], rules: Mapping[str, Any],
            advisory: Optional[Mapping[str, Sequence[Mapping[str, Any]]]] = None) -> list[dict[str, Any]]:
    """One mapping per concept, in input order. `advisory` maps concept id to suggestions."""
    return [map_concept(c, rules, (advisory or {}).get(c.get("id"))) for c in concepts]
