# Deployment plan (T24)
**Nothing is deployed. Deploying, creating accounts and pushing need explicit user approval.** Facts below were fetched on one day from the host's own docs. Anything not found there is UNVERIFIED.

## Recommendation
- **Frontend: Vercel Hobby.** Free, native Next.js 15 host, HTTPS by default. Hobby has no billing cycle and can pause a team that exceeds included usage, which is not a charge ([Hobby plan](https://vercel.com/docs/plans/hobby), [fair use](https://vercel.com/docs/limits/fair-use-guidelines)).
- **Backend: Render free web service, Docker runtime.** Free, 512 MB RAM, managed TLS, rollbacks, custom env vars ([Deploy for Free](https://render.com/docs/free), [pricing](https://render.com/pricing)). Cost: $0 for the free instance (750 free hours per month, one service uses about 744).
- Fallback if Render's 512 MB proves too small: Koyeb free (same 512 MB, needs a credit card). Local demo (design option A) stays the final fallback.
- Why not the others: Hugging Face Docker Spaces need a paid plan to create ([Spaces overview](https://huggingface.co/docs/hub/spaces-overview)), so not $0. Fly.io's Free plan covers $5 of usage per month "with a card", so $0 is not guaranteed ([pricing](https://fly.io/docs/about/pricing/)).

## Comparison
| | Vercel Hobby (frontend) | Render free | Koyeb free | HF Docker Space | Fly.io Free plan |
|---|---|---|---|---|---|
| Python / Docker | Next.js only here | Python native and Docker ([pricing](https://render.com/pricing)) | UNVERIFIED (docs page for runtimes not fetched) | Docker | UNVERIFIED |
| RAM | n/a | 512 MB | 512 MB, 0.1 vCPU, 2 GB SSD ([FAQ](https://www.koyeb.com/docs/faqs/pricing)) | 16 GB, 2 vCPU | UNVERIFIED |
| Sleep | none for static assets | Spins down after 15 min idle, about 1 min to wake | Sleeps after 1 h idle, cold start 1 to 5 s ([scale-to-zero](https://www.koyeb.com/docs/run-and-scale/scale-to-zero)) | Sleeps when unused | n/a |
| Disk | n/a | Ephemeral; SQLite lost on redeploy, restart, spin-down | UNVERIFIED (assume ephemeral) | Not persistent | UNVERIFIED |
| Outbound | n/a | Open except ports 25, 465, 587; high service-initiated traffic may suspend | UNVERIFIED | Ports 80, 443, 8080 only | UNVERIFIED |
| Custom headers, CORS | App sets them | App sets them (FastAPI) | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| HTTPS | yes | managed TLS | UNVERIFIED | yes | UNVERIFIED |
| Proxy headers | n/a | UNVERIFIED (not in fetched pages) | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Card needed | UNVERIFIED | UNVERIFIED | Yes ($29 hold, cancelled) | PRO plan | Yes |
| Terms | Commercial use on Hobby UNVERIFIED; fine for a hackathon demo | Free tier "not for production" | Free instance is one per organization | Paid to create | Paid beyond $5 |

## Environment variables (names only)
Backend (Render, Environment tab; secrets marked S):
- `LLM_MODE=rules_only` (default; `auto` or `model` only with a hosted provider)
- `ALLOWED_ORIGINS=<frontend URL, https, no trailing slash>`
- `TRUSTED_PROXY_HOPS=1` provisional for Render. UNVERIFIED: measure it (checklist). Never set above the real hop count.
- `DATABASE_PATH=data/learndna.sqlite3`, `SESSION_TTL_HOURS=24`, `MAX_MODEL_CALLS_PER_SESSION=60`, `MAX_MODEL_CALLS_PER_DAY=500`
- Optional: `LLM_BASE_URL=<hosted OpenAI-compatible URL>`, `LLM_API_KEY=<S>`, `LLM_MODEL=<model>`. The local FreeLLMAPI gateway at 127.0.0.1 is unreachable from Render and must not be used ([provider-check](../ai/provider-check.md)).

Frontend (Vercel, Production):
- `NEXT_PUBLIC_API_BASE_URL=<backend URL>`. Read at build time, so changing it needs a redeploy. Never put a secret in a `NEXT_PUBLIC_` variable.

Order: deploy backend, copy its URL into Vercel, deploy frontend, copy its URL into `ALLOWED_ORIGINS`, redeploy backend.

## Build and start commands
- Frontend (Vercel project root `frontend`): install `npm install`, build `npm run build`, framework preset Next.js. Local check: `npm.cmd run build`.
- Backend (Render, root `backend`, runtime Docker, health check path `/api/v1/health`):
  - Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT` (Render sets `PORT`; default 10000 is UNVERIFIED, so rely on `$PORT`).
  - Use one worker. The usage-cap reservation is atomic in SQLite, but one process keeps memory low.

## Backend Dockerfile outline (text only, file not created)
```
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN useradd -m -u 1000 app
WORKDIR /srv/backend
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt   # needs a prod/test split: pytest is pinned in requirements.txt
COPY --chown=app:app . .
RUN mkdir -p data && chown app:app data
USER app
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
```
Add a `.dockerignore` with `.venv*`, `.env*`, `__pycache__`, `data/`. Keep `tests/` in the image for the host PDF test, or run that test in a one-off build.

## SQLite and sessions
The database file resets on every redeploy, restart and spin-down. Learners lose in-progress sessions and their delete tokens. The built-in sample and demo recreate their sessions. State this on the demo page or in the pitch. Render Postgres is out of scope (free databases expire after 30 days).

## Rollback
1. Render: Events or Deploys tab, pick one of the two previous deploys and roll back (free services keep only these two, per [Deploy for Free](https://render.com/docs/free)).
2. Vercel: Deployments, promote the previous deployment (instant rollback; steps UNVERIFIED in detail).
3. If both fail: set `LLM_MODE=rules_only`, remove `LLM_API_KEY`, suspend the Render service, and fall back to the local demo.

## Pre-launch checklist
- [ ] User approves the host choice and the deployment in writing.
- [ ] Secrets only in host env settings. `git status` shows no `.env`, no `.kiro/skills`.
- [ ] Both keys that appeared in local work are revoked or rotated: the temporary FreeLLMAPI key and the Gemini key. Use new keys for any hosted provider and set them only in the host's secret store.
- [ ] Repository licence decision recorded ([license-check](license-check.md)). `pymupdf*` is absent from the image (fresh `pip install -r requirements.txt`). Licences of other pinned packages are not reviewed.
- [ ] In the container: `pytest tests/services -q -rs`. Confirms the Linux RLIMIT_AS 512 MB path, which is UNVERIFIED so far. Also confirm parent plus child fit in 512 MB RAM using the host's memory graph while parsing a 60-page PDF.
- [ ] Measure `TRUSTED_PROXY_HOPS`: send a request with a forged `X-Forwarded-For` and check which address the rate limiter records. Pick the value where the forged address is ignored.
- [ ] `GET <backend>/api/v1/health` returns 200 after a cold start. Note the wake time.
- [ ] CORS: browser call from the frontend URL succeeds, a call from another origin is refused.
- [ ] Playwright E2E and axe run against the deployed frontend URL.
- [ ] Rate limits trigger (HTTP 429) on the deployed host and per-session call caps hold.
- [ ] Delete-session works and the session is gone afterwards.
- [ ] Billing pages show $0 on both hosts.

## UNVERIFIED
- Render: default `PORT`, proxy header layout and hop count, whether a card is required, Linux RLIMIT_AS and 512 MB fit, outbound details beyond the quoted ports.
- Koyeb, Fly.io, HF: runtime, disk, outbound, proxy and CORS details not fetched.
- Vercel: commercial use under Hobby terms, card requirement, rollback steps.
- pypdf on layout-heavy PDFs and under Linux limits ([pypdf-evaluation](pypdf-evaluation.md)).
