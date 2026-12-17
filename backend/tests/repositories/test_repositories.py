import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import uuid
import threading
from pathlib import Path

import pytest

from app.domain.flow import State
from app.repositories.catalog import CatalogError, load_catalogs
from app.repositories.db import connect, migrate
from app.repositories.instruction_events import InstructionEventRepository
from app.repositories.jobs import JobRepository
from app.repositories.sessions import SessionRepository, hash_token
from app.repositories.usage import SqliteUsageReserver
from app.services.ports import UsageReserver
from tests.conftest import temp_db_path

CATALOG_SRC = Path(__file__).resolve().parents[2] / "app" / "domain" / "catalog"
BACKEND = Path(__file__).resolve().parents[2]


@pytest.fixture
def tmp_path():
    # pytest's own tmp_path directory is not writable in the sandbox, so use a private temp dir.
    d = Path(tempfile.gettempdir()) / f"learndna-{uuid.uuid4().hex}"
    d.mkdir()
    yield d
    shutil.rmtree(d, ignore_errors=True)


@pytest.fixture
def db() -> str:
    path = temp_db_path()
    migrate(path)
    return path


def usage(db_path, scope):
    c = connect(db_path)
    try:
        row = c.execute("SELECT count FROM model_usage WHERE scope = ?", (scope,)).fetchone()
        return row["count"] if row else 0
    finally:
        c.close()


def count(db_path, table):
    c = connect(db_path)
    try:
        return c.execute(f"SELECT COUNT(*) AS n FROM {table}").fetchone()["n"]
    finally:
        c.close()


# ---- sessions ----

def test_token_is_stored_hashed_and_resolves(db):
    repo = SessionRepository(db)
    sid, token = repo.create("rules_only")
    c = connect(db)
    stored = c.execute("SELECT token_hash FROM sessions WHERE id = ?", (sid,)).fetchone()[0]
    c.close()
    assert stored == hash_token(token) and token not in stored
    assert repo.get_by_token(token).id == sid
    assert repo.get_by_token(token + "x") is None


def test_expired_session_token_is_rejected(db):
    now = [1000.0]
    repo = SessionRepository(db, ttl_hours=1, clock=lambda: now[0])
    _, token = repo.create("rules_only")
    now[0] += 3601
    assert repo.get_by_token(token) is None


def test_delete_removes_all_rows_and_usage(db):
    repo = SessionRepository(db)
    sid, _ = repo.create("model")
    jobs = JobRepository(db)
    jobs.create(sid)
    InstructionEventRepository(db).record(sid, "c1", "teaching_viewed", 0)
    c = connect(db)
    c.execute("INSERT INTO chunks VALUES (?,?,?,?,?,?)", (sid, "c1", 1, 0, 1, "t"))
    c.execute("INSERT INTO concepts VALUES (?,?,?,?,?,?,?,?,?)", (sid, "k", "n", "d", "[]", "[]", 0, "sample", 0))
    c.execute("INSERT INTO learner_concept_state(session_id, concept_id, mastery) VALUES (?,?,0.5)", (sid, "k"))
    c.execute("INSERT INTO model_usage VALUES (?, 3)", (f"session:{sid}",))
    c.commit()
    c.close()
    assert repo.delete(sid) is True
    for table in ("sessions", "chunks", "concepts", "learner_concept_state", "jobs", "instruction_events"):
        assert count(db, table) == 0, table
    assert usage(db, f"session:{sid}") == 0


def test_purge_removes_expired_sessions_and_old_day_rows(db):
    now = [10 * 86400.0]
    repo = SessionRepository(db, ttl_hours=1, clock=lambda: now[0])
    old, _ = repo.create("rules_only")
    now[0] += 7200
    fresh, _ = repo.create("rules_only")
    today = "1970-01-11"
    c = connect(db)
    c.executemany("INSERT INTO model_usage VALUES (?, 1)", [
        (f"session:{old}",), ("day:1970-01-01",), ("day:1970-01-09",), (f"day:{today}",)])
    c.commit()
    c.close()
    assert repo.purge_expired() == 1
    assert repo.get(old) is None and repo.get(fresh) is not None
    c = connect(db)
    scopes = {r[0] for r in c.execute("SELECT scope FROM model_usage")}
    c.close()
    assert scopes == {"day:1970-01-09", f"day:{today}"}


def test_concurrent_writes_do_not_raise(db):
    repo = SessionRepository(db)
    errors = []

    def work():
        try:
            sid, _ = repo.create("rules_only")
            repo.set_state(sid, "GRAPH_READY")
            repo.touch(sid)
        except Exception as exc:
            errors.append(exc)

    threads = [threading.Thread(target=work) for _ in range(20)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert errors == [] and count(db, "sessions") == 20


# ---- jobs ----

def test_stale_running_job_marked_failed(db):
    sid, _ = SessionRepository(db).create("rules_only")
    jobs = JobRepository(db)
    running = jobs.create(sid, status="running")
    done = jobs.create(sid, status="done")
    assert jobs.mark_stale_running_failed() == 1
    assert jobs.get(running)["status"] == "failed" and jobs.get(running)["error_code"] == "interrupted"
    assert jobs.get(done)["status"] == "done"


def test_job_update_and_unknown_field(db):
    sid, _ = SessionRepository(db).create("rules_only")
    jobs = JobRepository(db)
    j = jobs.create(sid)
    jobs.update(j, status="running", stage="extracting", progress=0.4, fallback_used=True)
    got = jobs.get(j)
    assert (got["status"], got["stage"], got["progress"], got["fallback_used"]) == ("running", "extracting", 0.4, True)
    with pytest.raises(ValueError):
        jobs.update(j, session_id="x")


# ---- instruction events ----

def test_instruction_event_repeat_is_noop(db):
    sid, _ = SessionRepository(db).create("rules_only")
    ev = InstructionEventRepository(db)
    assert ev.record(sid, "c", "teaching_viewed", 0) is True
    assert ev.record(sid, "c", "teaching_viewed", 0) is False
    assert ev.record(sid, "c", "teaching_viewed", 1) is True
    assert count(db, "instruction_events") == 2


# ---- usage reserver ----

def test_reserver_satisfies_port(db):
    assert isinstance(SqliteUsageReserver(db, 10, 10), UsageReserver)


def test_sequential_cap(db):
    r = SqliteUsageReserver(db, 10, 100)
    assert [r.reserve("s") for _ in range(15)].count(True) == 10


def test_50_threads_cap_10_both_scopes(db):
    r = SqliteUsageReserver(db, 10, 10, today=lambda: "2030-01-01")
    results, lock = [], threading.Lock()

    def work():
        ok = r.reserve("s1")
        with lock:
            results.append(ok)

    threads = [threading.Thread(target=work) for _ in range(50)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert results.count(True) == 10
    assert usage(db, "day:2030-01-01") == 10 and usage(db, "session:s1") == 10


def test_two_processes_cap_10_exactly_10(db):
    code = (
        "import sys; from app.repositories.usage import SqliteUsageReserver as R;"
        "r=R(sys.argv[1],10,10,today=lambda:'2030-01-01');"
        "print(sum(r.reserve('s1') for _ in range(25)))"
    )
    try:
        procs = [subprocess.Popen([sys.executable, "-c", code, db], cwd=BACKEND, stdout=subprocess.PIPE, text=True)
                 for _ in range(2)]
    except OSError as exc:
        pytest.skip(f"SANDBOX: process creation blocked ({exc})")
    total = 0
    for p in procs:
        out, _ = p.communicate(timeout=60)
        assert p.returncode == 0
        total += int(out.strip())
    assert total == 10
    assert usage(db, "day:2030-01-01") == 10 and usage(db, "session:s1") == 10


def test_failed_day_reservation_does_not_charge_session(db):
    r = SqliteUsageReserver(db, 10, 2, today=lambda: "2030-01-01")
    assert r.reserve("a") and r.reserve("b")
    assert r.reserve("c") is False
    assert usage(db, "session:c") == 0 and usage(db, "day:2030-01-01") == 2


def test_failed_session_reservation_does_not_charge_day(db):
    r = SqliteUsageReserver(db, 1, 10, today=lambda: "2030-01-01")
    assert r.reserve("a")
    assert r.reserve("a") is False
    assert usage(db, "day:2030-01-01") == 1


@pytest.mark.parametrize("session_cap,day_cap", [(0, 10), (10, 0), (-1, 10)])
def test_cap_of_zero_or_less_allows_none(db, session_cap, day_cap):
    r = SqliteUsageReserver(db, session_cap, day_cap)
    assert r.reserve("s") is False
    assert count(db, "model_usage") == 0


def test_locked_database_is_refused(db):
    holder = sqlite3.connect(db, isolation_level=None)
    holder.execute("BEGIN IMMEDIATE")
    try:
        r = SqliteUsageReserver(db, 10, 10, busy_timeout_ms=50)
        assert r.reserve("s") is False
    finally:
        holder.execute("ROLLBACK")
        holder.close()
    assert SqliteUsageReserver(db, 10, 10).reserve("s") is True


# ---- catalog ----

def _catalog_dir(tmp_path) -> Path:
    d = tmp_path / "cat"
    shutil.copytree(CATALOG_SRC, d, ignore=shutil.ignore_patterns("__pycache__", "*.py"))
    return d


def test_real_catalogs_load(tmp_path):
    cs = load_catalogs(_catalog_dir(tmp_path))
    assert cs.status["gradient_descent"] == "ok" and set(cs.status.values()) <= {"ok", "disabled"}
    assert cs.sample["pages"] and cs.samples["gradient_descent"] is cs.sample
    assert cs.rules_status == "ok" and "gradient_descent" in cs.rules["families"]


@pytest.mark.parametrize("mutate,check", [
    (lambda d: d["hypotheses"][0].update(prior=0.9), "priors"),
    (lambda d: d["probes"][0]["outcomes"]["correct"].update(DERIV_ERROR=0.5), "sum"),
    (lambda d: d["probes"][0]["outcomes"].pop("dont_know"), "dont_know"),
    (lambda d: d["lessons"].pop("DERIV_ERROR"), "lessons"),
])
def test_required_catalog_invalid_refuses_start(tmp_path, mutate, check):
    d = _catalog_dir(tmp_path)
    p = d / "gradient_descent.json"
    data = json.loads(p.read_text(encoding="utf-8"))
    mutate(data)
    p.write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(CatalogError) as exc:
        load_catalogs(d)
    assert "gradient_descent.json" in str(exc.value) and check in str(exc.value)


def test_optional_catalog_invalid_is_disabled_with_warning(tmp_path, caplog):
    d = _catalog_dir(tmp_path)
    (d / "extra.json").write_text(json.dumps({"hypotheses": []}), encoding="utf-8")
    with caplog.at_level("WARNING"):
        cs = load_catalogs(d)
    assert cs.status["extra"] == "disabled" and "extra" not in cs.catalogs
    assert cs.status["gradient_descent"] == "ok"
    assert "extra.json" in caplog.text


def test_app_refuses_to_start_with_invalid_required_catalog(tmp_path):
    from app.main import create_app
    from tests.conftest import make_settings

    d = _catalog_dir(tmp_path)
    (d / "gradient_descent.json").write_text("{}", encoding="utf-8")
    with pytest.raises(CatalogError):
        create_app(make_settings(), catalog_dir=d)



