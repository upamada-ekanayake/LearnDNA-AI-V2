# LearnDNA AI V2: run steps (Windows PowerShell)
Project overview, architecture, setup for Windows and Linux/macOS, configuration, limitations and screenshots are in the root [README.md](../README.md). On Windows, `START_LEARNDNA.bat` in the repository root starts both services. Licence check: [deploy/license-check.md](deploy/license-check.md). The steps below are the short command reference.

## Backend
```
cd backend
.venv-clean\Scripts\python.exe -m uvicorn app.main:app --port 8765
.venv-clean\Scripts\python.exe -m pytest -q
```
Health: http://localhost:8765/api/v1/health

`backend\.venv-clean` is the project environment (isolated, packages from `backend/requirements.txt`). The older `backend\.venv` uses system packages and is not used.

## Frontend
```
cd frontend
npm.cmd install
npm.cmd run dev        # http://localhost:3000
npm.cmd run test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
```
Set `NEXT_PUBLIC_API_BASE_URL` (default http://localhost:8765).

## Scaffold gate
```
backend\.venv-clean\Scripts\python.exe scripts\smoke.py
```

## End to end
```
cd tests\e2e
npm.cmd install
npx.cmd playwright install chromium
npx.cmd playwright test
```
