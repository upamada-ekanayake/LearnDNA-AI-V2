"""Remediation: catalog micro-lessons plus assisted practice, with an optional model rewrite (design 9.1, R10).

Practice numbers always come from `problems.make_probe_item`, never from the model.
"""
from __future__ import annotations

import re
from typing import Any, Mapping, Optional, Sequence

from pydantic import Field

from app.ai.prompts import load_prompt
from app.ai.provider import ModelUnavailable, StructuredOutputError, TransportError
from app.ai.structured import StrictModel, StructuredClient
from app.domain.problems import make_probe_item, render_prompt
from app.domain.wording import find_banned

PURPOSE = "remediation"
PROMPT = "remediation.v1"
MAX_WORDS = 250
PRACTICE_COUNT = 3
_HTML = re.compile(r"</?[A-Za-z][^>]*>")


class _LessonOut(StrictModel):
    lesson_md: str = Field(max_length=2000)


def _codes(raw: Any, context: Mapping[str, Any]) -> list[str]:
    codes = [raw] if isinstance(raw, str) else list(raw)
    if not codes:
        raise ValueError("at least one hypothesis code is required")
    return codes[:2] if context.get("inconclusive") else codes[:1]


class CatalogRemediation:
    """Rules-only generator: lesson text and hints come from the catalog."""

    def generate(self, hypothesis_codes: Sequence[str], catalog: Mapping[str, Any],
                 context: Mapping[str, Any]) -> dict:
        codes = _codes(hypothesis_codes, context)
        lessons = catalog["lessons"]
        lesson_md = "\n\n".join(f"## {lessons[c]['title']}\n\n{lessons[c]['body_md']}" for c in codes)
        return {"origin": "catalog", "hypothesis_codes": codes, "lesson_md": lesson_md,
                "practice": self._practice(codes[0], catalog, context), "ai_generated": False}

    @staticmethod
    def _practice(code: str, catalog: Mapping[str, Any], context: Mapping[str, Any]) -> list[dict]:
        prompts = {p["template"]: p["prompt"] for p in catalog["probes"]}
        seed = int(context.get("seed", 0))
        used: list[Mapping[str, float]] = list(context.get("earlier_params", []))
        items = []
        for n, spec in enumerate(catalog["lessons"][code]["practice"][:PRACTICE_COUNT]):
            item = make_probe_item(spec["template"], seed + n, used)
            used.append(item["params"])
            items.append({"template": spec["template"], "params": item["params"],
                          "prompt_md": render_prompt(prompts[spec["template"]], item["params"]),
                          "hint": spec["hint"], "assisted": True, "independent": False})
        return items


_MATH_COMMANDS = {
    r"\cdot": "*", r"\times": "*", r"\div": "/", r"\left": "", r"\right": "", r"\,": " ", r"\ ": " ",
    r"\le": "<=", r"\ge": ">=", r"\neq": "!=", r"\pm": "+/-", r"\to": "->", r"\rightarrow": "->",
}


def plain_math(text: str) -> str:
    """Models often wrap formulas in LaTeX ($...$, \\(...\\)). The UI shows Markdown, so turn them
    into plain text: drop the delimiters, map a few common commands to symbols, and remove any
    leftover backslash command so no raw LaTeX reaches a student."""
    for command in sorted(_MATH_COMMANDS, key=len, reverse=True):
        text = text.replace(command, _MATH_COMMANDS[command])
    text = re.sub(r"\\(?:\(|\)|\[|\])", "", text)
    text = text.replace("$", "")
    text = re.sub(r"\\[a-zA-Z]+", "", text)
    return re.sub(r"[ \t]{2,}", " ", text)


class ModelRemediation:
    """Asks the model to reword the catalog lesson; falls back to the catalog on any problem."""

    def __init__(self, structured_client: StructuredClient,
                 fallback: Optional[CatalogRemediation] = None) -> None:
        self._client = structured_client
        self._fallback = fallback or CatalogRemediation()

    def generate(self, hypothesis_codes: Sequence[str], catalog: Mapping[str, Any],
                 context: Mapping[str, Any]) -> dict:
        base = self._fallback.generate(hypothesis_codes, catalog, context)
        codes = base["hypothesis_codes"]
        data = {"hypothesis_codes": ", ".join(codes), "catalog_lesson": base["lesson_md"]}
        try:
            out = self._client.call(_LessonOut, load_prompt(PROMPT), data, PURPOSE)
        except (ModelUnavailable, StructuredOutputError, TransportError):
            return base
        lesson = plain_math(out.lesson_md)
        if not self._acceptable(lesson, len(codes)):
            return base
        return {**base, "origin": "ai", "lesson_md": lesson.strip(), "ai_generated": True}

    @staticmethod
    def _acceptable(text: str, n_codes: int) -> bool:
        words = len(text.split())
        return (0 < words <= MAX_WORDS * n_codes and not find_banned(text)
                and not _HTML.search(text))
