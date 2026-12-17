"""Measures peak memory (backend process + PDF child processes) while parsing a ~10 MB PDF through the real API.

Needs psutil (present in backend\\.venv-clean). The server itself is started from the interpreter given by --server-python,
so the production-only environment can be measured. Built-in mode, temporary database, no network, no keys.

  backend\\.venv-clean\\Scripts\\python.exe scripts\\measure_pdf_memory.py --server-python tmp\\venv-prod\\Scripts\\python.exe --port 8781

Numbers are resident set size on the machine that runs it (Windows working set differs from a Linux container).
"""
from __future__ import annotations

import argparse
import json
import os
import random
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid

import psutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def build_pdf(total_bytes: int, pages: int) -> bytes:
    """A valid PDF: `pages` text pages plus one large binary stream referenced from page 1 (pads the file to total_bytes)."""
    objs: list[bytes] = []
    n_fixed = 3  # 1 catalog, 2 pages, 3 font
    first_page = 4
    kids = " ".join(f"{first_page + 2 * i} 0 R" for i in range(pages))
    objs.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objs.append(f"<< /Type /Pages /Kids [{kids}] /Count {pages} >>".encode())
    objs.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    big_obj_no = first_page + 2 * pages
    for i in range(pages):
        res = f"/Font << /F1 3 0 R >>" + (f" /XObject << /Im0 {big_obj_no} 0 R >>" if i == 0 else "")
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {first_page + 2 * i + 1} 0 R /Resources << {res} >> >>".encode())
        text = f"BT /F1 12 Tf 72 720 Td (Page {i + 1}. Gradient descent updates x_new = x - lr * g. Learning rate matters.) Tj ET"
        body = text.encode()
        objs.append(b"<< /Length %d >>\nstream\n" % len(body) + body + b"\nendstream")
    used = sum(len(o) for o in objs) + 400 + 40 * (len(objs) + 2)
    pad = max(1024, total_bytes - used - 200)
    rnd = random.Random(7)
    blob = rnd.randbytes(pad)
    objs.append(b"<< /Type /XObject /Subtype /Image /Width 1000 /Height 1000 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length %d >>\nstream\n" % pad + blob + b"\nendstream")
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + o + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def call(method, url, headers=None, data=None, timeout=120):
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"null")
        except ValueError:
            return e.code, None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--server-python", required=True)
    ap.add_argument("--port", type=int, default=8781)
    ap.add_argument("--size", type=int, default=10 * 1024 * 1024 - 1024)
    ap.add_argument("--pages", type=int, default=60)
    a = ap.parse_args()

    pdf = build_pdf(a.size, a.pages)
    print(f"test PDF: {len(pdf)} bytes, {a.pages} pages")
    env = dict(os.environ, LLM_MODE="rules_only", ALLOWED_ORIGINS="http://localhost:3100", PORT=str(a.port),
               DATABASE_PATH=os.path.join(ROOT, "tmp", f"mem-{uuid.uuid4().hex[:8]}.sqlite3"), TRUSTED_PROXY_HOPS="0")
    env.pop("LLM_API_KEY", None)
    srv = subprocess.Popen([a.server_python, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(a.port), "--workers", "1"],
                           cwd=os.path.join(ROOT, "tmp"), env=dict(env, PYTHONPATH=os.path.join(ROOT, "backend")),
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    peak = {"tree": 0, "parent": 0, "procs": 0}
    stop = threading.Event()

    def sampler():
        try:
            p = psutil.Process(srv.pid)
        except psutil.Error:
            return
        while not stop.is_set():
            try:
                procs = [p] + p.children(recursive=True)
                rss = [q.memory_info().rss for q in procs]
                peak["tree"] = max(peak["tree"], sum(rss))
                peak["parent"] = max(peak["parent"], rss[0])
                peak["procs"] = max(peak["procs"], len(procs))
            except psutil.Error:
                pass
            time.sleep(0.03)

    t = threading.Thread(target=sampler, daemon=True)
    t.start()
    rc = 1
    try:
        base = f"http://127.0.0.1:{a.port}/api/v1"
        for _ in range(60):
            try:
                if call("GET", base + "/health", timeout=3)[0] == 200:
                    break
            except OSError:
                time.sleep(0.5)
        time.sleep(1.0)
        idle = psutil.Process(srv.pid).memory_info().rss
        print(f"idle server RSS: {idle / 1048576:.1f} MiB")
        status, body = call("POST", base + "/sessions", {"Content-Type": "application/json"}, b"{}")
        sid, tok = body["session_id"], body["token"]
        boundary = "----b" + uuid.uuid4().hex
        payload = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"big.pdf\"\r\nContent-Type: application/pdf\r\n\r\n").encode() \
            + pdf + f"\r\n--{boundary}--\r\n".encode()
        hdrs = {"Content-Type": f"multipart/form-data; boundary={boundary}", "X-Session-Token": tok, "Accept": "application/json"}
        t0 = time.time()
        status, body = call("POST", f"{base}/sessions/{sid}/material", hdrs, payload)
        print("upload status:", status)
        job_id = body.get("job_id") if isinstance(body, dict) else None
        final = None
        while job_id and time.time() - t0 < 120:
            _, job = call("GET", f"{base}/sessions/{sid}/jobs/{job_id}", {"X-Session-Token": tok})
            if job and job.get("status") not in ("queued", "running", "pending"):
                final = job
                break
            time.sleep(0.2)
        print(f"job finished in {time.time() - t0:.1f}s: status={final and final.get('status')} error_code={final and final.get('error_code')}")
        time.sleep(0.5)
        print(f"peak parent RSS: {peak['parent'] / 1048576:.1f} MiB")
        print(f"peak process-tree RSS (parent + PDF children): {peak['tree'] / 1048576:.1f} MiB, max processes {peak['procs']}")
        rc = 0
    finally:
        stop.set()
        srv.terminate()
        try:
            srv.wait(timeout=10)
        except subprocess.TimeoutExpired:
            srv.kill()
    return rc


if __name__ == "__main__":
    sys.exit(main())
