"""Runs pypdf in a limited child process (design section 13).

The parent owns every limit. Only send_bytes/recv_bytes cross the pipe, never pickled objects.
Fails closed: if the memory limit cannot be applied, no PDF is parsed.
"""
from __future__ import annotations

import json
import multiprocessing
import sys
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

from app.pdf_child import child_main
from app.services.errors import IngestError

MB = 1024 * 1024


class LimitError(Exception):
    """The memory limit could not be applied."""


# limiter(pid, memory_bytes, ready_message) -> object with close() (or None). Raises on failure.
Limiter = Callable[[int, int, dict], Any]


# ---- Windows Job Object ------------------------------------------------------

class _WindowsJob:
    def __init__(self, handle, kernel32) -> None:
        self._handle = handle
        self._k32 = kernel32

    def close(self) -> None:
        if self._handle:
            self._k32.CloseHandle(self._handle)  # KILL_ON_JOB_CLOSE ends the worker
            self._handle = None


def windows_job_limiter(pid: int, memory_bytes: int, ready: dict) -> _WindowsJob:
    import ctypes
    from ctypes import wintypes

    JOB_OBJECT_LIMIT_ACTIVE_PROCESS = 0x8
    JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x100
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000
    JobObjectExtendedLimitInformation = 9
    PROCESS_SET_QUOTA, PROCESS_TERMINATE = 0x100, 0x1

    class Basic(ctypes.Structure):
        _fields_ = [
            ("PerProcessUserTimeLimit", ctypes.c_int64),
            ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", wintypes.DWORD),
            ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t),
            ("ActiveProcessLimit", wintypes.DWORD),
            ("Affinity", ctypes.c_size_t),
            ("PriorityClass", wintypes.DWORD),
            ("SchedulingClass", wintypes.DWORD),
        ]

    class IoCounters(ctypes.Structure):
        _fields_ = [(n, ctypes.c_uint64) for n in (
            "ReadOperationCount", "WriteOperationCount", "OtherOperationCount",
            "ReadTransferCount", "WriteTransferCount", "OtherTransferCount")]

    class Extended(ctypes.Structure):
        _fields_ = [
            ("BasicLimitInformation", Basic),
            ("IoInfo", IoCounters),
            ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t),
            ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateJobObjectW.restype = wintypes.HANDLE
    k32.CreateJobObjectW.argtypes = [wintypes.LPVOID, wintypes.LPCWSTR]
    k32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD]
    k32.SetInformationJobObject.restype = wintypes.BOOL
    k32.OpenProcess.restype = wintypes.HANDLE
    k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    k32.AssignProcessToJobObject.restype = wintypes.BOOL
    k32.CloseHandle.argtypes = [wintypes.HANDLE]

    job = k32.CreateJobObjectW(None, None)
    if not job:
        raise LimitError(f"CreateJobObject failed ({ctypes.get_last_error()})")
    process = None
    try:
        info = Extended()
        info.BasicLimitInformation.LimitFlags = (
            JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_ACTIVE_PROCESS
        )
        info.BasicLimitInformation.ActiveProcessLimit = 1
        info.ProcessMemoryLimit = memory_bytes
        if not k32.SetInformationJobObject(job, JobObjectExtendedLimitInformation, ctypes.byref(info), ctypes.sizeof(info)):
            raise LimitError(f"SetInformationJobObject failed ({ctypes.get_last_error()})")
        process = k32.OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, False, pid)
        if not process:
            raise LimitError(f"OpenProcess failed ({ctypes.get_last_error()})")
        if not k32.AssignProcessToJobObject(job, process):
            raise LimitError(f"AssignProcessToJobObject failed ({ctypes.get_last_error()})")
        return _WindowsJob(job, k32)
    except BaseException:
        k32.CloseHandle(job)
        raise
    finally:
        if process:
            k32.CloseHandle(process)


def linux_rlimit_checker(pid: int, memory_bytes: int, ready: dict) -> None:
    """On Linux the child applied RLIMIT_AS itself before acknowledging. Require that acknowledgement."""
    if not ready.get("rlimit"):
        raise LimitError("child did not confirm RLIMIT_AS")
    return None


def default_limiter() -> Optional[Limiter]:
    if sys.platform == "win32":
        return windows_job_limiter
    if sys.platform.startswith("linux"):
        return linux_rlimit_checker
    return None


# ---- configuration and results -----------------------------------------------

@dataclass
class WorkerConfig:
    timeout: float = 30.0
    memory_bytes: int = 512 * MB
    max_pages: int = 60
    max_text_bytes: int = 2 * MB
    max_pdf_bytes: int = 10 * MB
    max_children: int = 2
    queue_wait: float = 2.0
    child_target: Callable[..., None] = child_main
    limiter: Optional[Limiter] = field(default=None)  # None means the platform default


@dataclass
class PdfExtraction:
    pages: list[tuple[int, str]]
    peak_bytes: int = 0


class _Timeout(Exception):
    pass


class _ChildGone(Exception):
    pass


def _start_child(cfg: WorkerConfig):
    ctx = multiprocessing.get_context("spawn")
    parent_conn, child_conn = ctx.Pipe(duplex=True)
    proc = ctx.Process(target=cfg.child_target, args=(child_conn, cfg.memory_bytes), daemon=True)
    proc.start()
    child_conn.close()
    return proc, parent_conn


def _read(conn, deadline: float, maxlength: int) -> dict:
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise _Timeout()
    try:
        if not conn.poll(remaining):
            raise _Timeout()
        raw = conn.recv_bytes(maxlength)
    except (EOFError, OSError) as exc:
        raise _ChildGone() from exc
    try:
        msg = json.loads(raw.decode("utf-8"))
    except ValueError as exc:
        raise _ChildGone() from exc
    if not isinstance(msg, dict):
        raise _ChildGone()
    return msg


def _kill(proc) -> None:
    try:
        if proc.is_alive():
            proc.terminate()
            proc.join(2)
            if proc.is_alive():
                proc.kill()
                proc.join(2)
    except Exception:
        pass


class PdfWorker:
    def __init__(self, config: Optional[WorkerConfig] = None) -> None:
        self._uses_default = config is None
        self.config = config or WorkerConfig()
        self._sem = threading.BoundedSemaphore(self.config.max_children)

    # -- capability --
    def is_supported(self) -> bool:
        return pdf_upload_supported() if self._uses_default else pdf_upload_supported(self.config)

    # -- extraction --
    def extract(self, data: bytes) -> PdfExtraction:
        cfg = self.config
        limiter = cfg.limiter or default_limiter()
        if limiter is None:
            raise IngestError("pdf_upload_disabled", "PDF upload is not available on this platform.")
        if not self._sem.acquire(timeout=cfg.queue_wait):
            raise IngestError("pdf_busy", "Too many PDFs are being processed. Try again shortly.")
        try:
            return self._run(data, limiter)
        finally:
            self._sem.release()

    def _run(self, data: bytes, limiter: Limiter) -> PdfExtraction:
        cfg = self.config
        deadline = time.monotonic() + cfg.timeout
        try:
            proc, conn = _start_child(cfg)
        except Exception as exc:  # sandbox or OS refused to start a child
            raise IngestError("pdf_upload_disabled", "PDF processing is unavailable.") from exc

        job = None
        timed_out = threading.Event()

        def on_deadline() -> None:
            timed_out.set()
            _kill(proc)
            if job is not None:
                job.close()

        watchdog = threading.Timer(cfg.timeout + 1.0, on_deadline)
        watchdog.daemon = True
        watchdog.start()
        sender: Optional[threading.Thread] = None
        try:
            # 1. child is idle; apply and confirm the memory limit BEFORE any bytes are sent
            try:
                ready = _read(conn, deadline, 4096)
                if ready.get("t") != "ready" or not isinstance(ready.get("pid"), int):
                    raise LimitError("bad handshake")
                job = limiter(ready["pid"], cfg.memory_bytes, ready)
            except _Timeout:
                raise IngestError("pdf_limit_exceeded", "PDF processing timed out.", "timeout")
            except (_ChildGone, LimitError, OSError, ValueError) as exc:
                raise IngestError("pdf_upload_disabled", "PDF processing is unavailable.") from exc

            # 2. send the control message and the bytes from a thread, so a child that never reads
            #    cannot block the parent past the deadline
            control = json.dumps({"max_pages": cfg.max_pages, "max_text": cfg.max_text_bytes}).encode("utf-8")

            def send() -> None:
                try:
                    conn.send_bytes(control)
                    conn.send_bytes(data)
                except Exception:
                    pass  # child died or was killed; the read loop reports it

            sender = threading.Thread(target=send, daemon=True)
            sender.start()

            # 3. read one message per page under one deadline
            pages: list[tuple[int, str]] = []
            total = 0
            max_msg = cfg.max_text_bytes * 6 + 4096  # JSON escaping can expand text up to 6x
            while True:
                try:
                    msg = _read(conn, deadline, max_msg)
                except _Timeout:
                    raise IngestError("pdf_limit_exceeded", "PDF processing timed out.", "timeout")
                except _ChildGone:
                    if timed_out.is_set():
                        raise IngestError("pdf_limit_exceeded", "PDF processing timed out.", "timeout")
                    raise IngestError(
                        "pdf_limit_exceeded", "PDF processing exceeded its limits.", "child_failed"
                    )
                kind = msg.get("t")
                if kind == "page":
                    text = msg.get("text")
                    if not isinstance(text, str) or not isinstance(msg.get("n"), int):
                        raise IngestError("pdf_limit_exceeded", "PDF processing failed.", "child_failed")
                    total += len(text.encode("utf-8"))
                    if total > cfg.max_text_bytes:
                        raise IngestError("pdf_limit_exceeded", "The PDF has too much text.", "text_cap")
                    pages.append((msg["n"], text))
                elif kind == "done":
                    peak = msg.get("peak")
                    return PdfExtraction(pages=pages, peak_bytes=peak if isinstance(peak, int) else 0)
                elif kind == "error":
                    code = msg.get("code")
                    if code == "too_many_pages":
                        raise IngestError("too_many_pages", f"The PDF has more than {cfg.max_pages} pages.")
                    if code == "not_a_pdf":
                        raise IngestError("not_a_pdf", "The file is not a readable PDF.")
                    if code == "text_cap":
                        raise IngestError("pdf_limit_exceeded", "The PDF has too much text.", "text_cap")
                    raise IngestError("pdf_limit_exceeded", "PDF processing exceeded its limits.", "memory")
                else:
                    raise IngestError("pdf_limit_exceeded", "PDF processing failed.", "child_failed")
        finally:
            watchdog.cancel()
            _kill(proc)
            if job is not None and hasattr(job, "close"):
                job.close()
            try:
                conn.close()
            except Exception:
                pass
            if sender is not None:
                sender.join(2)


# ---- capability check -------------------------------------------------------

_cache: dict[str, bool] = {}
_cache_lock = threading.Lock()


def _build_probe_pdf() -> bytes:
    """Minimal one-page PDF whose text is "probe". Hand-written so no PDF library is needed."""
    content = b"BT /F1 12 Tf 20 100 Td (probe) Tj ET"
    objs = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
        b"<</Length %d>>\nstream\n" % len(content) + content + b"\nendstream",
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return bytes(out)


_PROBE_PDF = _build_probe_pdf()

def _probe(cfg: WorkerConfig) -> bool:
    """Run a real tiny PDF through a limited child. Any failure means unsupported."""
    try:
        data = _PROBE_PDF
        probe_cfg = WorkerConfig(
            timeout=min(cfg.timeout, 30.0),
            memory_bytes=cfg.memory_bytes,
            max_children=1,
            queue_wait=cfg.queue_wait,
            child_target=cfg.child_target,
            limiter=cfg.limiter,
        )
        result = PdfWorker(probe_cfg).extract(data)
        return bool(result.pages)
    except Exception:
        return False


def pdf_upload_supported(config: Optional[WorkerConfig] = None, refresh: bool = False) -> bool:
    """True only if a child can be started, the memory limit applied and a probe PDF parsed."""
    cfg = config or _default_config or WorkerConfig()
    if sys.platform != "win32" and not sys.platform.startswith("linux"):
        return False
    if config is not None:
        return _probe(cfg)  # custom configs (tests) are never cached
    with _cache_lock:
        if refresh or "default" not in _cache:
            _cache["default"] = _probe(cfg)
        return _cache["default"]


_default_worker: Optional[PdfWorker] = None
_default_config: Optional[WorkerConfig] = None  # set by configure_default_worker; None means dataclass defaults


def default_worker() -> PdfWorker:
    global _default_worker
    if _default_worker is None:
        _default_worker = PdfWorker(_default_config)
    return _default_worker



def worker_config_from_settings(settings) -> WorkerConfig:
    """Build a WorkerConfig from PDF_MAX_CHILDREN and PDF_WORKER_MEMORY_MB (typed Settings)."""
    return WorkerConfig(max_children=settings.pdf_max_children, memory_bytes=settings.pdf_worker_memory_mb * MB)


def configure_default_worker(config: Optional[WorkerConfig]) -> None:
    """Set the limits used by default_worker() and the startup probe. None restores the dataclass defaults."""
    global _default_worker, _default_config
    _default_config = config
    _default_worker = None
    with _cache_lock:
        _cache.clear()
