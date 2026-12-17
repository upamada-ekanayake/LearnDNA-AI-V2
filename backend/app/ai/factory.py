"""Build the provider from settings."""
from __future__ import annotations

from app.ai.fake import RulesOnlyProvider
from app.ai.openai_compatible import OpenAICompatibleProvider
from app.ai.provider import LLMProvider
from app.core.settings import Settings


def build_provider(settings: Settings) -> LLMProvider:
    if settings.llm_mode == "rules_only" or not settings.llm_base_url or not settings.llm_model:
        return RulesOnlyProvider()
    return OpenAICompatibleProvider(settings.llm_base_url, settings.llm_api_key, settings.llm_model)
