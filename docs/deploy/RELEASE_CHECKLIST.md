# Release checklist

Tick each item yourself. Items marked (agent-checked) were run by the DevOps agent on 2026-12-17 locally on Windows; the rest need you or the hosts.

## Secrets and repository
- [ ] The Gemini key exposed earlier is **revoked** in Google AI Studio and a new key exists (never pasted into chat).
- [ ] `git status` shows no `backend/.env`, no `.env.*` (except `.env.example`), no `*.sqlite3`, no `deliverables/` and no `.kiro/skills` staged.
- [ ] `.env.example` has names only (agent-checked: placeholder values only).
- [ ] QA/security review in `docs/security/` is read, and any Critical or High item is closed.
- [ ] Git history scanned for keys by the QA agent (not done by DevOps).
- [ ] Repository visibility is changed to public only by you, after the two items above.
- [ ] `LICENSE` is MIT. `docs/deploy/LICENSES.md` has no blocking license (agent-checked).

## Build and tests
- [ ] CI green on GitHub after the first push (`.github/workflows/ci.yml`: backend pytest, frontend lint, typecheck, vitest, build). **Not yet run on GitHub.** Possible first-run surprise: backend tests are written on Windows and now run on Linux for the first time.
- [ ] Local: `backend\.venv-clean\Scripts\python.exe -m pytest -q` (from `backend`) and `npm.cmd run lint`, `typecheck`, `test`, `build` (from `frontend`). Orchestrator re-runs these.
- [ ] Production-style local smoke passed (agent-checked): `deliverables/phase08a/smoke-test-local.log`.

## Backend (Render)
- [ ] Service created from `render.yaml`, plan **Free**, instance count 1.
- [ ] `ALLOWED_ORIGINS` is the exact Vercel origin (https, no trailing slash, no `*`).
- [ ] `LLM_MODE=rules_only` for the first deploy.
- [ ] `/api/v1/health` returns `status: ok`; `pdf_upload` is `enabled`.
- [ ] Logs show no stack trace at startup; no secret in logs.

## Frontend (Vercel)
- [ ] Root Directory `frontend`; `NEXT_PUBLIC_API_BASE_URL` is the Render URL (https, no trailing slash).
- [ ] Redeployed without build cache after any change to that variable.
- [ ] Production address copied into `ALLOWED_ORIGINS`.

## Smoke test
- [ ] `scripts\smoke_deploy.py` prints `RESULT: ALL PASSED` against the hosted URLs.
- [ ] Manual browser pass (see DEPLOYMENT.md section 4), including both two-student demos and the sample flow, in a private window.
- [ ] Second device on another network works at the same time (rate-limit client IP check, DEPLOYMENT.md "Rate limiting").

## Model mode (optional)
- [ ] Built-in mode passes first. Then `LLM_API_KEY` added in Render, `LLM_MODE=model`, `/api/v1/provider/status` shows `model`.
- [ ] One pasted-text run works. Provider failure still lets the sample and demo finish (banner shown).

## Demo day
- [ ] Health URL opened 1 to 2 minutes before the demo; demo run once just before presenting.
- [ ] Local fallback (`START_LEARNDNA.bat`) tested.
- [ ] README placeholders (live URL, video) filled in.
- [ ] Submission text states: temporary hosted storage, built-in mode default, scripted personas are demonstrations, hypotheses are probabilistic and advisory.

## Open items (not verified)
See "UNVERIFIED" lines in `PLATFORM_NOTES.md` and the last section of `DEPLOYMENT.md`.
