"""Banned-word check for user-facing text (R9.3)."""
from __future__ import annotations

import re

BANNED = ("diagnosed", "proven", "certain", "guaranteed")
_PATTERN = re.compile(r"\b(" + "|".join(BANNED) + r")\b", re.IGNORECASE)


def find_banned(text: str) -> list[str]:
    """Banned whole words found in `text`, lower-cased, in order of appearance."""
    return [m.group(1).lower() for m in _PATTERN.finditer(text)]


def assert_clean(text: str) -> None:
    found = find_banned(text)
    if found:
        raise ValueError(f"banned wording: {', '.join(found)}")
