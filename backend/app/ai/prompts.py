"""Prompt file loader. Prompts use a {{DELIMITER}} placeholder, never a fixed tag."""
from __future__ import annotations

from pathlib import Path

PROMPT_DIR = Path(__file__).parent / "prompts"
PLACEHOLDER = "{{DELIMITER}}"


def load_prompt(name: str) -> str:
    if not name.replace("_", "").replace(".", "").isalnum():
        raise ValueError("invalid prompt name")
    return (PROMPT_DIR / f"{name}.md").read_text(encoding="utf-8")
