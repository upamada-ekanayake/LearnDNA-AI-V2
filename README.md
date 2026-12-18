# LearnDNA AI V2

LearnDNA AI points to the most likely learning gaps behind a learner's mistakes and turns them into a short, personal practice path. It is a hackathon project: a working end-to-end demo, not a full product.

| | |
|---|---|
| Live demo | https://learn-dna-ai-v2.vercel.app |
| Backend health | https://learndna-api.onrender.com/api/v1/health (free hosting sleeps; open it a minute before use) |
| Demo video | `<add the link>` |

## Live demo
- App: https://learn-dna-ai-v2.vercel.app (open **Two-student demo**, then **Run both students**)
- API health: https://learndna-api.onrender.com/api/v1/health
- Hosted on free plans (Vercel and Render). The backend sleeps after about 15 minutes idle and takes about a minute to wake. Sessions are temporary and can disappear when the server restarts.
- AI mode reads your own PDF or text with Gemini on the free quota. Google may keep and review text sent on unpaid quota, so do not enter personal or confidential material. The built-in samples and the two-student demo work without any model.
## Problem

Two students give the same wrong answer. A score or a "wrong" mark cannot tell them apart, yet one student may have misread the problem and the other may hold a deep misconception. Giving both the same hint fixes neither.

## Key innovation: same wrong answer, different reasons

LearnDNA separates learners who made the same mistake for different reasons, in four steps:

1. **Reasoning analysis.** The learner writes how they got their answer. The system extracts the claims in that reasoning and checks each claim against the text.
2. **Discriminating probes.** The system picks follow-up questions that different hypotheses would answer differently, so each probe splits the candidates apart.
3. **Bayesian hypotheses.** Each candidate misconception has a prior and likelihoods. Evidence from the reasoning and the probes updates the posterior. The result shows estimated plausibility for each candidate, based on author-set priors (not calibrated confidence), and says when the evidence is too weak to separate the candidates.
4. **Independent transfer check.** After remediation, a new question that was not used in the diagnosis checks whether the gap actually closed.

LLM output is advisory. It is validated against a schema, and the rules-based path produces a result without any model.

## Features

- Concept graph with a baseline of what the learner already knows.
- Solve stage with reasoning capture, plus probe questions.
- Ranked misconception hypotheses with evidence and confidence ranges.
- Targeted remediation text, then a transfer question.
- Progress view across the session.
- **Two-student comparison:** two scripted learners who give the same wrong answer and end up with different hypotheses and different remediation. These are scripted demonstration personas and are labelled as such. They are not real student assessments.
- Sample material and optional PDF upload (parsed with `pypdf` in a child process with size limits).
- **Concept mapping (Phase 05):** concepts extracted from uploaded or pasted material are mapped to the built-in catalog by deterministic rules (aliases, context terms, formula patterns). Each concept shows one of three badges: "Diagnosis available", "Needs your confirmation" (ambiguous, you confirm only a candidate the mapper lists) or "Source-based learning only" (no built-in check, no diagnosis is claimed). Model suggestions are advisory and never decide the mapping.
- **Second family: Probability and Conditional Probability.** Causes: reversed conditional, wrong sample space, independence vs mutually exclusive, arithmetic slip. Built-in sample, generators, probes, lessons and a transfer problem on a new table. The two-student demo has a topic selector (gradient descent or probability).
- **Labs (assisted learning, never counted as mastery):** /lab (gradient descent: start, learning rate, correct or wrong direction, step, reset, table alternative) and /probability-lab.
- **Teach-back:** explain a concept in your own words and get structured feedback (rules first, optional validated model advice). It never counts as mastery and an unclear explanation stays unclear.
- Math notation is shown with a safe built-in renderer (no extra dependency) and a plain-text alternative.
- Per-session tokens, per-IP rate limits, and caps on model calls per session and per day.

## Product experience (Phase 06)
- New design system (indigo/violet tokens, shared components in `frontend/src/components/kit`), original brand mark, compact app shell with a stepper and mobile menu, product home page.
- Knowledge map with details panel and list alternative; tutor-style learning workspace; diagnosis evidence timeline; Learning DNA dashboard that shows only real API data.
- Two-student demo with a **Run both students** action that drives the real demo endpoints for gradient descent or probability.
- Session deletion lives in **Session settings** with a confirmation dialog.

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>Next.js UI :3000"] -->|"HTTP JSON + session token"| API["FastAPI API :8765<br/>api/ routers"]
    API --> Services["services/<br/>use cases"]
    Services --> Domain["domain/<br/>concept graph, Bayesian rules,<br/>misconception catalog"]
    Services --> Repo["repositories/<br/>SQLite file"]
    Services --> AI["ai/<br/>prompts, schemas, validators"]
    AI -.->|"optional, live AI mode"| LLM["OpenAI-compatible endpoint<br/>(Gemini primary, FreeLLMAPI optional)"]
    API --> PDF["PDF child process<br/>pypdf"]
```

Dependencies point inward: `api -> services -> domain`. The domain layer imports no web framework, database or LLM library. The LLM and the database sit behind interfaces so tests use fakes.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript (strict), Tailwind CSS 3.4, @xyflow/react 12 |
| Backend | Python 3.12, FastAPI 0.165, Pydantic 2.14, Uvicorn 0.54, networkx 3.7, httpx 0.28 |
| PDF | pypdf 7.4.0 |
| Storage | SQLite (single file) |
| Tests | pytest 9.2, Vitest 4, React Testing Library, Playwright 1.66 with axe-core |

Exact backend versions are pinned in `backend/requirements.txt`. Frontend versions are in `frontend/package.json`.

## Local setup

Prerequisites: Python 3.12, Node.js 22 or newer (the project was verified on Node 26), npm.

### Windows (PowerShell)

```powershell
# Backend
python -m venv backend\.venv-clean
backend\.venv-clean\Scripts\python.exe -m pip install -r backend\requirements.txt
Copy-Item .env.example backend\.env

# Frontend
cd frontend
npm.cmd install
$env:NEXT_PUBLIC_API_BASE_URL = "http://localhost:8765"
npm.cmd run build
cd ..

# End-to-end tests (optional)
cd tests\e2e
npm.cmd install
npx.cmd playwright install chromium
cd ..\..
```

### Linux / macOS

```bash
python3.12 -m venv backend/.venv-clean
backend/.venv-clean/bin/python -m pip install -r backend/requirements.txt
cp .env.example backend/.env

cd frontend
npm install
NEXT_PUBLIC_API_BASE_URL=http://localhost:8765 npm run build
cd ..

cd tests/e2e
npm install
npx playwright install chromium
cd ../..
```

### Run

Windows: double-click `START_LEARNDNA.bat` (see below), or run the two services by hand.

```powershell
# terminal 1
cd backend
.venv-clean\Scripts\python.exe -m uvicorn app.main:app --port 8765
# terminal 2
cd frontend
npm.cmd run start
```

Linux / macOS:

```bash
cd backend && .venv-clean/bin/python -m uvicorn app.main:app --port 8765
cd frontend && npm run start
```

Open http://localhost:3000. API health: http://localhost:8765/api/v1/health.

`NEXT_PUBLIC_API_BASE_URL` is inlined into the frontend at build time. Rebuild after changing it.

## Configuration

Copy `.env.example` to `backend/.env` and fill in values. `backend/.env` is ignored by git. Variable names:

| Name | Purpose |
|---|---|
| `LLM_MODE` | `rules_only` (default), `model`, or `auto` |
| `LLM_BASE_URL` | Base URL of an OpenAI-compatible endpoint. Gemini: `https://generativelanguage.googleapis.com/v1beta/openai` |
| `LLM_API_KEY` | Key for that endpoint (secret) |
| `LLM_MODEL` | Model id, for example `gemini-3.5-flash-lite` (write it without the `models/` prefix) |
| `ALLOWED_ORIGINS` | CORS origins, default the frontend on port 3000 |
| `MAX_MODEL_CALLS_PER_SESSION`, `MAX_MODEL_CALLS_PER_DAY` | Model call caps |
| `SESSION_TTL_HOURS` | Session lifetime |
| `TRUSTED_PROXY_HOPS` | Number of trusted reverse proxies for client IP |
| `DATABASE_PATH` | SQLite file (default `data/learndna.sqlite3` under `backend`) |
| `NEXT_PUBLIC_API_BASE_URL` | Frontend only: backend URL (default `http://localhost:8765`) |

Ports: backend 8765, frontend 3000. Only `NEXT_PUBLIC_` variables reach the browser. The LLM is called from the backend only.

## Built-in mode and live AI mode

**Built-in mode (`LLM_MODE=rules_only`, the default).** Everything runs locally with rule-based reasoning extraction and the Bayesian engine. No network or key is needed. The tests and the demo use this mode.

**Live AI mode (`LLM_MODE=model`).** The backend calls an OpenAI-compatible chat endpoint for concept extraction (pasted text and PDF), reasoning analysis and remediation text. Gemini is the primary provider. If `LLM_BASE_URL`, `LLM_API_KEY` or `LLM_MODEL` is missing, the backend logs which names are missing (never values) and starts in built-in mode.

Set up Gemini:
1. Create a free key at https://aistudio.google.com/apikey. Google AI Studio offers a free tier; check its current limits and data terms (the provider may keep and review text you send) before use.
2. Copy `.env.example` to `backend/.env` and set:
   ```
   LLM_MODE=model
   LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
   LLM_API_KEY=<your key>
   LLM_MODEL=gemini-3.5-flash-lite
   ```
3. Start the backend. `GET /api/v1/provider/status` should report `mode: "model"`.

Notes on live mode:
- The key is used only by the backend. The frontend never calls the provider and never sees the key; only `NEXT_PUBLIC_` variables reach the browser.
- `gemini-3.5-flash-lite` is the measured default: 10/10 repair-free on extraction and on reasoning parsing. `gemini-3.1-flash-lite` also passed. `gemini-2.5-flash` and `gemini-2.5-flash-lite` returned 404 for new keys, and `gemini-flash-latest` and `gemini-3.5-flash` were too slow and failed the bar. Tables and dates are in `docs/ai/provider-check.md`; real HTTP runs are in `docs/ai/model-check.md`.
- The free tier rate-limits bursts (HTTP 429; about 10 calls per minute was enough). The backend retries a rate-limited call once after the server's `Retry-After` (at most 10 s), then falls back.
- Optional alternative: any OpenAI-compatible gateway, such as a local FreeLLMAPI (`LLM_BASE_URL=http://localhost:3001/v1`, `LLM_MODEL=auto:fast-chat`). Nothing requires it. The FreeLLMAPI key exposed during development is no longer used and should be revoked.
- Model output is parsed against a schema. Claims that do not appear in the learner's text are dropped. If the model fails, times out or is unreachable, the app falls back to the rules path and shows a banner.
- Calls are capped per session and per day. Never paste keys into chat, code or screenshots.

## START_LEARNDNA.bat (Windows)

Run `START_LEARNDNA.bat` from the repository root. It:

1. checks for `backend\.venv-clean`, `frontend\node_modules` and a production build in `frontend\.next` (it builds with `NEXT_PUBLIC_API_BASE_URL=http://localhost:8765` if the build is missing);
2. checks ports 8765 and 3000. If something else already uses a port, it reports the PID and does not start that service or touch the process;
3. starts the backend and the frontend, each in its own titled window;
4. waits up to 60 seconds for `/api/v1/health` and for the frontend, then opens http://localhost:3000.

It uses `LLM_MODE` from `backend\.env`. Run `START_LEARNDNA.bat rules` to force `LLM_MODE=rules_only` for that run. To stop, close the two windows ("LearnDNA backend" and "LearnDNA frontend"). The launcher never kills processes.

## Demo instructions
No key and no model are needed.
1. Open the app and choose **Two-student demo** (`/demo`).
2. Pick a topic (gradient descent or probability) and press **Run both students**. Two scripted learners give the same wrong answer, and the app ranks different likely gaps and gives each a different lesson. These are demonstration personas, not real learners.
3. Or start from the home page, load the built-in sample and walk through the stages yourself: concept map, solve with reasoning, probes, diagnosis, lesson, transfer question, progress.
4. `/lab` and `/probability-lab` are optional hands-on labs. They never count as mastery.

Hosted version: the first request after 15 idle minutes takes about a minute while the free server wakes up, and sessions are lost when it sleeps or restarts. Use the built-in demo; it recreates its data in seconds.

## Deployment
Target (free tiers): frontend on Vercel (project root `frontend`), backend on Render (Docker, `render.yaml`), code on GitHub. Nothing is deployed by this repository's tooling; every step is manual.
- Step-by-step: `docs/deploy/DEPLOYMENT.md`. Checklist: `docs/deploy/RELEASE_CHECKLIST.md`. Platform limits with sources: `docs/deploy/PLATFORM_NOTES.md`. Dependency licenses: `docs/deploy/LICENSES.md`.
- Files: `render.yaml`, `backend/Dockerfile`, `backend/requirements-prod.txt`, `.dockerignore`, `.github/workflows/ci.yml` (lint, typecheck, tests and build only; no secrets, no deploy).
- Backend variables (names): `ALLOWED_ORIGINS` (exact frontend origin, required), `LLM_MODE` (`rules_only` by default), `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `MAX_MODEL_CALLS_PER_SESSION`, `MAX_MODEL_CALLS_PER_DAY`, `SESSION_TTL_HOURS`, `TRUSTED_PROXY_HOPS`, `DATABASE_PATH`, `PORT`. Frontend: `NEXT_PUBLIC_API_BASE_URL` (baked in at build time).
- Post-deploy test: `backend\.venv-clean\Scripts\python.exe scripts\smoke_deploy.py --api <backend-url> --frontend <frontend-url> --origin <frontend-url>`.
- Hosting limits: single instance and single worker; SQLite is on an ephemeral disk, so data is lost on restart, redeploy and sleep. Persistent storage needs a paid plan and is not used.

## Screenshots

Captured with Playwright against the built-in mode.

| Stage | Image |
|---|---|
| Home | ![Home](docs/screenshots/release-01-home.png) |
| Home on mobile (390 px) | ![Home mobile](docs/screenshots/release-02-home-mobile.png) |
| Diagnosis with evidence timeline | ![Diagnosis](docs/screenshots/release-03-diagnosis.png) |
| Gradient descent lab | ![Gradient lab](docs/screenshots/release-04-gradient-lab.png) |
| Conditional probability lab | ![Probability lab](docs/screenshots/release-05-probability-lab.png) |
| Two-student demo, gradient descent (scripted personas) | ![Demo GD](docs/screenshots/release-06-demo-gradient-descent.png) |
| Two-student demo, probability (scripted personas) | ![Demo probability](docs/screenshots/release-07-demo-probability.png) |
| A real PDF read in AI mode and mapped to the diagnosis catalog | ![AI PDF](docs/screenshots/release-08-ai-pdf-concept-map.png) |

## Testing

Backend (from `backend`):

```powershell
.venv-clean\Scripts\python.exe -m pytest -q
```

Frontend (from `frontend`):

```powershell
npm.cmd run test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
```

End to end and accessibility (from `tests/e2e`; build the frontend first with `NEXT_PUBLIC_API_BASE_URL=http://localhost:8765`):

```powershell
npx.cmd playwright test
```

Smoke gate (from the repository root; starts both services on free ports, runs a frontend build, checks both, stops both):

```powershell
backend\.venv-clean\Scripts\python.exe scripts\smoke.py
```

On Linux or macOS use `npm`, `npx` and `backend/.venv-clean/bin/python`. The default test runs never call a real model or the network: AI tests use a fake provider, and the end-to-end suite forces `LLM_MODE=rules_only`.

Fake-AI browser tests for uploaded material (deterministic fake provider, no network or keys; from `tests/e2e`):
```powershell
npx.cmd playwright test -c playwright.fake-ai.config.ts
```
### Optional live-model tests

`backend/tests/ai/test_live_prompt_injection.py` holds three harmless prompt-injection checks against the configured provider (Gemini or any OpenAI-compatible endpoint), covering extraction, reasoning parsing and remediation. They are opt-in and are skipped by default:

```powershell
$env:LEARNDNA_LIVE_TESTS = "1"
.venv-clean\Scripts\python.exe -m pytest tests\ai\test_live_prompt_injection.py -q -rs -s
Remove-Item Env:LEARNDNA_LIVE_TESTS
```

The tests skip themselves, and print the reason, when any of these is true:
- `LEARNDNA_LIVE_TESTS` is not `1`.
- `backend/.env` lacks `LLM_BASE_URL`, `LLM_API_KEY` or `LLM_MODEL`.
- The configured key is the FreeLLMAPI key exposed during development.
- The provider is unreachable.

They make about five real calls on your provider's free-tier quota. A rate limit or outage makes a test skip with the reason. They check the deterministic defenses: strict schemas, verbatim quotes, consistency computed by code, and output filtering. They do not show that a model can never be steered.

### Optional live-AI browser tests

Two extra Playwright specs in `tests/e2e/live/` run in a real browser against a real provider. They are not part of `npx playwright test`. Start the backend in model mode on 8765 and the built frontend on 3000 first (for example with `START_LEARNDNA.bat`), then:

```powershell
cd tests\e2e
npx.cmd playwright test -c playwright.live.config.ts
```

- `live-ai.spec.ts` pastes text with "Use AI model" selected, checks the model-built concept map, runs the sample flow with reasoning only (no step fields), checks the AI-generated lesson, and proves provider calls happened by reading `model_calls_used` from the session API. It skips itself when the backend is not in model mode.
- `provider-down.spec.ts` needs `LEARNDNA_PROVIDER_DOWN=1` and a backend started with an unreachable `LLM_BASE_URL` (for example `http://127.0.0.1:9/v1`). It checks that the page explains that the AI model could not be reached, offers the sample, and finishes the learning flow in built-in mode with no server errors.

They write `live-*.png` screenshots to `docs/screenshots/` and make a handful of real provider calls.
## Limitations

- The misconception catalogs cover two families only: gradient descent and conditional probability. Other concepts in uploaded material stay source-based learning.
- Concept mapping is rule-based; unusual wording or notation may map as unsupported or ambiguous.
- Teach-back feedback is rules-based first; model advice is advisory.
- Uploaded-material end-to-end tests use a deterministic fake provider, not a real model.
- Priors and likelihoods are estimated by the authors. They have not been fitted to real learner data.
- The comparison personas are scripted. Results on them show how the method behaves, not how it performs on real students.
- Storage is one SQLite file. There is no multi-user scaling.
- There is no authentication beyond per-session tokens.
- In model mode, quality depends on the provider and model. Free-tier Gemini rate-limits bursts and model availability for new keys changes.
- `pypdf` is weaker than heavier parsers on complex layouts such as multi-column or scanned pages.
- Deployed on free Vercel and Render plans (see Live demo). Verification: local suites plus a smoke test and browser checks against the public URLs. Chromium only; Firefox and Safari not tested.
- Without a model (`rules_only`), pasted or uploaded material cannot be turned into a concept map; the built-in samples and the two-student demo work without one.

## Security notes

- Secrets live only in `backend/.env`, which git ignores. `.env.example` has names only.
- Sessions use tokens. Requests are rate limited per IP, and CORS is limited to `ALLOWED_ORIGINS`.
- Logs redact secrets and do not record learner answers.
- Learner text is treated as untrusted data. Prompts wrap it in a random delimiter and output is schema-validated. This reduces prompt-injection risk. It does not remove it, so model output stays advisory.
- Uploads are size-limited and parsed in a child process.
- Details and open items: `docs/security/review.md`.

## Documentation

`docs/README.md` indexes the setup notes. Deployment notes, the dependency licence check and the pypdf evaluation are in `docs/deploy/`.

## License

MIT, see [LICENSE](LICENSE). The dependency licence review is in `docs/deploy/license-check.md`.
