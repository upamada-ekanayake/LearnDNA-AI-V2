"""User-facing text for job error codes. Pure data, no I/O."""
from __future__ import annotations
from typing import Optional

_MESSAGES = {
    "extraction_too_few_concepts": (
        "We could not find enough distinct concepts in this text to build a reliable graph. "
        "Try a longer text, upload a PDF, or use the sample material."
    ),
}


def message_for(error_code: Optional[str]) -> Optional[str]:
    return _MESSAGES.get(error_code) if error_code else None
