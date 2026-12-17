import logging

import pytest

from app.core.settings import Settings

ORIGIN = "http://localhost:3000"
GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai"


def make(**kw) -> Settings:
    return Settings(_env_file=None, allowed_origins=ORIGIN, **kw)


def test_model_mode_with_all_three_values_stays_model():
    s = make(llm_mode="model", llm_base_url=GEMINI, llm_api_key="k", llm_model="gemini-x")
    assert s.llm_mode == "model" and s.llm_fallback_reason is None


@pytest.mark.parametrize("missing", ["llm_base_url", "llm_api_key", "llm_model"])
def test_model_mode_missing_a_value_falls_back_to_rules_only(missing, caplog):
    values = {"llm_base_url": GEMINI, "llm_api_key": "super-secret-key", "llm_model": "m"}
    values.pop(missing)
    with caplog.at_level(logging.WARNING, logger="app.settings"):
        s = make(llm_mode="model", **values)
    assert s.llm_mode == "rules_only"
    assert missing.upper() in s.llm_fallback_reason
    text = " ".join(r.getMessage() for r in caplog.records)
    assert "rules_only" in text and missing.upper() in text
    assert "super-secret-key" not in text


def test_rules_only_needs_no_provider_values():
    s = make(llm_mode="rules_only")
    assert s.llm_mode == "rules_only" and s.llm_fallback_reason is None


def test_no_freellmapi_variable_is_required_or_read():
    s = make(llm_mode="model", llm_base_url=GEMINI, llm_api_key="k", llm_model="m",
             freellmapi_key="ignored")
    assert s.llm_mode == "model"
    assert not any("freellm" in name.lower() for name in Settings.model_fields)


def test_auto_with_missing_values_falls_back():
    s = make(llm_mode="auto", llm_base_url=GEMINI)
    assert s.llm_mode == "rules_only" and s.llm_fallback_reason
