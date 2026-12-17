import os

os.environ.setdefault("ALLOWED_ORIGINS", "http://localhost:3000")  # app.main builds a module-level app
import tempfile
import uuid
from pathlib import Path

import pytest

from app.core.settings import Settings

SECRET = "sk-test-SECRET-value-12345"
_TMP = Path(tempfile.gettempdir())


def temp_db_path() -> str:
    return str(_TMP / f"learndna-test-{uuid.uuid4().hex}.sqlite3")


def make_settings(**overrides) -> Settings:
    values = {
        "allowed_origins": "http://localhost:3000",
        "llm_api_key": SECRET,
        "database_path": temp_db_path(),
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


@pytest.fixture
def settings() -> Settings:
    return make_settings()


