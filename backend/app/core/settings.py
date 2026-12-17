import logging
from typing import Annotated, Literal, Optional

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """Validated environment. Construction fails fast if ALLOWED_ORIGINS is missing or empty."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    llm_base_url: str = ""
    llm_api_key: SecretStr = SecretStr("")
    llm_model: str = ""
    llm_mode: Literal["auto", "model", "rules_only"] = "rules_only"
    llm_fallback_reason: Optional[str] = Field(default=None, exclude=True)
    allowed_origins: Annotated[list[str], NoDecode] = Field(...)
    max_model_calls_per_session: int = Field(60, ge=0)
    max_model_calls_per_day: int = Field(500, ge=0)
    session_ttl_hours: int = Field(24, ge=1)
    trusted_proxy_hops: int = Field(0, ge=0)
    # PDF worker limits. Render free has 512 MB in total, so one child with a 256 MB address-space cap.
    pdf_max_children: int = Field(1, ge=1, le=8)
    pdf_worker_memory_mb: int = Field(256, ge=64, le=2048)
    # File path for SQLite. Each unit of work opens its own connection, so ":memory:" is not usable;
    # tests pass a temp file path.
    database_path: str = "data/learndna.sqlite3"

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def _split_origins(cls, value):
        if isinstance(value, str):
            value = value.split(",")
        origins = [str(v).strip() for v in value if str(v).strip()]
        if not origins:
            raise ValueError("ALLOWED_ORIGINS must list at least one origin")
        if "*" in origins:
            raise ValueError("ALLOWED_ORIGINS must not contain '*'")
        return origins

    @model_validator(mode="after")
    def _model_mode_needs_provider_values(self):
        """Model mode needs LLM_BASE_URL, LLM_API_KEY and LLM_MODEL. Otherwise run rules-only and say why.
        Names only are logged, never values. No other provider variable is required."""
        if self.llm_mode == "rules_only":
            return self
        missing = [name for name, value in (("LLM_BASE_URL", self.llm_base_url),
                                            ("LLM_API_KEY", self.llm_api_key.get_secret_value()),
                                            ("LLM_MODEL", self.llm_model)) if not value.strip()]
        if missing:
            self.llm_fallback_reason = "missing " + ", ".join(missing)
            logging.getLogger("app.settings").warning(
                "LLM_MODE=%s but %s not set: running in rules_only mode (built-in, no model calls)",
                self.llm_mode, ", ".join(missing))
            self.llm_mode = "rules_only"
        return self
    def secret_values(self) -> list[str]:
        key = self.llm_api_key.get_secret_value()
        return [key] if key else []

