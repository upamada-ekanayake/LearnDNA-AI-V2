"""Prompt files must not ask the model to present estimates as certain or calibrated (phase 07 audit)."""
import re

import pytest

from app.ai.prompts import PROMPT_DIR

PROMPTS = sorted(PROMPT_DIR.glob("*.md"))
# Phrases that would present a hypothesis as a settled cause or a percentage as measured confidence.
OVERCLAIMS = re.compile(
    r"root[ -]?cause|calibrated|exact cause|true cause|identif(?:y|ies) the cause|confidence level", re.IGNORECASE)


def test_prompt_directory_is_not_empty():
    assert len(PROMPTS) >= 4


@pytest.mark.parametrize("path", PROMPTS, ids=lambda p: p.name)
def test_prompt_has_no_certainty_overclaims(path):
    assert OVERCLAIMS.findall(path.read_text(encoding="utf-8")) == []


def test_remediation_prompt_asks_for_hedged_cause():
    text = (PROMPT_DIR / "remediation.v1.md").read_text(encoding="utf-8")
    assert "rough estimate" in text and '"may"' in text and "do not state it as a fact" in text
