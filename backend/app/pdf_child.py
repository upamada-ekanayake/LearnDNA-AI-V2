"""PDF child process entry. Imports only the standard library, and pypdf lazily.

Never imports app.main. Talks to the parent with send_bytes/recv_bytes (UTF-8 JSON) only.
"""
from __future__ import annotations

import json
import os
import sys

MAX_CONTROL_MESSAGE = 4096
MAX_PDF_MESSAGE = 16 * 1024 * 1024


def _send(conn, obj: dict) -> None:
    conn.send_bytes(json.dumps(obj).encode("utf-8"))


def _peak_bytes() -> int:
    """Best-effort peak memory of this process (Windows: peak commit, Linux: peak address space)."""
    try:
        if sys.platform == "win32":
            import ctypes
            from ctypes import wintypes

            class Counters(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            psapi = ctypes.WinDLL("psapi", use_last_error=True)
            k32.GetCurrentProcess.restype = wintypes.HANDLE
            psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD]
            c = Counters()
            c.cb = ctypes.sizeof(c)
            if psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(c), c.cb):
                return int(c.PeakPagefileUsage)
        elif sys.platform.startswith("linux"):
            with open("/proc/self/status", encoding="ascii") as fh:
                for line in fh:
                    if line.startswith("VmPeak:"):
                        return int(line.split()[1]) * 1024
    except Exception:
        pass
    return 0


def handshake(conn, memory_bytes: int | None) -> None:
    """First action of every child: apply RLIMIT_AS on Linux, then tell the parent we are idle.

    On Windows the parent assigns a Job Object to the reported pid before sending any bytes.
    """
    rlimit = False
    if memory_bytes and sys.platform.startswith("linux"):
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (memory_bytes, memory_bytes))
        rlimit = True
    _send(conn, {"t": "ready", "pid": os.getpid(), "rlimit": rlimit})


def _extract(conn, control: dict, data: bytes) -> None:
    import io

    from pypdf import PdfReader  # imported only after the memory limit is in force

    max_pages = int(control["max_pages"])
    max_text = int(control["max_text"])
    try:
        reader = PdfReader(io.BytesIO(data))
        # pypdf reports empty-user-password files as encrypted but opens them with "".
        # Anything it cannot open with the empty password is refused, like needs_pass before.
        if reader.is_encrypted and not reader.decrypt(""):
            _send(conn, {"t": "error", "code": "not_a_pdf"})
            return
        pages = reader.pages
        count = len(pages)
    except MemoryError:
        raise
    except Exception:
        _send(conn, {"t": "error", "code": "not_a_pdf"})
        return
    if count > max_pages:
        _send(conn, {"t": "error", "code": "too_many_pages"})
        return
    total = 0
    for index in range(count):
        try:
            text = (pages[index].extract_text() or "").replace("\x00", "")
        except MemoryError:
            raise
        except Exception:  # damaged page tree or content stream, including RecursionError
            _send(conn, {"t": "error", "code": "not_a_pdf"})
            return
        total += len(text.encode("utf-8"))
        if total > max_text:
            _send(conn, {"t": "error", "code": "text_cap"})
            return
        _send(conn, {"t": "page", "n": index + 1, "text": text})
    _send(conn, {"t": "done", "peak": _peak_bytes()})

def child_main(conn, memory_bytes: int | None) -> None:
    try:
        handshake(conn, memory_bytes)
        control = json.loads(conn.recv_bytes(MAX_CONTROL_MESSAGE).decode("utf-8"))
        data = conn.recv_bytes(MAX_PDF_MESSAGE)
        _extract(conn, control, data)
    except MemoryError:
        try:
            _send(conn, {"t": "error", "code": "memory"})
        except Exception:
            pass
    except (EOFError, OSError):
        pass
    finally:
        try:
            conn.close()
        except Exception:
            pass
