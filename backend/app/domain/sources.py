"""Source-reference checks. Pure functions, stdlib only."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterable, Mapping

MAX_QUOTE_CHARS = 240


@dataclass(frozen=True)
class Chunk:
    id: str
    page: int
    char_start: int
    char_end: int
    text: str


def normalize(text: str) -> str:
    """Collapse all whitespace runs to one space and casefold."""
    return " ".join(text.split()).casefold()


def verify_quote(quote: str, chunk_text: str) -> bool:
    """True when the normalized quote is a non-empty substring of the normalized chunk."""
    q = normalize(quote)
    return bool(q) and q in normalize(chunk_text)


def filter_refs(
    concept_refs: Iterable[Mapping[str, Any]], chunks: Iterable[Chunk]
) -> tuple[list[dict[str, Any]], bool]:
    """Keep only refs whose quote is verified inside the chunk they name.

    The page always comes from the stored chunk, never from the model.
    Returns (verified_refs, sourced).
    """
    by_id = {c.id: c for c in chunks}
    kept: list[dict[str, Any]] = []
    for ref in concept_refs:
        chunk = by_id.get(ref.get("chunk_id"))
        quote = ref.get("quote")
        if chunk is None or not isinstance(quote, str) or len(quote) > MAX_QUOTE_CHARS:
            continue
        if verify_quote(quote, chunk.text):
            kept.append({"chunk_id": chunk.id, "page": chunk.page, "quote": quote, "verified": True})
    return kept, bool(kept)
