# Deployment guide: Render (backend) + Vercel (frontend)

Nothing in this repository deploys by itself. Every step below is manual and needs your approval and your accounts. Use free plans only. If any screen asks for a payment method or a paid plan, stop.

Files: `render.yaml` (backend Blueprint), `backend/Dockerfile`, `backend/requirements-prod.txt`, `.github/workflows/ci.yml` (checks only), `scripts/smoke_deploy.py` (post-deploy test). Platform facts and sources: `PLATFORM_NOTES.md`.

## 0. Before anything
1. **Rotate the Gemini key** in https://aistudio.google.com/apikey (revoke the exposed one). Keep the new key out of chat, files and screenshots. You only need it in step 4 if you want model mode.
2. Push the code to GitHub yourself (nothing was pushed or committed by the agents). Check `git status` shows no `.env` file and no `*.sqlite3` before you commit. `.gitignore` already excludes them.
3. Decide the Vercel project name first, for example `learndna-ai`. Its address will be `https://learndna-ai.vercel.app` (the final address is shown by Vercel; the name may get a suffix if taken).

## 1. Render: create the backend
1. https://dashboard.render.com, sign in with GitHub, **New > Blueprint**, select the repository, branch `main`. Render reads `render.yaml` and proposes one web service `learndna-api`, Docker runtime, **Free** plan, region Oregon, health check `/api/v1/health`.
2. Render asks for `ALLOWED_ORIGINS` (marked as a prompt in the Blueprint). Enter your expected Vercel address, no trailing slash, https, for example `https://learndna-ai.vercel.app`. If you do not know it yet, enter `http://localhost:3000` and change it in step 5.
3. Confirm **Free** and create. The first build takes several minutes. When it is live, copy the service URL, for example `https://learndna-api.onrender.com`.
4. Open `https://<render-url>/api/v1/health`. Expected JSON: `{"status":"ok","version":"0.1.0","pdf_upload":"enabled","catalogs":{...}}`. The first request after a sleep can take about a minute.

Environment variables the service uses (names only; defaults are set by `render.yaml`):

| Name | Value in `render.yaml` | Notes |
|---|---|---|
| `ALLOWED_ORIGINS` | prompt | Exact Vercel origin, https, no trailing slash, no wildcard. The app refuses to start if it is missing, empty or `*`. Several origins: comma-separated |
| `LLM_MODE` | `rules_only` | Built-in mode. Judges never depend on Gemini |
| `LLM_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/openai` | Used only in model mode |
| `LLM_MODEL` | `gemini-3.5-flash-lite` | Used only in model mode |
| `LLM_API_KEY` | not in the file | Secret. Add by name in the dashboard (Environment tab) only when switching to model mode |
| `MAX_MODEL_CALLS_PER_SESSION` | `60` | Cap per session |
| `MAX_MODEL_CALLS_PER_DAY` | `200` | Cap for the whole server (protects the free Gemini quota; the code default is 500) |
| `SESSION_TTL_HOURS` | `24` | |
| `TRUSTED_PROXY_HOPS` | `1` | See "Rate limiting" below |
| `DATABASE_PATH` | `/srv/backend/data/learndna.sqlite3` | Ephemeral on the free plan |
| `PORT` | `10000` | Render's default. The container binds `0.0.0.0:$PORT` |

## 2. Vercel: create the frontend
1. https://vercel.com, sign in with GitHub, **Add New > Project**, import the repository.
2. **Root Directory: `frontend`** (click Edit next to Root Directory). Framework preset: Next.js (auto-detected). Leave build and install commands at defaults.
3. **Environment Variables** (Production, and Preview if you use previews): `NEXT_PUBLIC_API_BASE_URL` = the Render URL from step 1, https, **no trailing slash**. Never put a secret in a `NEXT_PUBLIC_` variable.
4. Deploy. Copy the production address.

## 3. Match the two sides
If the Vercel address differs from what you entered in step 1.2: Render dashboard > `learndna-api` > Environment > edit `ALLOWED_ORIGINS` to the exact Vercel origin > Save (Render redeploys). Only the origin counts: scheme + host, no path, no trailing slash. `https://a.vercel.app/` does not match.

If you ever change `NEXT_PUBLIC_API_BASE_URL`: Vercel > Deployments > Redeploy with **"Use existing Build Cache" turned off**. The value is baked into the build, and a stale build cache kept the old value in local testing.

## 4. Smoke test (about 3 minutes)
From the repository root in Windows PowerShell:
```powershell
backend\.venv-clean\Scripts\python.exe scripts\smoke_deploy.py --api https://<render-url> --frontend https://<vercel-url> --origin https://<vercel-url>
```
Expect `RESULT: ALL PASSED` (health, CORS allowed and rejected origin, 401/404 behaviour, both two-student demos, frontend pages, API URL baked into the bundle). It waits up to 120 s for a sleeping backend. It creates temporary demo sessions on the server and prints no tokens.

Then in a browser (private window), by hand:
- [ ] Home page loads, no console errors about CORS or `localhost`.
- [ ] `/demo`: **Run both students** finishes for Gradient descent and for Probability.
- [ ] Start the sample flow from the home page to the end (diagnosis, lesson, transfer question).
- [ ] `/lab` and `/probability-lab` open.
- [ ] Paste a short text: in built-in mode the backend cannot extract concepts (job error `extraction_unavailable`). Check what the page tells the learner; this is expected behaviour (see Limitations).
- [ ] Open `https://<render-url>/api/v1/provider/status`: `mode` is `rules_only`.

## 5. Optional: switch to Gemini model mode
Only after the key is rotated and the built-in demo passes.
1. Render > `learndna-api` > Environment: add `LLM_API_KEY` (paste the new key there, nowhere else). Change `LLM_MODE` to `model`. Save; Render redeploys.
2. Check `https://<render-url>/api/v1/provider/status`: `mode` is `model`. If a name is missing the app logs the missing **names** and stays in `rules_only`.
3. If Gemini fails or is rate limited, the app falls back to the built-in path and shows a banner. To go back: set `LLM_MODE=rules_only`.
Do not switch to model mode right before the demo without testing it; the built-in two-student demo needs no model either way.

## 6. Before the demo: cold start
- A sleeping free service takes about a minute to wake, and **all data is lost on every sleep, restart or redeploy**. Open `https://<render-url>/api/v1/health` one to two minutes before the demo and again right before it. Keep the tab open; idle time of 15 minutes sends it back to sleep.
- Run the demo end to end once, immediately before presenting. Sessions made earlier will be gone if the service slept in between.
- Optional (your choice, not set up here): a free uptime pinger such as UptimeRobot calling the health URL every 5 minutes keeps the service awake. That needs an account at a third party, and one always-on free service uses about 744 of the 750 free hours per month.
- Have the local launcher (`START_LEARNDNA.bat`) ready as a fallback.

## Optional: build and run the image locally (not done yet)
Docker is installed on this machine, but the Docker Desktop engine was not running, so `backend/Dockerfile` has **never been built**. If you want proof before Render builds it, start Docker Desktop, then from the repository root:
```powershell
docker build -t learndna-api backend
docker run --rm -p 8790:10000 -e ALLOWED_ORIGINS=http://localhost:3100 -e LLM_MODE=rules_only learndna-api
backend\.venv-clean\Scripts\python.exe scripts\smoke_deploy.py --api http://localhost:8790 --origin http://localhost:3100
```
Stop the container with Ctrl+C. Nothing here pushes an image.

## Rate limiting and TRUSTED_PROXY_HOPS
The backend limits requests per client IP (120 requests per minute overall, 10 session creations per minute). It reads the client IP from `X-Forwarded-For` only when `TRUSTED_PROXY_HOPS` is above 0, taking the entry `hops` from the right (`parts[-hops]`). With `0` it uses the socket address, which on Render is the proxy, so all visitors would share one limit of 120 requests per minute. Several judges at once could then see "Too many requests".
`render.yaml` sets `1`: the nearest proxy appends the address it saw, and that is the last list entry. A visitor cannot forge it, because anything they send comes before the entry the proxy appends.
**UNVERIFIED:** Render's documentation pages read do not state what Render puts in `X-Forwarded-For` (and whether a CDN adds a second entry). Check after deploy: run the smoke test from your computer while a second device on another network opens the site. If the second device sees HTTP 429 caused by your traffic, the app is keying everyone to one address; tell the developer, who must change the value (a higher value picks an earlier entry in the list). Never set it above the real number of proxies.

## Limitations (say these honestly in the submission)
- **Storage is temporary.** SQLite lives on an ephemeral disk. Restart, redeploy and the 15-minute sleep wipe all sessions. The built-in demo and the sample recreate their data in seconds. The learner sees "Session not available / expired" and can start again (see `FRONTEND_REQUESTS.md` for optional improvements).
- Persistent disk needs a paid Render plan. Free Render Postgres expires after 30 days and is not used. No paid service was added.
- One instance, one worker: required by the SQLite file and the in-process rate limiter.
- Cold start of about one minute after 15 idle minutes.
- In built-in mode (`rules_only`) uploaded PDFs are parsed but concept extraction needs a model, so the job ends with error `extraction_unavailable`. This was observed with a 10 MB, 60-page PDF in a local test.
- **PDF memory:** a local test with a 10.0 MB, 60-page PDF (the maximum allowed) peaked at 122 MiB resident memory for the server plus its PDF child processes on Windows (`deliverables/phase08a/pdf-memory-measurement.log`, `scripts/measure_pdf_memory.py`). Up to two PDF children can run at once, so expect roughly 150 to 200 MiB, under the 512 MB limit. Not measured inside a Linux container.
- Gemini free tier rate-limits bursts; the app falls back to built-in mode.
- Not verified on a real host yet: Docker build, Linux memory-limit behaviour of the PDF worker, Render's proxy headers, real browser CORS from Vercel.

