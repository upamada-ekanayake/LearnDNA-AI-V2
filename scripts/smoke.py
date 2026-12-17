"""Scaffold gate. Starts backend and frontend, checks them, stops both. Standard library only.

Usage (from the repo root):  backend\\.venv-clean\\Scripts\\python.exe scripts\\smoke.py  (Windows)\n                              backend/.venv-clean/bin/python scripts/smoke.py          (Linux/macOS)
Exit code 0 only if every step passes.
"""
import json
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND = os.path.join(ROOT, "backend")
FRONTEND = os.path.join(ROOT, "frontend")
IS_WINDOWS = os.name == "nt"
NPM = "npm.cmd" if IS_WINDOWS else "npm"
PY = os.path.join(BACKEND, ".venv-clean", "Scripts", "python.exe") if IS_WINDOWS \
    else os.path.join(BACKEND, ".venv-clean", "bin", "python")
if not os.path.isfile(PY):
    PY = sys.executable

procs = []
failed = False


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def step(name, ok, detail=""):
    global failed
    print(("PASS " if ok else "FAIL ") + name + (": " + detail if detail else ""))
    if not ok:
        failed = True
    return ok


def get(url, timeout=5):
    with urllib.request.urlopen(url, timeout=timeout) as response:
        return response.status, response.read().decode("utf-8", "ignore")


def wait_for(url, seconds):
    deadline = time.time() + seconds
    last = ""
    while time.time() < deadline:
        try:
            return get(url)
        except Exception as error:  # noqa: BLE001 - report the last error
            last = str(error)
            time.sleep(0.5)
    return None, last


def stop_all():
    for proc in procs:
        if proc.poll() is not None:
            continue
        if IS_WINDOWS:
            result = subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                                    capture_output=True, check=False)
            if result.returncode != 0 and proc.poll() is None:
                proc.kill()  # taskkill can be denied in a sandbox; at least stop the parent
        else:
            try:
                os.killpg(proc.pid, signal.SIGTERM)  # children were started in their own process group
            except OSError:
                proc.kill()
def main():
    backend_port, frontend_port = free_port(), free_port()
    origin = f"http://localhost:{frontend_port}"
    api = f"http://127.0.0.1:{backend_port}"
    env = dict(os.environ, LLM_MODE="rules_only", ALLOWED_ORIGINS=origin)

    backend = subprocess.Popen(
        [PY, "-m", "uvicorn", "app.main:app", "--port", str(backend_port)],
        cwd=BACKEND, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        start_new_session=not IS_WINDOWS)
    procs.append(backend)
    status, body = wait_for(api + "/api/v1/health", 30)
    ok = False
    if status == 200:
        try:
            ok = json.loads(body).get("status") == "ok"
        except ValueError:
            ok = False
    step("backend /api/v1/health status ok", ok, f"{api}/api/v1/health -> {status or body[:80]}")
    if not ok:
        return

    build_env = dict(os.environ, NEXT_PUBLIC_API_BASE_URL=api)
    # LEARNDNA_SANDBOX=1: the Kiro OS sandbox denies named pipes, so Node must not get piped
    # stdio. Use the in-process build (typecheck + lint + next build) and write logs to files.
    sandbox = os.environ.get("LEARNDNA_SANDBOX") == "1"
    if sandbox:
        build_cmd = ["node", "scripts/build-in-process.cjs"]
        start_cmd = ["node", "node_modules/next/dist/bin/next", "start", "-p", str(frontend_port)]
    else:
        build_cmd = [NPM, "run", "build"]
        start_cmd = [NPM, "run", "start", "--", "-p", str(frontend_port)]
    log_path = os.path.join(ROOT, "tmp_smoke_build.log")
    with open(log_path, "w", encoding="utf-8", errors="replace") as log:
        build = subprocess.run(build_cmd, cwd=FRONTEND, env=build_env, stdout=log, stderr=log,
                               stdin=subprocess.DEVNULL, timeout=600)
    with open(log_path, encoding="utf-8", errors="replace") as log:
        tail = log.read()[-300:]
    step("frontend build", build.returncode == 0, "" if build.returncode == 0 else tail)
    if build.returncode != 0:
        return

    frontend = subprocess.Popen(
        start_cmd, cwd=FRONTEND, env=build_env, stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        start_new_session=not IS_WINDOWS)
    procs.append(frontend)
    status, body = wait_for(f"http://127.0.0.1:{frontend_port}/", 60)
    step("frontend / returns 200", status == 200, f"-> {status or body[:80]}")
    step("frontend page contains 'LearnDNA AI'", bool(body) and "LearnDNA AI" in body)


if __name__ == "__main__":
    try:
        main()
    finally:
        stop_all()
    print("SCAFFOLD GATE: " + ("FAIL" if failed else "PASS"))
    sys.exit(1 if failed else 0)
