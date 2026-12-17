"""Importing app.main must not touch the shared database; the interrupted-job sweep runs at server startup only."""
import os
import subprocess
import sys
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app
from app.repositories.jobs import JobRepository
from app.repositories.sessions import SessionRepository
from tests.conftest import make_settings

BACKEND = Path(__file__).resolve().parents[1]


def test_importing_main_does_not_build_an_app_or_create_a_database(tmp_path):
    db = tmp_path / "import-only.sqlite3"
    code = (
        "import app.main as m\n"
        "assert 'app' not in vars(m), 'app was built at import time'\n"
        "print('ok')\n"
    )
    env = {**os.environ, "ALLOWED_ORIGINS": "http://localhost:3000", "DATABASE_PATH": str(db)}
    out = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, env=env, capture_output=True, text=True)
    assert out.returncode == 0, out.stderr[-500:]
    assert not db.exists()


def test_module_attribute_app_resolves_for_uvicorn(tmp_path):
    code = (
        "import app.main as m\n"
        "a = m.app\n"
        "assert a is m.app\n"
        "print(type(a).__name__)\n"
    )
    env = {**os.environ, "ALLOWED_ORIGINS": "http://localhost:3000", "DATABASE_PATH": str(tmp_path / "a.sqlite3")}
    out = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, env=env, capture_output=True, text=True)
    assert out.returncode == 0, out.stderr[-500:]
    assert out.stdout.strip() == "FastAPI"


def _db_with_running_job():
    settings = make_settings()
    from app.repositories.db import migrate
    migrate(settings.database_path)
    sid, _ = SessionRepository(settings.database_path).create("rules_only")
    jobs = JobRepository(settings.database_path)
    return settings, jobs, jobs.create(sid, status="running")


def test_create_app_leaves_running_jobs_alone():
    settings, jobs, running = _db_with_running_job()
    create_app(settings)
    assert jobs.get(running)["status"] == "running"


def test_server_startup_marks_running_jobs_interrupted():
    settings, jobs, running = _db_with_running_job()
    with TestClient(create_app(settings)):
        pass
    job = jobs.get(running)
    assert (job["status"], job["error_code"]) == ("failed", "interrupted")
