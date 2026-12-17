"""Test-only child entry functions (importable by a spawned child). Not PDF parsers."""
from __future__ import annotations

import json
import time

from app.pdf_child import MAX_PDF_MESSAGE, handshake


def _read_inputs(conn):
    control = json.loads(conn.recv_bytes(4096))
    data = conn.recv_bytes(MAX_PDF_MESSAGE)
    return control, data


def sleeper(conn, memory_bytes):
    handshake(conn, memory_bytes)
    _read_inputs(conn)
    time.sleep(120)


def never_reads(conn, memory_bytes):
    handshake(conn, memory_bytes)
    time.sleep(120)


def big_text(conn, memory_bytes):
    """Sends exactly 2 MiB of text in 64 messages of 32 KiB."""
    handshake(conn, memory_bytes)
    _read_inputs(conn)
    chunk = "a" * (32 * 1024)
    for n in range(64):
        conn.send_bytes(json.dumps({"t": "page", "n": n + 1, "text": chunk}).encode())
    conn.send_bytes(json.dumps({"t": "done", "peak": 0}).encode())


def too_much_text(conn, memory_bytes):
    """Sends 2 MiB plus one byte."""
    handshake(conn, memory_bytes)
    _read_inputs(conn)
    chunk = "a" * (32 * 1024)
    for n in range(64):
        conn.send_bytes(json.dumps({"t": "page", "n": n + 1, "text": chunk}).encode())
    conn.send_bytes(json.dumps({"t": "page", "n": 65, "text": "b"}).encode())
    time.sleep(60)  # a well-behaved parent kills this child at the cap


def memory_hog_reporting(conn, memory_bytes):
    """Over-allocates, then reports MemoryError the way app.pdf_child.child_main does."""
    try:
        memory_hog(conn, memory_bytes)
    except MemoryError:
        conn.send_bytes(json.dumps({"t": "error", "code": "memory"}).encode())


def memory_hog(conn, memory_bytes):
    handshake(conn, memory_bytes)
    _read_inputs(conn)
    blocks = []
    for _ in range(40):  # 40 x 50 MB, far above the limit used in the test
        blocks.append(bytearray(50 * 1024 * 1024))
        for i in range(0, len(blocks[-1]), 4096):
            blocks[-1][i] = 1  # touch pages so they are committed
    conn.send_bytes(json.dumps({"t": "done", "peak": 0}).encode())


def slow_ok(conn, memory_bytes):
    """Holds the slot for a moment, then returns one page."""
    handshake(conn, memory_bytes)
    _read_inputs(conn)
    time.sleep(1.0)
    conn.send_bytes(json.dumps({"t": "page", "n": 1, "text": "ok"}).encode())
    conn.send_bytes(json.dumps({"t": "done", "peak": 0}).encode())
