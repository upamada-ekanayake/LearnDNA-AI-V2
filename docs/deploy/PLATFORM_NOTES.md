# Platform notes: Vercel and Render

Fetched on **2026-12-17** (machine clock) from the vendors' own documentation. Anything marked UNVERIFIED was not found in the pages read. Limits change; re-check before relying on them.

## Render (backend, free Web Service)

| Topic | Finding | Source |
|---|---|---|
| Cost | Free plan, $0/month, 512 MB RAM, less than 1 CPU | https://render.com/pricing |
| Idle spin-down | Spins down after 15 minutes without inbound traffic. Spins up on the next HTTP request. Takes about one minute. Browsers see a loading page meanwhile | https://render.com/docs/free |
| Filesystem | Ephemeral. Local files (including SQLite) are lost on redeploy, restart **and spin-down** | https://render.com/docs/free |
| Persistent disk | Not available on Free. Paid plans only | https://render.com/docs/free |
| Free Postgres | Expires 30 days after creation (not used here) | https://render.com/docs/free |
| Instance hours | 750 free hours per workspace per month. Spun-down services do not use hours. Exhausting them suspends Free services until next month | https://render.com/docs/free |
| Scaling | Free web services cannot scale beyond one instance | https://render.com/docs/free |
| Restarts | Render may restart a Free service at any time | https://render.com/docs/free |
| Outbound traffic | Ports 25, 465, 587 blocked. A Free service that makes an uncommonly high volume of outbound traffic (external APIs count) may be suspended | https://render.com/docs/free |
| Bandwidth and builds | Included amounts apply. Without a payment method Render suspends Free services (bandwidth) or disables new builds (build minutes) for the rest of the month rather than charging | https://render.com/docs/free |
| Shell and one-off jobs | Not available on Free | https://render.com/docs/free |
| Port binding | Bind to host `0.0.0.0`. Use the `PORT` environment variable. Default `PORT` is `10000` | https://render.com/docs/web-services |
| Health check | Set `healthCheckPath` in the Blueprint. HTTP check passes on a 2xx or 3xx response within five seconds | https://render.com/docs/health-checks |
| Blueprint file | `render.yaml` at repo root. Fields used: `type`, `runtime: docker`, `plan: free`, `region`, `dockerfilePath`, `dockerContext`, `healthCheckPath`, `autoDeployTrigger`, `numInstances`, `envVars` (`value`, `sync: false`). `sync: false` prompts for the value in the dashboard when the Blueprint is created | https://render.com/docs/blueprint-spec |
| Docker | Build from a Dockerfile in the repo | https://render.com/docs/docker |
| Client IP behind Render's proxy | **UNVERIFIED.** No page read states which `X-Forwarded-For` entries Render adds. See "Rate limiting and TRUSTED_PROXY_HOPS" in DEPLOYMENT.md | not found |
| Credit card required for Free | **UNVERIFIED** in the pages read. If Render asks for a card, stop and tell the project owner (no paid services without approval) | not found |

## Vercel (frontend, Hobby plan)

| Topic | Finding | Source |
|---|---|---|
| Monorepo subdirectory | Import the repository and set the project's **Root Directory** (here `frontend`) in the dashboard. One project per directory | https://vercel.com/docs/monorepos |
| Env vars apply to new deployments only | Changing a variable does not change the running deployment. Redeploy | https://vercel.com/docs/environment-variables |
| `NEXT_PUBLIC_` variables | Inlined into the client bundle **at build time**. A change needs a new build | https://vercel.com/docs/environment-variables |
| Hobby plan | Free plan with included usage. Details of limits are on the plan page | https://vercel.com/docs/plans/hobby |
| Hobby commercial-use terms | **UNVERIFIED** in the page text read. Fine for a hackathon demo; re-read the terms before any commercial use | not found |
| Node.js version on Vercel | Not confirmed from the pages read. The project builds on Node 22 and 26 locally; CI uses 22. Set Node 22.x in Project Settings if the build complains | UNVERIFIED |
| `vercel.json` | Not needed. Next.js is auto-detected and the Root Directory is a dashboard setting. No `frontend/vercel.json` was created | https://vercel.com/docs/monorepos |

## GitHub Actions
`ci.yml` uses `actions/checkout@v4`, `actions/setup-python@v5`, `actions/setup-node@v4` by major tag (not commit SHA) and `ubuntu-24.04`. Action versions were not re-verified online in this step. The workflow has not run on GitHub yet (nothing was pushed). Its commands were run locally on Windows only.

## Finding from local testing (affects redeploys)
`next build` reused a stale webpack cache and kept the **old** `NEXT_PUBLIC_API_BASE_URL` (localhost:8765) after the variable changed to localhost:8780. The cache had to be moved aside to get a correct bundle. On Vercel, if you change `NEXT_PUBLIC_API_BASE_URL`, redeploy with **"Use existing Build Cache" turned off** and confirm the bundle with `scripts/smoke_deploy.py --frontend ...` (check "frontend bundle contains the API base URL"). Whether Vercel's build cache behaves the same way is UNVERIFIED; the precaution costs nothing.
