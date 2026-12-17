import io
import re
import time
from pathlib import Path

import pytest

from app.services import pdf_worker
from app.services.errors import IngestError
from app.services.pdf_worker import PdfWorker, WorkerConfig, pdf_upload_supported
from tests.services.pdf_factory import build_pdf

MB = 1024 * 1024
APP = Path(__file__).resolve().parents[2] / "app"
TARGETS = "tests.services.child_targets"


def make_pdf(texts: list[str]) -> bytes:
    return build_pdf([[t] if t else [] for t in texts])


def cfg(**kw) -> WorkerConfig:
    return WorkerConfig(**kw)


def target(name):
    from tests.services import child_targets

    return getattr(child_targets, name)


# Probe once whether this sandbox lets us run a limited child at all.
_PROBE_OK = pdf_upload_supported(cfg(timeout=20), refresh=True)
needs_child = pytest.mark.skipif(
    not _PROBE_OK,
    reason="sandbox blocks child-process creation or Job Object/RLIMIT limits here (capability probe failed)",
)


# ---- fail-closed behaviour (always runs) ----------------------------------

def failing_limiter(pid, memory_bytes, ready):
    raise OSError("cannot apply limit")


def test_limit_application_failure_fails_closed_in_capability_check():
    assert pdf_upload_supported(cfg(limiter=failing_limiter, timeout=20), refresh=True) is False


def test_limit_application_failure_refuses_upload_without_parsing():
    worker = PdfWorker(cfg(limiter=failing_limiter, timeout=20))
    with pytest.raises(IngestError) as exc:
        worker.extract(make_pdf(["hello"]))
    assert exc.value.code == "pdf_upload_disabled"


def test_spawn_failure_fails_closed(monkeypatch):
    def boom(*a, **k):
        raise OSError("spawn blocked")

    monkeypatch.setattr(pdf_worker, "_start_child", boom)
    assert pdf_upload_supported(cfg(), refresh=True) is False
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg()).extract(make_pdf(["hello"]))
    assert exc.value.code == "pdf_upload_disabled"


def test_unsupported_platform_fails_closed(monkeypatch):
    monkeypatch.setattr(pdf_worker.sys, "platform", "darwin")
    assert pdf_upload_supported(cfg(), refresh=True) is False


def test_worker_modules_never_use_pickle_or_object_pipe_calls():
    for name in ("services/pdf_worker.py", "pdf_child.py"):
        src = (APP / name).read_text(encoding="utf-8")
        assert not re.search(r"^\s*(import|from)\s+(pickle|cPickle|dill|cloudpickle)\b", src, re.M), name
        assert not re.search(r"\.(recv|send)\(", src), name
        assert "recv_bytes" in src or "send_bytes" in src


def test_worker_allows_at_most_two_children_by_default():
    assert WorkerConfig().max_children == 2
    sem = PdfWorker(WorkerConfig())._sem
    assert sem.acquire(blocking=False) and sem.acquire(blocking=False)
    assert sem.acquire(blocking=False) is False
    sem.release()
    sem.release()


def test_busy_worker_reports_busy():
    worker = PdfWorker(cfg(max_children=1, queue_wait=0.05))
    assert worker._sem.acquire(blocking=False)
    with pytest.raises(IngestError) as exc:
        worker.extract(make_pdf(["x"]))
    assert exc.value.code == "pdf_busy"


# ---- tests that need a running child ---------------------------------------

@needs_child
def test_valid_pdf_text_extracted_with_page_numbers():
    result = PdfWorker(cfg(timeout=20)).extract(make_pdf(["alpha page", "", "gamma page"]))
    assert [n for n, _ in result.pages] == [1, 2, 3]
    assert "alpha page" in result.pages[0][1]
    assert result.pages[1][1].strip() == ""
    assert "gamma page" in result.pages[2][1]


@needs_child
def test_61_pages_rejected():
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg(timeout=20)).extract(make_pdf(["p"] * 61))
    assert exc.value.code == "too_many_pages"


@needs_child
def test_60_pages_accepted():
    result = PdfWorker(cfg(timeout=25)).extract(make_pdf(["p"] * 60))
    assert len(result.pages) == 60


@needs_child
def test_garbage_after_magic_is_not_a_pdf():
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg(timeout=20)).extract(b"%PDF-1.7\n" + b"garbage" * 50)
    assert exc.value.code == "not_a_pdf"


@needs_child
def test_password_protected_pdf_is_not_a_pdf():
    import io

    from pypdf import PdfReader, PdfWriter

    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(make_pdf(["secret"]))))
    writer.encrypt("pw")
    buf = io.BytesIO()
    writer.write(buf)
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg(timeout=20)).extract(buf.getvalue())
    assert exc.value.code == "not_a_pdf"


@needs_child
def test_math_like_text_survives_extraction():
    text = "f(x) = (x - 3)^2 and x_new = x - lr * g"
    result = PdfWorker(cfg(timeout=20)).extract(make_pdf([text]))
    assert text in result.pages[0][1]


@needs_child
def test_text_cap_stops_real_pdf():
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg(timeout=20, max_text_bytes=50)).extract(make_pdf(["x" * 40, "y" * 40]))
    assert exc.value.code == "pdf_limit_exceeded" and exc.value.reason == "text_cap"


@needs_child
def test_peak_memory_reported_for_small_pdf():
    result = PdfWorker(cfg(timeout=20)).extract(make_pdf(["hello"]))
    assert result.peak_bytes > 0
    print(f"MEASURED_CHILD_PEAK_BYTES={result.peak_bytes}")


@needs_child
def test_sleeping_child_killed_on_timeout():
    start = time.monotonic()
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg(timeout=4, child_target=target("sleeper"))).extract(make_pdf(["x"]))
    assert exc.value.code == "pdf_limit_exceeded" and exc.value.reason == "timeout"
    assert time.monotonic() - start < 4 + 6


@needs_child
def test_stalled_pipe_reported_as_timeout_not_other_error():
    big = b"%PDF-" + b"0" * (6 * MB)  # child never reads, so the send blocks
    start = time.monotonic()
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg(timeout=4, child_target=target("never_reads"))).extract(big)
    assert exc.value.reason == "timeout"
    assert time.monotonic() - start < 4 + 6


@needs_child
def test_two_megabytes_through_pipe_without_deadlock():
    result = PdfWorker(cfg(timeout=20, child_target=target("big_text"))).extract(make_pdf(["x"]))
    assert sum(len(t.encode()) for _, t in result.pages) == 2 * MB


@needs_child
def test_text_over_two_megabytes_stops_and_kills_child():
    start = time.monotonic()
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg(timeout=20, child_target=target("too_much_text"))).extract(make_pdf(["x"]))
    assert exc.value.reason == "text_cap"
    assert time.monotonic() - start < 15  # did not wait for the child's 60 s sleep


@needs_child
@pytest.mark.skipif(
    not (pdf_worker.sys.platform == "win32" or pdf_worker.sys.platform.startswith("linux")),
    reason="memory limit only implemented for Windows and Linux",
)
def test_over_memory_child_is_ended_and_reported():
    with pytest.raises(IngestError) as exc:
        PdfWorker(cfg(timeout=30, memory_bytes=300 * MB, child_target=target("memory_hog"))).extract(make_pdf(["x"]))
    assert exc.value.code == "pdf_limit_exceeded"
    assert exc.value.reason in {"memory", "child_failed"}


@needs_child
def test_capability_check_true_when_child_and_limit_work():
    assert pdf_upload_supported(cfg(timeout=20), refresh=True) is True


@needs_child
def test_failed_extraction_does_not_leak_semaphore_slots():
    worker = PdfWorker(cfg(timeout=20, max_children=1))
    for _ in range(2):
        with pytest.raises(IngestError):
            worker.extract(b"%PDF-1.7\n" + b"junk" * 20)


# ---- protocol logic with a scripted in-process connection (no child needed) ----

import json as _json


class FakeProc:
    pid = 1

    def __init__(self):
        self.killed = False

    def is_alive(self):
        return not self.killed

    def terminate(self):
        self.killed = True

    kill = terminate

    def join(self, timeout=None):
        pass


class FakeConn:
    """Replays child messages. `events` records the order of limiter and send calls."""

    def __init__(self, incoming, events, stall=False):
        self.incoming = [m if isinstance(m, bytes) else _json.dumps(m).encode() for m in incoming]
        self.events = events
        self.stall = stall

    def poll(self, timeout=0):
        return not self.stall  # a closed pipe polls ready, then recv_bytes raises EOFError

    def recv_bytes(self, maxlength=None):
        if not self.incoming:
            raise EOFError
        raw = self.incoming.pop(0)
        if maxlength is not None and len(raw) > maxlength:
            raise OSError("message too long")
        return raw

    def send_bytes(self, data):
        self.events.append("send")

    def close(self):
        pass


READY = {"t": "ready", "pid": 4242, "rlimit": True}


def scripted(monkeypatch, incoming, stall=False, limiter=None, **cfg_kw):
    events = []
    monkeypatch.setattr(pdf_worker, "_start_child", lambda c: (FakeProc(), FakeConn(incoming, events, stall)))

    def default_limiter(pid, mem, ready):
        events.append("limit")

    config = cfg(limiter=limiter or default_limiter, **cfg_kw)
    return PdfWorker(config), events


def test_limit_is_applied_before_any_bytes_are_sent(monkeypatch):
    worker, events = scripted(monkeypatch, [READY, {"t": "done", "peak": 7}])
    result = worker.extract(b"%PDF-1.7 x")
    time.sleep(0.2)  # sender thread
    assert events[0] == "limit" and events.count("send") == 2
    assert result.peak_bytes == 7


def test_pages_collected_in_order(monkeypatch):
    worker, _ = scripted(monkeypatch, [READY, {"t": "page", "n": 1, "text": "a"}, {"t": "page", "n": 2, "text": "b"}, {"t": "done"}])
    assert worker.extract(b"%PDF-").pages == [(1, "a"), (2, "b")]


def test_child_error_too_many_pages_mapped(monkeypatch):
    worker, _ = scripted(monkeypatch, [READY, {"t": "error", "code": "too_many_pages"}])
    with pytest.raises(IngestError) as exc:
        worker.extract(b"%PDF-")
    assert exc.value.code == "too_many_pages"


def test_parent_enforces_text_cap_itself(monkeypatch):
    worker, _ = scripted(
        monkeypatch, [READY, {"t": "page", "n": 1, "text": "x" * 60}], max_text_bytes=50
    )
    with pytest.raises(IngestError) as exc:
        worker.extract(b"%PDF-")
    assert exc.value.reason == "text_cap"


def test_child_dying_midway_is_reported_not_as_timeout(monkeypatch):
    worker, _ = scripted(monkeypatch, [READY, {"t": "page", "n": 1, "text": "a"}])
    with pytest.raises(IngestError) as exc:
        worker.extract(b"%PDF-")
    assert exc.value.code == "pdf_limit_exceeded" and exc.value.reason == "child_failed"


def test_silent_child_reported_as_timeout(monkeypatch):
    worker, _ = scripted(monkeypatch, [READY], timeout=0.3)
    # after READY nothing more arrives and poll() keeps returning False
    conn_events = []
    monkeypatch.setattr(
        pdf_worker,
        "_start_child",
        lambda c: (FakeProc(), _ReadyThenSilent(conn_events)),
    )
    with pytest.raises(IngestError) as exc:
        worker.extract(b"%PDF-")
    assert exc.value.reason == "timeout"


class _ReadyThenSilent(FakeConn):
    def __init__(self, events):
        super().__init__([READY], events)

    def poll(self, timeout=0):
        if self.incoming:
            return True
        time.sleep(min(timeout, 0.5))
        return False


def test_bad_handshake_fails_closed(monkeypatch):
    worker, _ = scripted(monkeypatch, [{"t": "page", "n": 1, "text": "a"}])
    with pytest.raises(IngestError) as exc:
        worker.extract(b"%PDF-")
    assert exc.value.code == "pdf_upload_disabled"


def test_limiter_failure_kills_child_before_sending(monkeypatch):
    worker, events = scripted(monkeypatch, [READY, {"t": "done"}], limiter=failing_limiter)
    with pytest.raises(IngestError) as exc:
        worker.extract(b"%PDF-")
    assert exc.value.code == "pdf_upload_disabled"
    assert "send" not in events


def test_non_json_reply_is_not_trusted(monkeypatch):
    worker, _ = scripted(monkeypatch, [READY, b"\x80\x04\x95 pickle-looking bytes"])
    with pytest.raises(IngestError) as exc:
        worker.extract(b"%PDF-")
    assert exc.value.code == "pdf_limit_exceeded"


# ---- real Windows Job Object (needs a plain subprocess, not a pipe) -------------

@pytest.mark.skipif(pdf_worker.sys.platform != "win32", reason="Job Objects exist only on Windows")
def test_windows_job_object_ends_allocation_beyond_limit():
    import subprocess
    import sys

    code = (
        "b=[]\n"
        "try:\n"
        "  for i in range(30):\n"
        "    x=bytearray(50*1024*1024); x[::4096]=b'\\x01'*len(x[::4096]); b.append(x)\n"
        "  print('ALLOCATED_ALL')\n"
        "except MemoryError:\n"
        "  print('MEMORYERROR')\n"
    )
    # sys._base_executable: the venv launcher would spawn the real python and trip the 1-process limit
    proc = subprocess.Popen([sys._base_executable, "-c", code], stdout=subprocess.PIPE)
    job = pdf_worker.windows_job_limiter(proc.pid, 300 * MB, {})
    try:
        out, _ = proc.communicate(timeout=60)
    finally:
        job.close()
    assert b"MEMORYERROR" in out or proc.returncode != 0
    assert b"ALLOCATED_ALL" not in out


# ---- defaults, memory limit and cleanup ------------------------------------------

def test_defaults_are_30_seconds_512_mb_60_pages_2_mb_text():
    c = WorkerConfig()
    assert (c.timeout, c.memory_bytes, c.max_pages, c.max_text_bytes) == (30.0, 512 * MB, 60, 2 * MB)


class Recorder:
    """Wraps _start_child and the real limiter so tests can inspect child and job afterwards."""

    def __init__(self, monkeypatch):
        self.procs, self.jobs = [], []
        real_start = pdf_worker._start_child

        def start(c):
            proc, conn = real_start(c)
            self.procs.append(proc)
            return proc, conn

        monkeypatch.setattr(pdf_worker, "_start_child", start)
        real_limiter = pdf_worker.default_limiter()

        def limiter(pid, mem, ready):
            job = real_limiter(pid, mem, ready)
            self.jobs.append(job)
            return job

        self.limiter = limiter

    def assert_clean(self):
        assert self.procs
        for p in self.procs:
            assert p.is_alive() is False
            assert p.exitcode is not None
        for j in self.jobs:
            if hasattr(j, "_handle"):
                assert j._handle is None  # Job Object handle closed


@needs_child
def test_default_memory_limit_is_enough_for_a_60_page_pdf():
    result = PdfWorker(cfg(timeout=30)).extract(make_pdf(["page text " * 50] * 60))
    assert len(result.pages) == 60
    assert 0 < result.peak_bytes < 512 * MB


@needs_child
def test_no_live_child_and_job_closed_after_success(monkeypatch):
    rec = Recorder(monkeypatch)
    PdfWorker(cfg(timeout=20, limiter=rec.limiter)).extract(make_pdf(["hello"]))
    rec.assert_clean()


@needs_child
def test_no_live_child_and_job_closed_after_timeout(monkeypatch):
    rec = Recorder(monkeypatch)
    worker = PdfWorker(cfg(timeout=3, limiter=rec.limiter, child_target=target("sleeper")))
    with pytest.raises(IngestError) as exc:
        worker.extract(make_pdf(["x"]))
    assert exc.value.reason == "timeout"
    rec.assert_clean()


@needs_child
def test_no_live_child_after_text_cap(monkeypatch):
    rec = Recorder(monkeypatch)
    worker = PdfWorker(cfg(timeout=20, limiter=rec.limiter, child_target=target("too_much_text")))
    with pytest.raises(IngestError):
        worker.extract(make_pdf(["x"]))
    rec.assert_clean()


@needs_child
@pytest.mark.skipif(
    not (pdf_worker.sys.platform == "win32" or pdf_worker.sys.platform.startswith("linux")),
    reason="memory limit only implemented for Windows and Linux",
)
@pytest.mark.parametrize("limit_mb", [100, 300])
def test_over_allocating_child_ends_with_memory_reason(monkeypatch, limit_mb):
    rec = Recorder(monkeypatch)
    worker = PdfWorker(
        cfg(timeout=30, memory_bytes=limit_mb * MB, limiter=rec.limiter, child_target=target("memory_hog_reporting"))
    )
    with pytest.raises(IngestError) as exc:
        worker.extract(make_pdf(["x"]))
    assert exc.value.code == "pdf_limit_exceeded" and exc.value.reason == "memory"
    rec.assert_clean()


@needs_child
def test_at_most_two_children_run_at_once(monkeypatch):
    import threading

    live, peak, lock = 0, 0, threading.Lock()
    real_start = pdf_worker._start_child

    def start(c):
        nonlocal live, peak
        proc, conn = real_start(c)
        with lock:
            live += 1
            peak = max(peak, live)
        return proc, conn

    real_kill = pdf_worker._kill

    def kill(proc):
        nonlocal live
        real_kill(proc)
        with lock:
            live -= 1

    monkeypatch.setattr(pdf_worker, "_start_child", start)
    monkeypatch.setattr(pdf_worker, "_kill", kill)
    worker = PdfWorker(cfg(timeout=30, queue_wait=60, child_target=target("slow_ok")))
    results = []
    threads = [threading.Thread(target=lambda: results.append(worker.extract(make_pdf(["x"])))) for _ in range(5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(90)
    assert len(results) == 5
    assert peak == 2
