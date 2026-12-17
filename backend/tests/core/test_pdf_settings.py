import pytest
from pydantic import ValidationError

from app.core.settings import Settings
from app.services import pdf_worker
from app.services.pdf_worker import MB, configure_default_worker, worker_config_from_settings
from tests.conftest import make_settings


def test_pdf_settings_defaults():
    s = make_settings()
    assert s.pdf_max_children == 1
    assert s.pdf_worker_memory_mb == 256


def test_pdf_settings_read_from_environment(monkeypatch):
    monkeypatch.setenv("PDF_MAX_CHILDREN", "2")
    monkeypatch.setenv("PDF_WORKER_MEMORY_MB", "384")
    s = Settings(_env_file=None, allowed_origins="http://localhost:3000")
    assert (s.pdf_max_children, s.pdf_worker_memory_mb) == (2, 384)


@pytest.mark.parametrize("name,value", [("pdf_max_children", 0), ("pdf_worker_memory_mb", 32)])
def test_pdf_settings_reject_unusable_values(name, value):
    with pytest.raises(ValidationError):
        make_settings(**{name: value})


def test_worker_config_uses_settings():
    cfg = worker_config_from_settings(make_settings(pdf_max_children=1, pdf_worker_memory_mb=200))
    assert cfg.max_children == 1
    assert cfg.memory_bytes == 200 * MB


def test_configure_default_worker_applies_limits():
    try:
        configure_default_worker(worker_config_from_settings(make_settings(pdf_max_children=1, pdf_worker_memory_mb=128)))
        w = pdf_worker.default_worker()
        assert w.config.memory_bytes == 128 * MB
        assert w._sem.acquire(blocking=False)
        assert w._sem.acquire(blocking=False) is False
        w._sem.release()
    finally:
        configure_default_worker(None)
