# Change requests for the frontend owner (orchestrator)

DevOps did not edit `frontend/`. These are optional improvements for the free hosting setup, ordered by value. Behaviour verified before writing them is listed first.

## What already works (verified by reading code and by HTTP, not in a browser)
- When the learner opens `/session/<id>` and the backend no longer knows the token (database reset after a restart or spin-down), the API answers **401**. `client.ts` clears the stored token and throws `ApiError("unauthorized")`. `SessionDriver.tsx` then shows "Session not available. This session was not found in this browser tab, or it has expired. Start again to create a new one." with a "Back to the start" button.
- HTTP check: a stale token returns 401, an unknown session id with a valid token returns 404 (log: `deliverables/phase08a/smoke-test-local.log`).

## Request 1 (high value for judges): friendly message while the free server wakes up
Render's free service sleeps after 15 minutes idle and takes about one minute to wake. A request made during that time can fail in the browser (no CORS headers on Render's loading page), which `client.ts` turns into `ApiError("network_error", "Could not reach the server. Check your connection and try again.")`.
Change: on the home page and `/demo`, when a call fails with `network_error`, show: "The demo server is waking up. This can take about a minute on free hosting." and retry `GET {apiBaseUrl}/api/v1/health` every 5 seconds for up to 90 seconds. Re-enable the Start / Run both buttons when health returns 200. Keep the existing message after 90 seconds.
Acceptance: with the backend stopped, the page shows the waking-up text; after the backend starts, the page recovers without a manual reload. No change to API shapes.

## Request 2 (medium): expired session in the middle of a step
If the server restarts while a learner is inside a stage (for example submitting an answer), the inner view most likely shows the raw API message ("Missing, invalid or expired session token." or "Your session is no longer valid."), and the friendly page appears only after a reload (from code reading only; not reproduced in a browser).
Change: in the shared place that renders `ApiError`, when `err.code === "unauthorized"`, call the `refresh()` already passed down from `SessionDriver` (it re-runs `getSession`, which gets 401, sets `hasToken=false` and shows the "Session not available" page). For the two-student demo (`DemoView`/`DemoColumn`), show "The demo session expired because the server restarted. Run it again." with a button that calls `start()`.
Acceptance: restart the backend during a session; the next click ends on the "Session not available" page or the demo restart prompt, not on a raw error.

## Request 3 (low): say it once on the hosted site
Add one sentence on the home page footer or the session settings: "On this hosted demo, sessions are temporary and can disappear when the server restarts." Text only.

## Request 4 (low): do not silently fall back to localhost in production
`src/lib/config.ts` uses `http://localhost:8765` when `NEXT_PUBLIC_API_BASE_URL` is empty. On Vercel this would build "successfully" and then fail for every visitor. Suggest: when `process.env.NODE_ENV === "production"` and the variable is missing, throw during build (or render a visible configuration error). Until then, `scripts/smoke_deploy.py --frontend <url>` fails the check "frontend bundle contains the API base URL" if the variable was missing.

None of these block deployment.

