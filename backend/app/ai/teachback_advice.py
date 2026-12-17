"""Model advice for teach-back feedback. Advisory only: the result goes through `domain.teachback.merge_with_model`,
which never lets it change a rule finding. Any model problem returns None and the caller keeps the rules result.
The learner's text is sent inside a random delimiter and is never logged here.
"""
from __future__ import annotations
from typing import Any, Mapping, Optional, Sequence
from pydantic import Field
from app.ai.prompts import load_prompt
from app.ai.provider import ModelUnavailable, StructuredOutputError, TransportError
from app.ai.structured import StrictModel, StructuredClient
PURPOSE = "teachback"
PROMPT = "teachback.v1"
MAX_ITEMS = 6
class _Claim(StrictModel):
    id: str = Field(max_length=60)
    label: str = Field(max_length=120)
    evidence_excerpt: str = Field(max_length=300)
class _Missing(StrictModel):
    id: str = Field(max_length=60)
    label: str = Field(max_length=120)
class _Misconception(StrictModel):
    code: str = Field(max_length=60)
    message: str = Field(max_length=300)
    evidence_excerpt: str = Field(max_length=300)
class _Contradiction(StrictModel):
    id: str = Field(max_length=60)
    message: str = Field(max_length=300)
class TeachbackAdvice(StrictModel):
    """Mirrors the feedback keys the model may comment on. Only claims and notes are ever used."""
    correct_claims: list[_Claim] = Field(default_factory=list, max_length=MAX_ITEMS)
    missing_ideas: list[_Missing] = Field(default_factory=list, max_length=MAX_ITEMS)
    remaining_misconceptions: list[_Misconception] = Field(default_factory=list, max_length=MAX_ITEMS)
    contradictions: list[_Contradiction] = Field(default_factory=list, max_length=MAX_ITEMS)
    suggested_next_action: str = Field(default="", max_length=300)
    notes: list[str] = Field(default_factory=list, max_length=MAX_ITEMS)
def _verbatim(items: list[dict[str, Any]], text: str) -> list[dict[str, Any]]:
    """Keep only items whose evidence excerpt is a word-for-word part of the learner's text."""
    return [i for i in items if i["evidence_excerpt"].strip() and i["evidence_excerpt"] in text]
def advise(client: StructuredClient, text: str, ideas: Sequence[Mapping[str, Any]]) -> Optional[dict[str, Any]]:
    """Validated advice as a plain dict, or None on any model failure, cap or invalid output."""
    listing = "\n".join(f"{i['id']}: {i['label']}" for i in ideas)
    try:
        out = client.call(TeachbackAdvice, load_prompt(PROMPT), {"student_text": text, "rubric_ideas": listing},
                          PURPOSE)
    except (ModelUnavailable, StructuredOutputError, TransportError):
        return None
    data = out.model_dump()
    data["correct_claims"] = _verbatim(data["correct_claims"], text)
    data["remaining_misconceptions"] = _verbatim(data["remaining_misconceptions"], text)
    return data
