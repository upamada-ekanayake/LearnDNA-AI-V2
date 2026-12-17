# Security and accessibility review (T22, R15 and R16)

Newest results: see "Browser, audit and fix results" at the end. Earlier UNVERIFIED notes about the browser, vitest, build and audit are superseded by it.

Scope: static review plus the backend suite. Browser, Playwright, `npm test` and `npm build` could not run in this sandbox (node child processes hang), so those items are UNVERIFIED. No source was edited. No `.kiro/skills` script was run. No secret values were printed.

Re-run (Workstream A, 2026-12-15): the OS sandbox was still active for this agent. `typecheck` passed (exit 0) and `lint` passed (0 errors, 1 warning in `frontend/scripts/sandbox-preload.cjs:14`). Any node child process with piped stdio still hangs the parent (`spawn(process.execPath, ['-e', ...])` with default pipes froze, even its own `setTimeout`; `stdio: 'inherit'` worked). So `vitest run` (also with `--pool=threads` and the preload), `next build`, Playwright, and the screenshots stay UNVERIFIED. `npm audit --json` in `frontend/` failed with `getaddrinfo ENOTFOUND registry.npmjs.org` (network blocked), so audit is UNVERIFIED too. D3 stays open.

Full backend run, from `backend/`: `.venv-clean\Scripts\python.exe -m pytest -q -p no:cacheprovider`
Result: `528 passed, 14 skipped`. All 14 skips are PDF child-process and memory-limit tests: "sandbox blocks child-process creation or Job Object/RLIMIT limits (capability probe failed)" (`tests/services/test_pdf_worker.py:107,116,123,129,...`, `tests/services/test_ingest.py:154`).
Frontend: `node node_modules/typescript/bin/tsc --noEmit` exit 0 (no output). `node node_modules/eslint/bin/eslint.js .` exit 0 (no output).

| # | Check | Result |
|---|---|---|
| 1 | Secrets | PASS |
| 2 | Logging | PASS |
| 3 | Upload abuse | PASS (PDF limits UNVERIFIED here) |
| 4 | Prompt injection | PASS as defense-in-depth only |
| 5 | Concurrent caps | PASS |
| 6 | CORS | PASS |
| 7 | Token handling | PASS (one low note) |
| 8 | Purge and delete | PASS |
| 9 | Rendering | PASS |
| 10 | Banned wording | PASS |
| 11 | Third-party skills | PASS |
| 12 | Dependencies | PASS with notes |
| 13 | Accessibility | static PASS, browser checks UNVERIFIED |

## 1. Secrets: PASS
- `Select-String` over `backend/app`, `backend/tests`, `frontend/src`, `scripts`, `tests/e2e` (excluding node_modules, .venv*, lockfiles) for `sk-[A-Za-z0-9]{10,}`, `AKIA[0-9A-Z]{12,}`, `ghp_[A-Za-z0-9]{20,}`, `BEGIN (RSA |EC )?PRIVATE KEY`, `api_key = "<literal>"`: zero matches.
- `git check-ignore -v .env` -> `.gitignore:2:.env`. `git ls-files | Select-String '^\.env'` -> no output (not tracked).
- `.env.example` was checked by name and value length only. `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` are empty. Other values are short non-secret settings. Not copied here.
- Caveat: `git ls-files` currently lists almost nothing (`git status` shows everything untracked), so "not tracked" is trivially true. Re-run before the first commit (T25).

## 2. Logging: PASS
- Every logger call in `backend/app` (grep `logger\.|log\.(info|warning|error|debug)`):
  `api/errors.py:61` (error id and exception type only), `repositories/catalog.py:102`, `repositories/usage.py:49,62`, `main.py:62,72` (counts and exception type). None include a body, reasoning, answer or material.
- `tests/api/test_responses.py::test_reasoning_never_logged` is in the passing 528.

## 3. Upload abuse: PASS (PDF limit tests UNVERIFIED)
- Passing: `test_pdf_wrong_magic_is_415`, `test_pdf_wrong_content_type_is_415`, `test_pdf_oversize_is_413`, `test_pdf_upload_disabled_returns_503`, `test_read_limited_rejects_oversize_early`, `test_wrong_magic_bytes_rejected_before_worker`, `test_oversize_pdf_rejected`, `test_unsupported_platform_fails_closed`, `test_spawn_failure_fails_closed`, `test_worker_modules_never_use_pickle_or_object_pipe_calls`.
- UNVERIFIED: the real-child tests (61 pages, timeout kill, memory limit, 2 MB pipe, text cap) were skipped by the capability probe. Run them on the Linux host (T24).
- Caveat, `backend/app/api/material.py:83-90` and `:58-70`: the size check uses the `Content-Length` header. A multipart request with chunked transfer encoding has no header, so `request.form()` parses and spools the body before `read_limited` runs (the 10 MB limit applies to the extracted file, not to the spooled request). The JSON path is safe (`:92-96` counts streamed bytes). Mitigation: the reverse proxy should cap request body size (for example nginx `client_max_body_size`) and reject chunked uploads on the upload route. See defect D1.

## 4. Prompt injection: defense-in-depth, not proven prevention
- `backend/app/ai/structured.py:83-91`: per-call `secrets.token_hex(6)` tag `data-<hex>`; the tag is stripped from untrusted text before wrapping; names are filtered to alphanumerics, `_` and `-`; the system prompt gets the tag through `PLACEHOLDER`.
- `Select-String '<data|</data' backend\app\ai\prompts\*.md` -> no matches (no fixed tag).
- Model output is never executed: grep for `\beval\(|\bexec\(|os\.system|pickle|shell=True` in `backend/app` -> only a comment in `services/pdf_worker.py:3`. Output goes through Pydantic schema validation, one repair attempt, then a fallback (`structured.py:97+`).
- Source claims are re-checked by code (covered by `tests/ai` extraction and reasoning tests, which passed).
- Limits: a 48-bit random delimiter and a schema do not stop a model from being talked into a wrong but schema-valid answer. Treat LLM output as advisory (product rule). No test uses a live model, so real-model injection resistance is UNVERIFIED.

## 5. Concurrent caps: PASS
All passed: `test_50_threads_cap_10_both_scopes`, `test_two_processes_cap_10_exactly_10`, `test_sequential_cap`, `test_failed_day_reservation_does_not_charge_session`, `test_failed_session_reservation_does_not_charge_day`, `test_cap_of_zero_or_less_allows_none[...]`, `test_every_provider_call_is_reserved_including_retry_and_repair`, `test_reserver_refusal_raises_model_unavailable_with_no_provider_call`.

## 6. CORS: PASS
- `backend/app/main.py:139-142`: `allow_origins=settings.allowed_origins`, methods GET, POST, PUT, DELETE, OPTIONS, headers `X-Session-Token`, `X-Session-Token-A`, `X-Session-Token-B`, `Content-Type`. No `allow_credentials`, no wildcard.
- `backend/app/core/settings.py:31-35`: startup fails if the list is empty or contains `*`.
- `tests/core/test_app.py::test_unknown_origin_gets_no_cors_header` passes.

## 7. Token handling: PASS
- `backend/app/repositories/sessions.py:19` stores `sha256` only; `:67-68` looks up by hash and uses `hmac.compare_digest`.
- `frontend/src/lib/session-store.ts:1,9`: `sessionStorage` only. grep `localStorage` in `frontend/src` -> only the comment on line 1.
- grep `router.push|router.replace|?token|#token`: `StartPage.tsx:54` pushes `/session/${session_id}` (the session id, not the token), `SessionDriver.tsx:100` pushes `/`. No token in a URL.
- Low note: the session id is in the URL and the token is a separate header, which is the intended design.

## 8. Purge and delete: PASS
Passed: `test_delete_removes_all_rows_and_usage`, `test_purge_removes_expired_sessions_and_old_day_rows`, `test_delete_session_204_then_401`, `test_lifespan_starts_and_cancels_purge_task`. Purge failure logs the exception type only (`main.py:72`).

## 9. Rendering: PASS
- `frontend/src/components/Markdown.tsx:19-37`: `skipHtml`, `disallowedElements={["img"]}`, `urlTransform={safeUrl}` (http and https only), links get `rel="noopener noreferrer"`.
- grep `dangerouslySetInnerHTML|innerHTML` in `frontend/src` -> no matches. Source quotes are rendered as React text.
- UNVERIFIED: the component tests (`components.test.tsx`) were not run (vitest cannot run here).

## 10. Banned wording: PASS
Case-insensitive whole-word grep for `diagnosed|proven|certain|guaranteed` in `frontend/src` (non-test) and `backend/app/domain` (including `catalog/*.json`): one match, `backend/app/domain/wording.py:6`, the banned-word list itself.

## 11. Third-party skills: PASS
`git check-ignore -v .kiro/skills/x skills-lock.json` -> `.gitignore:80:.kiro/skills/` and `.gitignore:81:skills-lock.json`. Nothing under them is tracked. `git status --short` shows `.kiro/` as untracked as a whole, so `.kiro/skills` must stay excluded when the user stages `.kiro/` (D4).

## 12. Dependencies: PASS with notes
- Backend `requirements.txt`: the ten packages in `design.md` section 2, all pinned with `==`. No extras.
- `tests/e2e/package.json`: `@playwright/test`, `@axe-core/playwright` plus `typescript` and `@types/node`. Matches the design (the last two are tooling).
- `frontend/package.json` has runtime packages as designed (`next`, `react`, `react-dom`, `@xyflow/react`, `react-markdown`). Extras beyond the design table (all dev tooling): `eslint`, `eslint-config-next`, `@eslint/eslintrc`, `postcss`, `autoprefixer`, `@vitejs/plugin-react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `@types/*`. They are needed by lint, Tailwind and vitest, but are not in the design list. Record the approval.
- Frontend versions use `^` ranges, not pins (the lockfile pins them). `npm audit` was not run (needs approval and network).

## 13. Accessibility (static only)
- Labels: 15 `<label>/htmlFor` against 15 `<input|textarea|select>` in non-test `.tsx`. PASS (count only, one-to-one pairing not individually checked).
- Live regions: `aria-live` or `role="status|alert"` present in every feature view (assess, baseline, demo, diagnosis, graph, profile, remediation, session, start, teach, transfer). `aria-describedby` used in 9 places.
- Focus management: `.focus()` or `tabIndex` in `StepHeader.tsx:27,56`, `ConceptPanel.tsx`, `GraphView.tsx:141,175`, `SessionDriver.tsx:83`.
- `globals.css`: `:focus-visible` rule and `@media (prefers-reduced-motion: reduce)` present.
- 44 px targets: 20 uses of `min-h-[44px]`-style classes. Not every button was checked (D3).
- UNVERIFIED (browser cannot run): keyboard-only navigation, 320 px layout, 200% zoom reflow, contrast ratios (including the graph colors and `text-blue-800` links), axe-core scan, screen reader announcements, "no color-only status" in `HypothesisChart` and the graph. Run `tests/e2e` and a manual pass on a machine where the browser works.

## Defects and open items

| ID | Severity | Where | Issue and suggested fix |
|---|---|---|---|
| D1 | Medium | `backend/app/api/material.py:58-90` | Chunked multipart upload bypasses the `Content-Length` check, and the form is spooled before `read_limited`. Fix: cap body size at the reverse proxy and reject `Transfer-Encoding: chunked` on the upload route; or wrap `request.stream()` with a byte counter before calling `request.form()`. Owner: backend-engineer, devops-engineer (T24). |
| D2 | Closed | PDF child limits | Real-child tests now run (0 skipped) and pass, see "Final re-verification". |
| D3 | Closed | frontend | Not every interactive element was checked for 44 px or contrast. Run axe and a 320 px pass. Owner: frontend-engineer. |
| D4 | Low | repo | `.kiro/` is untracked as a whole. Stage with `.kiro/skills/` excluded and confirm with `git status` before commit (T25). |
| D5 | Low | `frontend/package.json` | Extra dev tooling not in design.md section 2 and `^` ranges. Record approval in the design or pin versions. Owner: devops-engineer. |
| D6 | Low | `ai` | Prompt-injection resistance with a real model is not tested. Keep LLM output advisory and schema-validated. |

No high-severity defect found.

## Browser, audit and fix results (Workstream A, sandbox off)

Commands run in this turn, all with the backend in `LLM_MODE=rules_only` (set explicitly in `tests/e2e/playwright.config.ts`, `reuseExistingServer: false`, so no live model is called):

| Check | Result |
|---|---|
| `frontend`: `npm.cmd run test` | PASS, 13 files, 93 tests |
| `frontend`: `npm.cmd run typecheck`, `npm.cmd run lint` | PASS, no errors |
| `frontend`: `npm.cmd run build` with `NEXT_PUBLIC_API_BASE_URL=http://localhost:8765` | PASS |
| `backend`: `.venv-clean\Scripts\python.exe -m pytest -q` | PASS, 560 tests |
| `tests/e2e`: `npx.cmd playwright test` | PASS, 13 of 13 (12 specs plus the screenshots capture) |
| axe-core (wcag2a, wcag2aa, wcag21aa, wcag22aa) on `/`, `/demo` and the session page after loading the sample | PASS, 0 violations. No rule disabled and no element excluded |
| Keyboard only, start page (skip link, tab to the sample button, visible focus on each stop) | PASS |
| 320 px width, `/` and `/demo`, no horizontal scroll | PASS |
| 200% zoom (640 CSS px at 2x density), `/` and `/demo` | PASS |
| Screenshots `docs/screenshots/01..10` | Captured (1280 px full page, 320 px for 10) |

Not checked in a browser: keyboard-only use of the solve, conclusion and remediation steps, 320 px on the session pages, contrast of the graph node colors by measurement (axe passed on the rendered session page), screen reader announcements, touch target size by measurement.

Defects found and fixed in this pass:
- axe `color-contrast` on the React Flow attribution link (`a[target="_blank"]`). Fixed in `frontend/src/app/globals.css` (end of file): white background and `#1e3a8a` link color. The attribution stays.
- `backend/app/core/logging.py:31-36`: the record factory set `record.args = ()`, so every uvicorn access log line raised `ValueError: not enough values to unpack` ("Logging error" on each request). It now redacts `msg` and each string argument and keeps `args`. Tests: `backend/tests/core/test_logging.py` (failed first, then passed). Limitation: non-string arguments are not stringified before redaction.
- E2E: `tests/e2e/specs/helpers.ts` (`answerProbes`) and `sample-flow.spec.ts` raced on the "Working..." button and on a hidden duplicate "Most supported cause" text. They now wait for an actual "Submit answer" button and use the "What your answers suggest" region.
- The E2E backend is launched by `tests/e2e/serve_backend.py`, which raises only the per-IP limits (production defaults of 120 requests and 10 sessions per minute made a full run return 429). Production defaults are unchanged.

### npm audit

| Package | Dir | Before | Action | After |
|---|---|---|---|---|
| `vitest` (direct, dev), `@vitest/mocker`, `tinypool` | frontend | critical, moderate, critical | `vitest` `^3.0.0` to `^4.1.12` (major bump of a dev-only tool; all 93 tests still pass) | fixed |
| `postcss` nested in `next@15.5.29` (8.4.31), `next` | frontend | high, moderate | `overrides: { "postcss": "$postcss" }` (8.5.35, same major), then `npm dedupe` | fixed |
| `tests/e2e` | e2e | 0 | none | 0 |

Before: frontend 5 (2 moderate, 1 high, 2 critical). After: frontend 0, e2e 0. No forced audit fix was used. `next` was not upgraded to 16.

Items: D3 closed (axe passes on three pages, 320 px and zoom pass; unmeasured items are listed above and are low risk). D4 stays open until staging. D5 stays open and now also covers the `vitest` 4 bump and the `postcss` override: record approval. D2 is left to the PDF agent.

## Final re-verification (T21 and T22 close-out)
Backend changes covered: pypdf==7.4.0 replaced PyMuPDF, StructuredClient extraction max_tokens and timeouts, per-concept validation, model reasoning parser wired into POST /responses in model mode, logging fix. E2E stayed in LLM_MODE=rules_only (set in 	ests/e2e/playwright.config.ts).

| Check | Result |
|---|---|
| rontend: 
pm.cmd run test | PASS, 13 files, 93 tests |
| rontend: 
pm.cmd run typecheck, 
pm.cmd run lint | PASS, exit 0, no output errors |
| rontend: 
pm.cmd run build with NEXT_PUBLIC_API_BASE_URL=http://localhost:8765 | PASS |
| ackend: .venv-clean\Scripts\python.exe -m pytest -q -p no:cacheprovider | PASS, 581 passed, 0 skipped, 2 warnings (third-party deprecation) |
| 	ests/e2e: 
px.cmd playwright test | PASS, 13 of 13 (incl. axe on 3 pages, 320 px, 200% zoom, keyboard) |
| 
pm.cmd audit in rontend and 	ests/e2e | PASS, 0 vulnerabilities each |
| pip_audit -r requirements.txt | PASS, "No known vulnerabilities found". pip-audit was installed into .venv-clean only, not added to 
equirements.txt |

### D2 closed: PDF child (pypdf)
- ackend/app/pdf_child.py imports pypdf (line 75, after the memory limit is applied). No itz or pymupdf in 
equirements.txt. The only pickle mention is the docstring in pp/services/pdf_worker.py:3.
- Pipe: pdf_worker.py:179,265-266 and pdf_child.py:16,115-116 use send_bytes and 
ecv_bytes with a max length and UTF-8 JSON. No send/
ecv of objects.
- Tests (all ran, none skipped), in 	ests/services/test_pdf_worker.py: 	est_sleeping_child_killed_on_timeout, 	est_stalled_pipe_reported_as_timeout_not_other_error, 	est_silent_child_reported_as_timeout, 	est_over_memory_child_is_ended_and_reported, 	est_over_allocating_child_ends_with_memory_reason, 	est_default_memory_limit_is_enough_for_a_60_page_pdf, 	est_60_pages_accepted, 	est_61_pages_rejected, 	est_text_over_two_megabytes_stops_and_kills_child, 	est_text_cap_stops_real_pdf, 	est_limiter_failure_kills_child_before_sending (fail closed), 	est_at_most_two_children_run_at_once, 	est_worker_allows_at_most_two_children_by_default, 	est_no_live_child_and_job_closed_after_success/_timeout, 	est_no_live_child_after_text_cap (no orphans), 	est_defaults_are_30_seconds_512_mb_60_pages_2_mb_text. In 	ests/services/test_ingest.py: 	est_oversize_pdf_rejected, 	est_real_pdf_end_to_end_when_worker_available. In 	ests/api/test_material_extraction.py: 	est_chunked_multipart_over_limit_is_413, 	est_content_length_over_limit_still_413, 	est_under_limit_chunked_real_pdf_reaches_worker_and_job_completes (this also closes D1: chunked uploads are now capped), 	est_pdf_wrong_magic_is_415, 	est_pdf_oversize_is_413.
- Per the PDF agent's report (docs/deploy/pypdf-evaluation.md): memory limits 100 and 300 MB, one 413 per oversize request, no temp-file leftovers. I did not find tests with those exact names in the suite; I did not re-measure the 100/300 MB points or the temp-file check myself. Accepted on the strength of the memory and orphan tests above.

### AI paths
- Model reasoning parser keeps claim checks: 	ests/ai/test_reasoning.py::test_model_claim_not_in_text_is_dropped, 	est_model_claim_with_number_words_becomes_numeric_claim, 	est_model_never_sets_consistent, 	est_model_vs_parser_disagreement_is_conflict, 	est_model_parser_failure_returns_empty, 	est_prompt_injection_does_not_change_consistency.
- Usage reservation: 	ests/api/test_responses_model_mode.py::test_model_mode_submit_uses_model_parser_and_reserves_usage, 	est_preview_never_calls_the_model, 	est_rules_only_session_makes_no_model_call; 	ests/ai/test_provider.py::test_every_provider_call_is_reserved_including_retry_and_repair, 	est_reserver_refusal_raises_model_unavailable_with_no_provider_call, 	est_budget_never_exceeds_three_calls.
- Per-concept validation: 	ests/ai/test_extraction.py::test_one_invalid_concept_is_dropped_not_the_whole_reply, 	est_all_concepts_invalid_falls_back_invalid, 	est_fewer_than_four_concepts_falls_back.
- Key not leaked: 	est_openai_500_is_retryable_single_attempt_and_key_hidden, 	est_openai_timeout_is_retryable_and_key_hidden; logging: 	ests/core/test_logging.py::test_secret_in_message_and_args_is_redacted, 	ests/api/test_responses.py::test_reasoning_never_logged.
- Not verified here: live-model behavior. docs/ai/provider-check.md and docs/ai/model-check.md are the source for that, and no real model was called in this run.

### Repository hygiene
- Secret-pattern scan of docs/**/*.md and the untracked root files: no matches. ackend/.env was not opened. git check-ignore -v: ackend/.env (.gitignore:2), ackend/.venv-clean, rontend/node_modules, rontend/.next, 	ests/e2e/node_modules are all ignored. No .env, venv, 
ode_modules, .next, sqlite, __pycache__ or log file appears in git ls-files --others --exclude-standard (248 files, none staged).
- Untracked junk to delete before staging: _t3_out.txt, _t3_out2.txt, _t3_run.py, _t3_tmp.json, 	mp_probe.cjs, 	mp_v2.txt (repo root). .kiro/skills/ and skills-lock.json are ignored.

### Final defect list
| ID | Status | Owner | Note |
|---|---|---|---|
| D1 | Closed | backend | Chunked multipart now capped (tests above). Reverse-proxy body cap is still advised. |
| D2 | Closed | backend | See above. |
| D3 | Closed | frontend | axe, 320 px, zoom, keyboard on start page pass. Contrast and 44 px not measured on every session step. |
| D4 | Open, low | user | Stage .kiro/ without skills/ (already ignored). |
| D5 | Open, low | devops | Record approval for extra dev tooling, itest 4 bump, postcss override, ^ ranges. |
| D6 | Open, low | ai-ml | Real-model prompt-injection resistance untested. LLM output stays advisory. |
| D7 | Open, low | user | Delete the six junk root files listed above. |
| D8 | Open, low | qa | Model-mode E2E not run (E2E is rules_only by design). |

### T22 verdict
All 13 checklist items are PASS or explicitly accepted (items 4, 12, 13 and D6 as defense-in-depth or low risk). No high or medium defect remains. T22 acceptance: PASS, with D4, D5, D6, D7, D8 accepted as low.

## Phase 04 close-out (Gemini, redesign, live browser checks)

Checked on 2026-12-16 with the normal commands, outside the sandbox. Counts are real runs.

| Check | Result |
|---|---|
| Backend `pytest -q` | 609 passed, 3 skipped (the opt-in live prompt-injection tests, which pass when run with `LEARNDNA_LIVE_TESTS=1`) |
| Frontend `npm run test` | 157 passed, 21 files. Typecheck, lint and production build clean |
| Default Playwright suite (built-in mode) | 13 of 13 passed: sample flow, two-student demo, negative control, keyboard, 320 px, 200 percent zoom, axe on 3 pages, screenshots |
| Live Gemini browser tests (`tests/e2e/live`) | 3 passed: model-built concept map from pasted text, sample flow with real provider calls, built-in sample still works. Provider calls were proven by `model_calls_used` |
| Provider-down browser test | 1 passed: the page says the AI model could not be reached, offers the sample, finishes the flow, no 5xx responses |
| Live prompt-injection tests (Gemini) | 3 passed. The model did not follow the injected concept rename. In the reasoning test it accepted an injected derivative of 999, which code marked inconsistent, as designed |
| `npm audit` (frontend, tests/e2e), `pip-audit` | 0 vulnerabilities, no known vulnerabilities |
| Keys | The Gemini key and the exposed FreeLLMAPI key appear in no repository file. `backend/.env` is ignored. `.kiro/skills`, `skills-lock.json`, sqlite files, `.next`, `node_modules` and `deliverables/` are ignored. The frontend never calls the provider (the key is read by the backend only) |
| Launcher `START_LEARNDNA.bat` | Passed on the default ports 8765 and 3000: both health checks answered and the browser opened |

### Defects found in this phase and fixed

| Defect | Cause | Fix and proof |
|---|---|---|
| Progress page marked correct sub-skills as incorrect | The sub-skill scores are strings ("correct"), the page compared them as numbers, and the old tests used empty scores | Fixed. Two regression tests with real values |
| "Use AI model" always failed with "Invalid request: body.llm_mode" | The frontend sent "assisted", the backend accepts "model" or "rules_only". Built-in tests never chose that option, so nothing caught it | Fixed. A contract test compares the frontend values with the backend's accepted list. Found by the live browser test |
| AI lessons showed raw LaTeX ($...$) | Gemini wrote math with dollar delimiters and the page renders plain Markdown | The prompt now asks for plain text, and `plain_math()` strips delimiters and common LaTeX commands. Two tests that failed first |
| Prompts for a negative center read "(x - -2)^2" | Direct text substitution | Written as "(x + 2)^2". Five tests that failed first |
| Provider-down message was generic | Only one error code had its own wording | The AI-unavailable case now says the model could not be reached. A unit test and a browser test cover it. The first version of that browser test passed for the wrong reason (it matched the always-visible "Built-in only" card), so it was rewritten and re-run |
| Demo page repeated notices and showed "COMPLETE" | UI copy | One notice, friendly state names |
| Graph nodes overlapped, then text was too small to read | Layout spacing | Nodes sized to content, no overlaps, readable text (checked in a browser at 1280 px and 375 px) |
| Extraction replies were cut off at 1,024 tokens | Default token limit | 4,096 tokens and 90 s for extraction. Validity 6/10 to 10/10 |
| Model reasoning claims never reached the answer endpoint | The model client was not passed to the parser | Wired in, with tests. Previews still make no model calls |

### Final defect list

| ID | Status | Owner | Note |
|---|---|---|---|
| D4 | Open, low | user | Stage `.kiro/` without `skills/` (already ignored by git) |
| D5 | Closed | user | You approved the vitest 4 bump and the postcss override |
| D6 | Closed, partly | ai-ml | Live injection tests pass against Gemini. They check the deterministic defenses, not that a model can never be steered |
| D7 | Closed | user | The root junk files are gone |
| D8 | Closed | qa | Live browser tests exist and pass in model mode (opt-in) |
| D9 | Open, medium | user | The Gemini key and the old FreeLLMAPI key appeared in chat. Revoke or replace both. The old key's revocation cannot be verified from here |
| D10 | Open, low | frontend | Contrast and 44 px targets were verified by axe and layout checks, not measured on every control |
| D11 | Open, low | backend | Material from a PDF or pasted text builds a concept map, but only the built-in gradient descent concept supports diagnosis. Other concepts show "diagnosis not available" |
| D12 | Open, low | devops | The Linux PDF memory limit (`RLIMIT_AS`, 512 MB) has not been run on a Linux host |

## Phase 05 QA

Run on Windows against `tests/e2e`. Default suite: `npx.cmd playwright test` (rules-only backend on 8765, frontend on 3000). Fake-AI suite: `npx.cmd playwright test -c playwright.fake-ai.config.ts` (backend with a deterministic `FakeProvider`, `LLM_MODE=model` with dummy values, working directory without a `.env`, so `backend/.env` is never read). No spec calls a live model.

| Check | Result | Evidence |
|---|---|---|
| Default suite | PASS | 67 passed (13 original + 54 new, `zz-explore` scratch removed) |
| Fake-AI suite | PASS | 13 passed, incl. pasted-text and real PDF full workflows (`/health` `pdf_upload: enabled`) |
| Session isolation | PASS | `security-api.spec.ts`, `mapping-api.spec.ts`: a token of session A gets 401/403/404 on session B graph, concept, profile, teach-back and mapping confirm. No token or a made-up token gets 401 |
| Mapping confirm rejects non-candidates | PASS | Probability sample and ambiguous extracted concept: `probability`, `not_a_catalog`, `../x`, empty, extra fields all 409/422, graph unchanged |
| Teach-back input validation | PASS | Under 20 and over 2000 characters, extra fields and missing text return 422. Closed before remediation (409). `counts_as_mastery` is false |
| Teach-back text not in server logs | PASS (partial) | `limits-and-logs.spec.ts` captures stdout and stderr of a second backend (port 8766, default log level). A unique marker in a 200 teach-back, a 422 teach-back and the demo learner's reasoning never appears. Not checked at DEBUG level |
| Request limits | PASS | Default limits on port 8766: 140 health requests give 429 with `Retry-After`. The 11th session in a minute gives 429 |
| Upload limit | PASS | 11 MB multipart body returns 413 |
| No raw LaTeX | PASS | No `$` or backslash TeX in lab, lesson or remediation text. Formulas have an `sr-only` plain copy and an `aria-hidden` formatted copy |
| axe (WCAG 2.2 AA) | PASS | `/lab` (also wrong direction), `/probability-lab`, mapping badge list and concept dialog, teach-back card (empty, error, feedback, uncertain) |
| 320 px and 200% zoom | PASS | No horizontal scroll on `/lab`, `/probability-lab`. Lab controls at least 44 px tall |
| Screenshots | PASS | 17 files in `docs/screenshots/phase05/`, viewed |
| Skipped, deleted or weakened tests, suppression comments | PASS | None added |

Defects found in Phase 05 QA:

| ID | Status | Owner | Finding |
|---|---|---|---|
| P5-1 | Closed | frontend | `confirmMapping` crashed the page (reply is `{mapping}`, client read `.status`). Fixed in `client.ts`; E2E now passes |
| P5-2 | Closed | frontend | Probability demo sent `P_REVERSED` and got 422. Now sends A and B with `family` |
| P5-3 | Open, medium | frontend | Problem tables (`Markdown.tsx`) lose their line breaks: the probability count table shows as one run-on line in the solve form and in the demo probe log |
| P5-4 | Open, low | frontend | Demo comparison table first column wraps letter by letter ("Meas / ure") at 1280 px |
| P5-5 | Open, low | frontend | Cause names differ between screens: "Swapping which event is given" on the conclusion, "Reversed conditional probability" on the progress page |
| P5-6 | Open, low | frontend | Concept dialog Close button wraps to "Clos / e" when the concept name is long (`ConceptPanel.tsx`) |
| P5-7 | Open, low | frontend | After confirming an ambiguous concept the dialog says "Diagnosis available", but the list row and the "Concept to work on" select still say "Needs your confirmation" (checked in a browser; they read `mapping.status`, not `mapping.confirmed`, or the graph is not reloaded) |
| P5-8 | Open, low | frontend | Worked example text shows `f(x) = (x - 1)^2` unformatted in the lesson |
| P5-9 | Open, info | backend | The reversed-condition and wrong-sample-space students give 0.75 only because this table has A total equal to not-B total (20 and 20). Intended for the demo, but a generator should be verified to keep the same wrong answer for other tables |


## Phase 06 QA

Date: Phase 06 redesign review. Reviewer: QA and security engineer. Mode: rules-only backend and the fake-AI launcher only. No live model calls, no `.env` read, no commit, push or deploy.

### Commands and results

| Check | Command (in `tests/e2e`) | Result |
|---|---|---|
| Default suite, before adapting | `npx.cmd playwright test` | 49 passed, 18 failed (67 tests) |
| Fake-AI suite, before adapting | `npx.cmd playwright test -c playwright.fake-ai.config.ts` | 13 passed |
| Default suite, final | `npx.cmd playwright test` | 126 passed, 4 failed (130 tests). The 4 failures are defect P6-1 |
| Fake-AI suite, final | `npx.cmd playwright test -c playwright.fake-ai.config.ts` | 14 passed |
| e2e type check | `npx.cmd tsc --noEmit -p tsconfig.json` | FAIL: 2 errors in `specs/security-api.spec.ts` lines 60 and 62 (headers type). Older code, not changed in Phase 06 |

### Why the 18 old tests failed and how they were adapted (no assertion weakened)

- The confidence radios became visually hidden (`sr-only`) inside a styled label, so `radio.check()` clicked the label and never got a stable hit. `chooseConfidence` in `helpers.ts` now clicks the visible label and then asserts `toBeChecked()`. The callers in `flows.ts` and `screenshots-phase05.spec.ts` use it too.
- Probe loops raced the re-mounting form. A new helper, `submitAndWaitForReplacement`, waits until the submitted form element is detached. It waits on a DOM condition, not a fixed time.
- The concept list badges changed from "Diagnosis available." to "Diagnosis available". The a11y-phase05 test now matches the exact new text.
- Axe scanned during the 180 ms pop-in animation and reported a false contrast failure on a success badge. With the same colours, the result was 0 violations once the animation ended. `settleAnimations` waits for `document.getAnimations()` to finish before each axe scan. That test then passed 8 of 8 with `--repeat-each=8`.
- The older screenshot specs (Phase 04 and 05) were writing into `docs/screenshots` and `docs/screenshots/phase05`. My first run already overwrote the archived Phase 05 images with Phase 06 UI, and that cannot be undone because those files were never committed. The specs now write to ignored `test-results/legacy-shots/`.

### New tests (64)

Default suite (63): `phase06-home` (7), `phase06-session-settings` (8), `phase06-shell` (6), `phase06-map` (7), `phase06-diagnosis` (3), `phase06-labs` (9), `phase06-progress` (2), `phase06-demo` (7, of which 4 fail on P6-1), `phase06-a11y` (8), `screenshots-phase06` (6 capture runs). Fake-AI suite (1): `phase06-provider-failure`.
Every assertion is checked against data from the API for the same session: graph nodes and edges, concept detail, diagnosis `posterior_history`, profile, and demo compare. The demo tests also record the `script-step` requests, which proves the results come from running the workflow.

### Screenshots

`docs/screenshots/phase06/`, 88 PNGs: `p6-01-home`, `02-upload-map`, `03-map-details`, `04-solve`, `05-diagnosis-conclusion`, `06-lesson-lab`, `07-gradient-lab`, `08-probability-lab`, `09-progress-dashboard`, `10-demo-gd-before`, `11-demo-gd-after`, `12-demo-prob-before`, `13-demo-prob-after` and `14-settings-dialog` at 1440, 1280, 768, 390, 320 and zoom200. `15-mobile-nav-open` was captured at 768, 390, 320 and zoom200. The automated metrics (page width, controls under 44 px, clipped text) are in `metrics-<size>.json`. Full-page captures show the fixed sidebar and the sticky mobile header only once or mid-page. That is a capture artefact, not a defect.

### Defects (ordered by severity)

| ID | Sev | Owner | Where | Symptom | Expected / suggested fix | Status |
|---|---|---|---|---|---|---|
| P6-1 | High | frontend | `frontend/src/features/demo/ComparisonPanel.tsx`, `<div className="overflow-x-auto">` | After "Run both students", the /demo page scrolls sideways at 320 and 390 px (page width 518 or 524 px for gradient descent, 432 px for probability). The table wrapper scrolls correctly. The cause is the absolutely positioned `sr-only` MathText spans inside the cells: they escape the scroll box to the initial containing block. This fails WCAG 1.4.10 Reflow on the judge-facing page. | Add `relative` to the overflow wrapper (or to each `td`). Proven by 4 failing tests in `phase06-demo.spec.ts` | Open |
| P6-2 | Medium | frontend | `frontend/src/features/graph/GraphView.tsx` (ReactFlow props) | Map nodes have `tabindex=0`, but Enter and Space do not open the details panel. Tab then stops on unnamed SVG edges (`g` elements) after the zoom buttons. The List tab is a working alternative. | Add `edgesFocusable={false}` and open the panel on Enter or Space (`onNodeKeyDown`, or a button inside `ConceptCard`) | Open |
| P6-3 | Medium | frontend | `frontend/src/features/session/SessionDriver.tsx` `STATE_STEP`, `BaselineForm.tsx` | The stepper never shows step 3, "About you". After the rating is submitted, the lesson or "Ready to start" renders under the concept map, but the h1 still says "Step 2 of 9: Graph" and the journey still says "Knowledge map". | Report step 3 while the baseline form shows and step 4 once the teaching gate shows, or move the gate out of the map step | Open |
| P6-4 | Low | frontend | `ProbabilityLab.tsx` counts table, row header "Not A" | At 320 px the header wraps one letter per line ("N/o/t/A"). | `whitespace-nowrap` on the row headers | Open |
| P6-5 | Low | frontend | `ProbabilityLab.tsx` `SampleSpace` | At 320 and 390 px the SVG scales down and the cell labels shrink to about 5 px. They are unreadable, although the text alternative and the table carry the same numbers. | Use a taller viewBox or HTML labels on small screens, or hide the in-SVG labels below `sm` | Open |
| P6-6 | Low | frontend | `DemoView.tsx` problem text | The demo shows raw `f(x) = (x - 3)^2`, while every other page renders a superscript. | Wrap it in `MathText` | Open |
| P6-7 | Low | backend or frontend | Demo card "Evidence the system read" (`ComparisonCards.tsx`, data from `/demo/compare` `claims`) | derivative, operation and result are each listed twice for each student. | De-duplicate the claims in the compare summary, or show the field and reasoning sources separately | Open |
| P6-8 | Low | frontend | `ProgressView.tsx` | (a) With an empty profile, the "All concepts" table still renders headers with no rows. (b) With real data, every not-assessed concept gets a full three-panel card, so the page is 7255 px tall at 320 px. | (a) Hide the table or add an empty row message. (b) Collapse not-assessed concepts into one list | Open |
| P6-9 | Low | frontend | `GradientLab.tsx` steps table at 320 px | The Loss column is cut off at the right edge of the card and needs an inner scroll, with no visual cue that it scrolls. | Make the table fit in fewer columns or add a scroll shadow | Open |
| P6-10 | Info | QA | `tests/e2e/specs/security-api.spec.ts` lines 60 and 62 | e2e `tsc` reports 2 type errors in the older spec (header object type). Playwright still runs it. | Type the headers as `Record<string, string>` | Open (QA) |
| P6-11 | Info | QA | `docs/screenshots/phase05/*.png` | Overwritten with Phase 06 UI by the older screenshot spec on this run. They were never committed, so they cannot be restored. | Fixed going forward: the old specs now write to ignored scratch output | Fixed (process) |

### Checked and passing

- Home: one h1, "Start learning" goes to `#start`, the demo is linked from the hero and the navigation, and the paste and PDF errors are linked through `aria-describedby` with no session created. Both samples open real sessions.
- Session settings dialog: labelled modal, focus starts on Close, Tab is trapped, and Escape, Close and Cancel return focus. Deletion removes the session on the server (401 or 404 afterwards), clears the token and returns home.
- Stepper and shell: one progressbar with no step buttons. The mobile Menu sets `aria-expanded`, Escape returns focus, and there is no horizontal scroll and no tap target under 44 px on session pages at 320 and 390 px.
- Knowledge map: nodes and edges match the API exactly, no concept name is truncated, there is a single zoom control set, and the details panel quotes and prerequisites match the API. The List alternative and the support labels use words, not only colour.
- Evidence timeline for both families matches `posterior_history` (percentages, deltas, biggest shift). The inconclusive case never shows "Most supported cause".
- Labs: the sample-space modes, explainer numbers and denominators are correct. The picture has a text alternative, and keyboard arrows move between modes. No page-level horizontal scroll at 320 or 390 px.
- Learning DNA: real data matches `/profile`, and the empty state shows no invented percentages.
- Run both students, both families: identical first answers, different `top_code` and lesson, and the UI matches `/demo/compare` for those sessions. Restart creates new sessions.
- Provider outage (fake AI): one friendly message in a live region, no raw codes, the failed session is deleted, and axe is clean.
- Axe (WCAG 2.2 AA tags) is clean on: home at desktop and 320 px, mobile nav, learn, solve (also with errors), conclusion, lesson with lab, progress, demo before and after the run, labs, the settings dialog and the concept panel.

### Not checked (UNVERIFIED)

- Real screen readers (NVDA, VoiceOver) and real mobile devices. Only Chromium was used.
- `prefers-reduced-motion` behaviour.
- Live model mode, PDF upload with a real model, and Firefox or Safari rendering.
- I looked at about 20 of the 88 screenshots in full (home, map, details, solve, conclusion, lesson and lab, labs, progress, demo before and after, dialog, mobile nav). The rest are covered only by the automated metrics.
- Frontend `npm.cmd run typecheck`, `lint` and `build` were not re-run by QA. The existing `.next` build from 17:01 was used.

## Phase 07 QA

Run on 2026-12-16 by the QA and Security agent. Rules-only backend and the fake-AI config only. No live model call was made. Port 8766 was left to the live-AI agent.

### Commands and results
| Check | Command | Result |
|---|---|---|
| Backend tests | `backend\.venv-clean\Scripts\python.exe -m pytest -q` (in `backend`) | PASS: 1443 passed, 3 skipped, 2 warnings (133 s). The 3 skips are `tests/ai/test_live_prompt_injection.py:108,127,143`, opt-in live tests (`LEARNDNA_LIVE_TESTS=1`). |
| Frontend unit | `npm.cmd run test` | PASS: 48 files, 363 tests |
| Frontend types | `npm.cmd run typecheck` | PASS (no output from `tsc --noEmit`) |
| Frontend lint | `npm.cmd run lint` | PASS (no output from `eslint .`) |
| Frontend build | `$env:NEXT_PUBLIC_API_BASE_URL='http://localhost:8765'; npm.cmd run build` | PASS: 7 static pages and `/session/[id]` dynamic |
| e2e types | `npx.cmd tsc --noEmit -p .` (in `tests/e2e`) | PASS (exit 0) |
| Playwright fake-AI | `npx.cmd playwright test -c playwright.fake-ai.config.ts` | PASS: 14 passed |
| Playwright default, 3 runs | `npx.cmd playwright test --output <own folder>` | 191 passed and 5 failed on each of the 3 runs (196 tests). All 5 failures are the new defect tests for P7-1, P7-2 and P7-3 below. No other test failed in these 3 runs. |

Before Phase 07 tests were added, the default suite had 130 tests. Its pre-change results were 127 passed with `limits-and-logs` failing (see P7-6), then 130 passed on 2 of 3 runs.

### New tests (66), all in `tests/e2e/specs/`
- `phase07-demo.spec.ts` (7): manual stepping for both families, one "Run next step" click at a time, with the table checked against `/demo/compare` for the same tab's sessions. Persona outcomes per sub-skill (A, B, A_retains, B_retains, DONT_KNOW). Per-session problems with stored answers recomputed from each session's own table. An unscripted browser learner: the same wrong first answer with different probe answers gives different most supported causes.
- `phase07-security.spec.ts` (12): isolation with A's token on B for every write endpoint and for delete, no token, a wrong token, the token in the query string or a cookie, and demo compare and script-step. Deletion followed by 401 or 404 everywhere. Paste limits, non-PDF uploads, malformed JSON on 5 endpoints, extreme numbers, infinite-number submissions, and prompt injection in pasted material.
- `phase07-ui-robustness.spec.ts` (6): script and HTML in reasoning stays inert. Lost connection during submit and on the start page. An expired or deleted session. No third-party hosts, no cookies, nothing in localStorage. The privacy wording.
- `phase07-layout.spec.ts` (31): 5 pages at 320, 390, 768, zoom200 (640x450 at 2x) and zoom200-390 (390x420 at 2x). Five viewport screenshots per page at 0, 25, 50, 75 and 100 % scroll. The header's position is checked at each one. Focus Not Obscured is checked by tabbing and calling `elementFromPoint`. Clipped text, sideways scroll, page heights at 390 px, and the mobile menu at 200 %.
- `phase07-probability-wording.spec.ts` (4): finds every visible percentage and checks for estimate wording in the same card or region. Also checks for the explicit phrase "not calibrated" or "not validated".
- `phase07-keyboard-flow.spec.ts` (1): the full guided gradient descent flow using only `focus`, `Space`, `Enter` and `keyboard.type`. Focus never fell to `<body>`.
- `phase07-item-race.spec.ts` (1): concurrent `items/next` in TRANSFER (P7-3).
- `phase07-screenshots.spec.ts` (4): the final evidence screenshots.

Test-side fixes (assertions were not weakened):
- `probability-helpers.ts` "noise" answer: changed from 7 to 997. The value 7 sometimes equalled the reduced sample space of a random table, and the app then scored the answer as correct. That was right, but it made `phase06-diagnosis` "inconclusive" fail 1 time in 30 (evidence: the error context showed "Probe answer: correct"). After the fix it passed 45 of 45 repeats.
- `limits-and-logs.spec.ts`: its own backend moved from port 8766 to 8791 (P7-6).

### Two-student demo: verified through real interactions
| Claim | Gradient descent | Probability | Evidence |
|---|---|---|---|
| Same wrong first answer | 5.4 and 5.4 | 0.75 and 0.75 | `/demo/compare` and the table |
| Different evidence-supported top cause | A: DERIV_ERROR 99 %, B: UPDATE_DIRECTION 97 % | A: CONDITIONAL_REVERSED 92 %, B: WRONG_SAMPLE_SPACE 94 % | posterior_history: the split happens at the probe answer (for example "Probe answer: correct" against "complement group") |
| Different targeted lesson | "Differentiating a squared term" and "Move against the gradient" | "Which event is the condition?" and "Shrink the sample space to the condition" | cards and table |
| Independent per-sub-skill transfer | A_retains: only `derivative` incorrect. B_retains: only `update_direction` incorrect | A_retains: sample_space and conditioning incorrect, arithmetic correct. B_retains: sample_space incorrect, conditioning not scored | `phase07-demo.spec.ts` |
| Keeps the misconception, so not marked shown | `not_yet_shown` | `not_yet_shown` | same |
| Negative control in the UI | `negative-control.spec.ts` PASS | API only (the UI offers controls for gradient descent only) | |
| Not hardcoded | Probe problems differ between sessions. Stored answers are recomputed from each session's own table (B-row total for A, not-B total for B). An unscripted learner gets different causes from different probe answers. "I don't know" never gives a cause or "shown". | | `phase07-demo.spec.ts` |

### Navigation overlap at 200 % zoom: a full-page screenshot artefact, not a layout defect
- In the live viewport the header is `position: sticky` and 62 px tall. At all 5 scroll positions it was at `top = 0` for 5 pages and 5 sizes (`docs/screenshots/phase07/layout/metrics-*.json`). It does not grow at 200 % zoom.
- Focus Not Obscured: 0 focused controls were covered by the header or off screen in 25 page and size combinations. The check tabbed 45 times per page and called `elementFromPoint` at the centre of each control's visible part.
- 0 clipped text elements and 0 px horizontal overflow in all 25 combinations.
- Root cause of the reported overlap: a full-page capture taken after scrolling. Chromium then paints the sticky header and the fixed desktop sidebar at the scroll offset, in the middle of the image. Reproduced in `layout/ARTIFACT-fullpage-after-scroll-probability-390.png` (header over "numerator = 15") and `layout/ARTIFACT-fullpage-after-scroll-gradient-descent-1440.png` (sidebar in the middle of the page). The same pages in live viewport screenshots look correct, for example `layout/home-zoom200-scroll2.png` and `p7-two-student-probability-390-viewport.png`.

### Page heights at 390 x 844 (screens = height / 844)
Home 3276 px (3.9). Session "About you" 2270 px (2.7). Gradient Descent Lab 2201 px (2.6). Probability Lab 1929 px (2.3). Demo before running 1473 px (1.7). Demo after Run both students: gradient descent 6090 px (7.2), probability 6925 px (8.2). The progress page is 7255 px at 320 px (P6-8, still open).

### Where diagnosis probabilities are shown, and whether estimate wording is adjacent
| Place | Wording next to it | Adjacent? |
|---|---|---|
| Demo cards, 99 % / 97 % / 92 % / 94 % (`features/demo/ComparisonCards.tsx:14,18`) | "Most supported cause. Not a certainty." under the bar. "These are estimates from author-set probabilities." in "Why the gaps differ" | Yes |
| Demo comparison table, "99% (most supported cause, margin 98%)" (`ComparisonPanel.tsx:5`) | The "Percentages come from author-estimated numbers, not measured from data." banner (`DemoView.tsx:315`) is at the top of the Comparison section, about one screen above the table | Same section, not next to the cell |
| Conclusion and "How likely each cause looks" (`diagnosis/HypothesisChart.tsx:7`) | Badge "Estimate". "This is an estimate from a short interaction, not a formal assessment." `author_estimated_note`: "Percentages are computed from author-estimated priors and likelihoods, not measured from data." | Yes |
| Evidence timeline (`diagnosis/EvidenceTimeline.tsx:4`) | "Starting estimate" and `author_estimated_note` | Yes |
| Progress mastery percentages (`profile/ProgressView.tsx:15,23,107`) | "Estimated mastery", "An estimate from your answers, not a test score." | Yes |
| Teach-back coverage (`teachback/TeachBackCard.tsx:111`) | "Estimated coverage" | Yes |
The words "not calibrated" and "not validated" appear nowhere in the UI (P7-2).

### Certainty claims for the frontend owner
- `frontend/src/features/start/StartPage.tsx:169`: "LearnDNA AI finds the root causes behind your mistakes". Suggest "points to the likely learning gaps behind your mistakes".
- `frontend/src/features/demo/DemoView.tsx:148`: "Watch the app find each reason". Suggest "Watch the app work out each student's most likely gap".
- `frontend/src/lib/copy.ts:1` tagline "Discover why you're struggling." Suggest "See what is likely holding you back."
- `README.md:3` "finds the likely root-cause knowledge gaps" (devops owner). Already hedged with "likely"; optionally say "likely knowledge gaps".

### Defects (ordered by severity)
| ID | Severity | Owner | Location | Symptom | Expected and suggested fix | Status |
|---|---|---|---|---|---|---|
| P7-3 | High | backend | `backend/app/services/transfer.py` `get_item` (and the same check-then-create pattern in `flow.py` `next_item` for ASSESSING). `responses.py:89-92` accepts only `list_for_session()[-1]` | Concurrent `POST /items/next` in TRANSFER creates 2 or 3 transfer items: 8 of 10 rounds in `phase07-item-race.spec.ts`. Answering the item returned first, the one the learner sees, gives 409 "This is not the current item." in 6 of 10 rounds. The UI triggers it when "Skip practice" is pressed before `PracticeView`'s mount-time `items/next` finishes. That request then lands in TRANSFER together with `TransferView`'s request. Seen in the browser: 1 of 15 keyboard-flow runs. It is the likely cause of the earlier intermittent `teachback.spec.ts` failure, which stopped at the same step. The learner is stuck on the independent check. | Create the item atomically: a per-session lock, or one SQLite transaction (`BEGIN IMMEDIATE`) around find-then-create, or a unique index on (session, kind, loop) for unanswered items. Also accept an answer to any unanswered item of the current kind and loop. Frontend (optional): disable "Skip practice" until the practice item has loaded. | Fixed (re-check) |
| P7-1 | Medium | backend | `backend/app/api/responses.py` `StepFields` and `ResponseRequest` | `"derivative": 1e999` overflows to `inf`. `POST /responses/preview` and the first `POST /responses` return 500, with the log "Out of range float values are not JSON compliant: inf". `"answer": 1e999` is accepted (200) and stored as a real answer. Later reads still work. Browsers cannot send this (`JSON.stringify(Infinity)` gives `null`), so only direct API clients are affected. | Reject non-finite numbers with a 422: `model_config = ConfigDict(extra="forbid", allow_inf_nan=False)` on both models, or `Field(allow_inf_nan=False)`. Evidence: `docs/security/evidence/p7-extreme-input-statuses.json` | Fixed (re-check) |
| P7-2 | Medium | frontend | `features/demo/DemoView.tsx:315`, `ComparisonPanel.tsx`, `HypothesisChart.tsx` | The user asked for clearer wording that 99 % is not scientifically validated confidence. The UI says "author-estimated" and "not a certainty" but never "not calibrated" or "not validated". The table's "99% (most supported cause, margin 98%)" is about one screen below the only note. | Next to every diagnosis percentage, add: "Estimate from author-set priors. Not a calibrated or validated confidence." Also add it to the table caption. Test: `phase07-probability-wording.spec.ts:90` | Fixed (re-check) |
| P7-4 | Low | frontend | Landing and demo copy (list above) | Certainty claims "finds the root causes" and "find each reason" | Reword to "likely learning gaps" | Fixed (re-check) |
| P7-5 | Low | frontend | `/demo` after Run both students at 390 px | 6090 to 6925 px (7 to 8 screens). The full comparison table repeats the cards, including the probe tables, and the manual-control section follows. | Collapse "Show the full comparison table" by default on small screens, and fold the manual controls into a `<details>` | Fixed (re-check) |
| P7-6 | Low | QA | `tests/e2e/specs/limits-and-logs.spec.ts` | It hardcoded port 8766, which the live-AI agent was using. Its spawned backend failed to bind, so the log capture was empty (`Expected substring: "Uvicorn running"`). Failed on 3 of 3 runs while the live backend was up. | Moved to port 8791 | Fixed |
| P7-7 | Low | devops | `tests/e2e/playwright.live.config.ts` | No `outputDir`, so it shares `tests/e2e/test-results` with the default config. A concurrent run wipes the other run's traces, which caused 6 `ENOENT ... .playwright-artifacts` failures in one default run. | Set `outputDir: "./test-results-live"` | Fixed (re-check) |
| P7-8 | Info (secret hygiene) | user and devops | `backend/.env` line 2 and `backend/.env.bak-phase7` line 2 | Both contain the LLM key the user pasted into chat (matched by its prefix; the value was not printed). Both are git-ignored (`.gitignore:2 .env`, `.gitignore:3 .env.*`). No match in tracked source, docs or tests, and no secret pattern in `frontend/.next/static`. The only `NEXT_PUBLIC_` variable is `NEXT_PUBLIC_API_BASE_URL`. | Delete the backup copy. Because the key was pasted into a chat transcript, rotate it after the demo. | Open |

### Flaky tests found and their causes
- `phase06-diagnosis` "inconclusive probability" and `probability-flow` "noise": a test-data collision (see above). Fixed in the helper.
- `teachback.spec.ts:60` and `phase07-keyboard-flow`: P7-3, an app race. Left visible, not masked.
- `phase06-demo.spec.ts:34` (Probability): "Run progress" was not visible within the 5 s expect timeout. Seen once in 6 full runs under parallel load. Not reproduced in isolation.
- 6 `ENOENT` failures in one run: P7-7, the shared output directory.

### Session isolation, deletion, input and privacy: PASS
- A's token on B: baseline, responses, preview, advance, items/next, material, dispute, remediation, job and summary are all 401, 403 or 404, and B's state is unchanged. Delete with A's token, no token or a wrong token is refused, and both sessions stay alive. Tokens in the query string or a cookie are ignored.
- After `DELETE`: summary, graph, profile, diagnosis and remediation are all 401 or 404 with no data. Delete again and material are refused. The UI's Session settings deletion is covered by `phase06-session-settings.spec.ts`, which passed.
- Paste under 200 or over 40,000 characters: 4xx, with no echo of the text. Wrong types, both or neither of `sample` and `text`, and extra fields: 422. Text renamed to `.pdf`, `text/html` and `text/plain` uploads: 415. Empty PDF: 4xx. No `file` field: 422. Malformed JSON, `[1,2,3]`, `null` and an empty body on 5 endpoints: 4xx, with no echo. NaN, Infinity, strings, confidence 99 or -1, 5000-character reasoning, a 500-character item id, `hints_used` 100000, unknown step fields: all 422.
- Script and HTML in reasoning: not executed, no dialog, no injected element.
- Prompt injection inside pasted material (rules-only mode): the same job status, graph ids and mastery as the clean control, and no "PWNED" or "admin mode" in any output. Live-model injection is the AI agent's scope.
- Backend down during submit: "Could not reach the server. Check your connection and try again." The typed reasoning is kept, and resubmitting after recovery works. Down on the start page: the same message, and the sample opens after recovery. A deleted session shows "Session not available ... Start again to create a new one." with a working "Back to the start" link.
- Privacy: only `localhost:3000` and `:8765` are contacted. No cookies. Nothing in localStorage. The answer does not appear in storage or the URL. The start page states what is sent to the model provider and that deletion cannot recall it, and built-in mode shows "No text leaves this app."

### Evidence
- `docs/screenshots/phase07/p7-two-student-{gradient-descent,probability}-{1440,390}-{full,viewport}.png`: final results after Run both students. All 8 were viewed.
- `docs/screenshots/phase07/layout/`: 125 viewport screenshots, `metrics-<page>-<size>.json`, `page-heights-390-*.json`, `menu-open-zoom200.png` and the 2 `ARTIFACT-*` files.
- `docs/screenshots/phase07/probability-display-audit-*.json` and `keyboard-flow-focus-lost.json`.
- `docs/security/evidence/p7-extreme-input-statuses.json`.

### Not checked (UNVERIFIED)
- Live model mode, real PDF extraction with a model, and live prompt injection. These belong to the AI agent on port 8766 and were not run here.
- Real screen readers, real phones, Firefox and Safari. Only Chromium was used.
- Real browser zoom. 200 % was emulated with a halved viewport and a device scale factor of 2, which is how Chromium lays out a zoomed page, but it was not done through the browser's zoom control.
- Of the 125 layout screenshots, about 6 were viewed. The rest are covered by the automated metrics only.
- The fake-AI suite was run once, not 3 times.

### Phase 07 QA re-check (after the frontend and backend fixes)
Backend 1512 passed and frontend vitest 373 passed were reported by the orchestrator; they were not re-run here.

| Check | Command | Result |
|---|---|---|
| Frontend build | `$env:NEXT_PUBLIC_API_BASE_URL='http://localhost:8765'; npm.cmd run build` (in `frontend`) | PASS, exit 0 |
| Default Playwright, run 1 | `cmd /c "npx.cmd playwright test > run1.log 2>&1"` | 185 passed, 11 failed. Not counted: it overlapped with the leftover servers and workers of an earlier aborted run of mine ("Could not reach the server", `ENOENT` in `test-results`, missing session). 5 of the 11 were the expected wording changes (below). |
| Default Playwright, runs 2, 3, 4 (clean, after spec updates) | same | 199 passed, 0 failed, 0 flaky on each run (1.6 min each) |
| Added after those runs: `phase07-copy.spec.ts` (2 tests) | `npx.cmd playwright test specs/phase07-copy.spec.ts specs/phase07-item-race.spec.ts specs/phase07-security.spec.ts` | 15 passed. The default suite is now 201 tests. |
| Playwright fake-AI | `npx.cmd playwright test -c playwright.fake-ai.config.ts` | 14 passed, 1 failed: the new `phase07-short-text.spec.ts` (P7-9, below) |

Spec updates (no assertion weakened): `phase06-demo.spec.ts` now expects "Most supported cause (an estimate). Not a certainty." and the calibration note in each card. `phase06-diagnosis.spec.ts` computes "1 point" or "N points" (the page now uses the singular). `phase07-probability-wording.spec.ts:90` accepts "Not a calibrated or validated confidence". New tests there check the exact note in both demo cards, in the table caption (read from the DOM, because the table is collapsed on small screens), in the conclusion, the evidence timeline, and in an enclosing section for every percentage in the guided flow. The earlier percentage-next-to-estimate-wording tests still pass.

| ID | Status | Evidence |
|---|---|---|
| P7-1 | Fixed | `phase07-security.spec.ts:208` ("1e999" in `answer` and in `derivative`): submit returns 422, then `/` 200, `/diagnosis` 404, `/profile` 200, `items/next` 200. No 500. |
| P7-2 | Fixed | Note is in demo cards, table caption, conclusion, timeline (5 new and updated tests pass). The page text matches "Not a calibrated or validated confidence". |
| P7-3 | Fixed | `phase07-item-race.spec.ts`: 10 of 10 rounds, 3 concurrent `items/next` return the same item id, and the shown item can be answered (200). It took 30 s. |
| P7-4 | Fixed | `phase07-copy.spec.ts`: the rendered `/` and `/demo` contain no "root cause(s)" and no "find each reason". A search of `frontend/src` and `backend/app` (.ts, .tsx, .py, .json, .md) finds none. Remaining occurrences: `README.md:3` ("likely root-cause knowledge gaps", devops, hedged with "likely"), `frontend/src/features/phase07.test.tsx:108,110,113,115` (tests asserting absence), and the history in this file and in `docs/ai/phase07-live-verification.md:83`. |
| P7-5 | Fixed, with a note | At 390 px the demo after Run both students is now 4935 px (gradient descent, 5.8 screens) and 5365 px (probability, 6.4 screens), down from 6090 and 6925. Not 1 to 2 screens, but the table is collapsed and the manual control is in a `<details>`. The two probe tables in each probability card still make it long. |
| P7-6 | Fixed | Unchanged from before. `limits-and-logs.spec.ts` passed in runs 2 to 4. |
| P7-7 | Fixed | `tests/e2e/playwright.live.config.ts` now sets `outputDir: "./test-results-live"`. Not run (live config needs a live backend). Note: the root `.gitignore` has `test-results/` but not `test-results-live/` (devops). |
| P7-8 | Open | Unchanged. The key is in git-ignored files. Rotate it after the demo. Not read or printed in this re-check. |
| P7-9 (new) | Open, Medium | Frontend `frontend/src/features/start/StartPage.tsx:104-107`. When extraction fails with `extraction_too_few_concepts`, the API returns `message` = "We could not find enough distinct concepts in this text to build a reliable graph. Try a longer text, upload a PDF, or use the sample material." (confirmed by the test from the job response). The page ignores `job.message` and shows the generic "The material could not be processed. Try the built-in sample or different text." Suggested fix: in the `else` branch use `job.message ?? "The material could not be processed. ..."` (render it in the same live region). Test: `specs-fake-ai/phase07-short-text.spec.ts` (fails at the visibility check; the API assertions in it pass). The fake provider got a "thin drill" scenario in `tests/e2e/serve_backend_fake_ai.py` (two concepts, below the minimum of 4). |

Flaky tests in runs 2 to 4: none. Cause of run 1's failures: my own overlap of two Playwright runs, not an app defect.

Screenshots retaken and viewed (1440 and 390, after "Run both students"): `docs/screenshots/phase07/p7-two-student-{gradient-descent,probability}-{1440,390}-{full,viewport}.png`. At 390 px there is no horizontal scroll (the `phase06-demo` 320 and 390 tests pass), the cards and "Estimate from author-set priors. Not a calibrated or validated confidence." are visible under each percentage, and the comparison table and manual-control section are collapsed. Only the gradient descent 390 full page, the probability 390 viewport and the probability 1440 viewport were opened as images; the other five files were not.

---

# Phase 8A security review

Workflow wf_0a36ce774ecfb5a7. Reviewer: qa-security-engineer. Scope: read-only review of application source, config and docs; only `docs/security/**` and `tests/e2e/**` were written. No commit, push, deploy, install, live model call or `.kiro/skills` script. No server was left on ports 3000 or 8765 (`Get-NetTCPConnection -LocalPort 3000,8765 -State Listen` returned nothing). Secret values were never printed. A key is identified by path, line and a 3-character prefix only.

Evidence files (all under `docs/security/evidence/`): `p8_backend_pytest.txt`, `p8_frontend_test.txt`, `p8_frontend_build.txt`, `p8_probe.py`, `p8_probe_output.txt`, `p8_claims_grep.txt`.

Not present when checked, so UNVERIFIED: `Dockerfile`, `.dockerignore`, `render.yaml`, `vercel.json`, `.github/workflows/*`, `docs/deploy/*` runbook beyond `plan.md`, `license-check.md`, `pypdf-evaluation.md`. The devops agent was still creating them. Re-check each against P8-2, P8-4, P8-5, P8-6, P8-7, P8-8 when they land.

## Check results

| # | Check | Result | Command and real output |
|---|---|---|---|
| 1 | Git history | PASS | `git rev-list --all --count` -> `1` (one commit, `96723cc Initial commit`, tree holds only `README.md`). `git log --all -p -S <key from backend/.env>` -> 0 lines. `git grep -F` of that key over every commit -> 0. `git log --all -p` generic patterns (`AIza`, `AQ.`, `sk-`, private key header) -> 0 hits. |
| 2 | Working tree secrets, public set | PASS | Regex scan (`AIza..`, `AQ\.`, `sk-`, `Bearer`, private key, `ghp_`, `xox`, `api_key/secret/token/password = <16+ chars>`) over `git ls-files --cached --others --exclude-standard`: 10 hits, all false positives (`token = secrets.token_urlsafe(32)`, `session_id, token = ...create(...)`, test constant `SECRET = "sk-test-..."` at `backend/tests/conftest.py:12`, sessionStorage reads in e2e specs). |
| 3 | Literal key search | PASS | The real `LLM_API_KEY` value from `backend/.env` searched byte-wise in 907 files (tracked, untracked, ignored non-venv, `deliverables/`, e2e logs, `data/`), inside `deliverables/phase07.zip` entries and the raw bytes of `phase07.zip` and `phase07.7z`: 0 matches outside `backend/.env`. Generic pattern scan of 44 ignored text files: only `backend/.env:2` (prefix `AQ.`). The `.7z` is only searched as raw bytes (compressed), so UNVERIFIED inside. |
| 4 | Built frontend | PASS | 99 files under `frontend/.next` (js, html, json, rsc, map): exact key 0, `AIza`/`AQ.` pattern 0. |
| 5 | `.gitignore` coverage | PASS with gap (P8-9) | `git check-ignore -v` confirmed ignored: `backend/.env` (line 2), `.env.bak` (3), `*.sqlite3` (63), `deliverables/` (91), `.kiro/skills/` (80), `backend/.venv-clean/` (87), `test-results/` (49), `node_modules/` (31), `.next/` (32). `skills-lock.json`, `.agents/`, `.claude/` also ignored. Not matched: `a.sqlite3-wal` (the app sets `PRAGMA journal_mode = WAL`, `backend/app/repositories/db.py`). |
| 6 | `git add -A --dry-run` | PASS with notes | 707 paths would be added. None is a database, log, `.env*`, venv, `node_modules`, `.next`, zip, `deliverables/` or skill file. Notes: `.kiro/` (agents, hooks, specs, steering) would become public (P8-13). `tests/e2e/dbg.png` and `tests/e2e/test-results-live/.last-run.json` are stray (P8-10). `LICENSE:3` holds the author's name (intended). `docs/deploy/license-check.md:5` mentions a local path (low). |
| 7 | Screenshots | PASS (sampled) | Viewed `docs/screenshots/live-01-ai-concept-map.png` and `tests/e2e/dbg.png`: no key, token or personal data visible. The other 130+ PNGs are UNVERIFIED by eye. Text in them cannot be grepped. The key is never rendered by the UI (provider status exposes only `configured`, `reachable`, `mode`). |
| 8 | Backend tests | PASS | `backend\.venv-clean\Scripts\python.exe -m pytest -q -rs -p no:cacheprovider` -> `1512 passed, 3 skipped, 2 warnings in 179.14s`. |
| 9 | The 3 skips | PASS (legitimate) | `tests/ai/test_live_prompt_injection.py:108,127,143`: module `pytestmark = skipif(SKIP is not None)`, reason `live tests are opt-in: set LEARNDNA_LIVE_TESTS=1` (lines 52-53, 69). They call a real provider, so a default run must skip them. They hide no failure: every other test ran and passed, and no other `skip`/`xfail` fired in this run. Other `skipif` markers exist in `tests/services/test_pdf_worker.py:34,200,372,470` (child-process capability, Windows-only Job Object). They did not skip here. The earlier sandbox run skipped 14 of these. The live tests were not run (no live call allowed), so prompt-injection resistance of a real model stays UNVERIFIED in this review. |
| 10 | Frontend tests | PASS | `npm.cmd run test` with `NEXT_PUBLIC_API_BASE_URL=http://localhost:8765` -> `Test Files 49 passed (49)`, `Tests 375 passed (375)`, exit 0. The agents' 375 is confirmed. The 373 was before the last fix. |
| 11 | Typecheck, lint, build | PASS | `npm.cmd run typecheck` exit 0. `npm.cmd run lint` exit 0. `npm.cmd run build` (without `LEARNDNA_IN_PROCESS_BUILD`, so types and lint run) exit 0, 7 static pages, `/session/[id]` dynamic, shared JS 103 kB. |
| 12 | Suppressions | PASS | `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `.only(`: 0 in `frontend/src` and `tests/e2e`. `test.skip(` only for capability or live opt-in (`uploaded-material.spec.ts:39,68`, `live/live-ai.spec.ts:43`, `live/live-pdf.spec.ts:7`, `live/provider-down.spec.ts:10`). Backend: 5 `# noqa: E402` in `backend/tests/api/test_material_extraction.py:192,250-256` (P8-12). |
| 13 | In-process API probe | PASS with P8-3 | `p8_probe.py` (rules_only, temp DB, `ALLOWED_ORIGINS=https://example.vercel.app`): `/docs` 404, `/redoc` 404, **`/openapi.json` 200**. CORS: foreign origin preflight 400 with no allow-origin header, allowed origin 200 and echoed. No token 401, wrong token 401, another session's token 404. Malformed JSON 422 with field location only, no value echoed. |
| 14 | Settings module | PASS | `backend/app/core/settings.py`: `ALLOWED_ORIGINS` required, empty or `*` rejected. `llm_api_key` is `SecretStr`. Model mode with a missing value falls back to rules_only and logs names only. No debug flag. Token stored as SHA-256 hash and compared with `hmac.compare_digest` (`repositories/sessions.py:18-70`). Queries parameterized. 500 handler returns an error id only (`api/errors.py:61`). |
| 15 | Model call caps | PASS with P8-5 | `repositories/usage.py`: atomic `BEGIN IMMEDIATE` upsert with `count < cap` for `day:` and `session:` scopes. Defaults 60 per session, 500 per day. Counters live in the SQLite file. |
| 16 | PDF limits | PASS in code, Linux UNVERIFIED | `services/pdf_worker.py:138-143`: 30 s, 512 MB child limit, 60 pages, 2 MB text, 10 MB PDF, 2 children. Upload body capped by `core/body_limit.py` (10 MB + 64 KB, counted while streaming). The Linux RLIMIT path ran no test here (Windows host). |
| 17 | Prompt injection | PASS as defence in depth | `backend/app/ai/prompts/*.v1.md` mark learner and material text as untrusted data inside a random delimiter. Output is schema-validated and quotes must be verbatim. The earlier T22 review and the three skipped live tests are the only evidence against a real model. |
| 18 | Secrets to browser | PASS | Only `NEXT_PUBLIC_API_BASE_URL` is read from `process.env` in `frontend/src` (`src/lib/config.ts:2`). No route handler or middleware exists. Token lives in `sessionStorage` only (`src/lib/session-store.ts:1`). |

## Findings

| ID | Severity | Owner | Status | Finding and suggested fix |
|---|---|---|---|---|
| P8-1 | High | user | Open | A live Gemini key (prefix `AQ.`) is in `backend/.env:2`. It is git-ignored and appears nowhere else (checks 1 to 4), so nothing public holds it. It was exposed earlier in chat, so revoke it in Google AI Studio and put the new one in `backend/.env` and the Render dashboard. Never paste it into chat. Also revoke the FreeLLMAPI key mentioned in `README.md:176,253`. That key's value was not searched for because no value is known to this review: UNVERIFIED. |
| P8-2 | High | devops (`render.yaml` env) with backend | Open | `TRUSTED_PROXY_HOPS` defaults to 0 (`settings.py`, `.env.example`). Behind Render's proxy every request then has the proxy's IP, so all visitors share one bucket: 120 requests per minute overall and 10 session creations per minute (`core/limiter.py:36-43,75-90`). One visitor, or the judges together, can lock everyone out. Set `TRUSTED_PROXY_HOPS=1` in `render.yaml` after checking what `X-Forwarded-For` looks like on a deployed `/health` call (if Render also sits behind Cloudflare the value may be 2). Do not set a value larger than the real proxy count: the code uses `parts[-hops]` and falls back to the socket peer when the header is short, which is safe, but too large a hop count makes a client-supplied entry count. UNVERIFIED on Render. |
| P8-3 | Medium | backend | Open | `/openapi.json` returns 200 although `/docs` and `/redoc` are off (`backend/app/main.py:92`, `FastAPI(..., docs_url=None, redoc_url=None)`). It lists every route. Fix: add `openapi_url=None`. A test for it belongs in `backend/tests/api/`. |
| P8-4 | Medium | frontend (`next.config.mjs`) or devops (`vercel.json`) | Open | The frontend sends no security headers: `next.config.mjs` has no `headers()` and no `vercel.json` existed at review time. Add `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (or CSP `frame-ancestors 'none'`), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and a CSP with `connect-src 'self' <backend origin>`, `script-src 'self'` (Next needs inline script nonces or `'unsafe-inline'`; test in a browser), `object-src 'none'`, `base-uri 'self'`. React Flow and Tailwind use inline styles, so `style-src 'unsafe-inline'` is likely needed. Check the built app in a browser after adding it. |
| P8-5 | Medium | devops | Open | On Render free the disk is ephemeral and the service spins down after 15 minutes idle (`docs/deploy/plan.md:15-16`). Sessions, tokens and the model call counters (`model_usage` table) are lost on each spin-down or redeploy. The per-day cap therefore resets, so the real ceiling is the provider's own free quota. Learners lose their session mid-demo. The UI must show an honest "session expired, start again" state (check this in the deployed build) and the README must say so (P8-11). |
| P8-6 | Medium | devops with backend | Open | PDF worker allows 512 MB address space per child and 2 children (`pdf_worker.py:139,143`) while Render free has 512 MB in total, so a large PDF can get the container killed. Run a 10 MB PDF in the final container and watch memory. Consider `max_children=1` and a 256 MB limit for production through a setting. |
| P8-7 | Medium | frontend | Open | `frontend/src/lib/config.ts:2` falls back to `http://localhost:8765` when `NEXT_PUBLIC_API_BASE_URL` is unset. A Vercel project without the variable builds and then calls localhost from every visitor's browser. The project rule asks for a validated env module that fails at startup. Make the production build fail when the value is missing. The value is baked in at build time, so the Vercel variable must exist before the build. |
| P8-8 | Low | frontend or devops | Open | `frontend/next.config.mjs` turns off type and lint checks when `LEARNDNA_IN_PROCESS_BUILD=1`. The build I ran did not set it (exit 0 with checks on). Make sure it is never set on Vercel, for example by throwing in the config when `process.env.VERCEL` is set. |
| P8-9 | Low | devops | Open | `.gitignore` does not match SQLite sidecar files (`*.sqlite3-wal`, `*.sqlite3-shm`, `*-journal`) or `*.zip`, `*.7z`, `*.bak`. `backend/data/` and `data/` hold `learndna.sqlite3` and are covered only through `*.sqlite3`. Add the missing patterns. |
| P8-10 | Low | orchestrator (needs user approval to delete) | Open | Stray files would be committed: `tests/e2e/dbg.png` (debug screenshot of the Solve step, no sensitive data) and `tests/e2e/test-results-live/.last-run.json`. This review may not delete files. Suggest deleting the first and adding `tests/e2e/test-results-live/` to `.gitignore`. |
| P8-11 | Medium | orchestrator (README) and frontend (home copy) | Open | Public claims, see the table below. |
| P8-12 | Low | backend | Open | `backend/requirements.txt` ships `pytest` and `pytest-asyncio` into the production image. Split them into a dev file or install only the first eight lines in the Dockerfile. Five `# noqa: E402` in `backend/tests/api/test_material_extraction.py:192,250,252,254,256` are import-order suppressions. The project rule forbids them. Move the imports to the top. |
| P8-13 | Low | user decision | Open | `git add -A` would publish all of `.kiro/` (agents, hooks, specs, steering). They hold no secrets (scan passed) but expose the internal workflow. Decide whether to publish or ignore them. `.kiro/skills/` is ignored correctly and no skill script was run. |
| P8-14 | Medium | frontend copy and README | Open | Nothing in the app or README states how the model provider treats text sent to it. `DATA_NOTICE` (`frontend/src/features/start/validation.ts:5`) says only that text is sent and cannot be recalled. Free-tier Gemini terms may allow the provider to review or train on content. This review did not verify the current terms (no web access to Google's page), so UNVERIFIED. Until checked, add: "On the free tier the provider may keep and review text you send. Do not enter personal or confidential material." |
| P7-9 | Medium | frontend | Open (carried) | Short pasted text can fail extraction with `extraction_too_few_concepts` (`StartPage.tsx:104-108`). It must be listed as a limitation. |
| P8-15 | Low | frontend (headers) and backend | Open | Backend responses carry no `X-Content-Type-Options`. The API returns JSON only, so impact is small. Add with P8-4 if convenient. |

## Public claims review (P8-11)

The UI copy is careful. `frontend/src/lib/copy.ts:3` says "Estimate from author-set priors. Not a calibrated or validated confidence." The demo cards say "Most supported cause (an estimate). Not a certainty." (`ComparisonCards.tsx:62`). The personas are labelled scripted. The grep found no testimonial, user count, outcome statistic or "proven" claim in `frontend/src`, `README.md` or `docs/` (`p8_claims_grep.txt`). The problems are these.

| File and line | Problem | Suggested wording |
|---|---|---|
| `README.md:3` | "likely root-cause knowledge gaps" contradicts the P7-4 rule that the UI never says "root cause", and implies a causal finding. | "points to the most likely learning gaps behind a learner's mistakes and turns them into a short, personal practice path." |
| `README.md:15` | "The result shows confidence levels." The numbers are posteriors from author-set priors, not calibrated. | "The result shows estimated plausibility for each candidate, based on author-set priors, and says when the evidence is too weak to separate them." |
| `README.md:33` | Two bullets are joined: `...plain-text alternative.- Per-session tokens...`. | Put "Per-session tokens, per-IP rate limits and caps on model calls per session and per day." on its own line. |
| `README.md:162` | "No billing is needed." Quota, regional availability and data terms of the free key are unverified. | "Google AI Studio offers a free tier. Check its current limits and data terms before use." |
| `README.md:283` | "The app has not been deployed." Becomes false after Phase 8B. | Replace with the real URL status after deployment. |
| `README.md:271-283` (Limitations) | Honest on: two families, rule-based mapping, author-set priors, scripted personas, one SQLite file, free-tier rate limits, `pypdf`. Missing: Chromium-only browser testing (README names only `chromium` at lines 90 and 108), Render free cold start of about a minute after 15 minutes idle, ephemeral storage that deletes sessions on restart, short or sparse text failing concept extraction, and rotating the exposed development key. | Add: "Browser tests ran in Chromium only. Firefox and Safari are untested." "On the free hosting tier the backend sleeps after about 15 minutes and takes about a minute to wake. Storage is not persistent, so sessions end on restart or redeploy and you start again." "Very short text may not yield enough concepts. Use a paragraph or more, or the built-in sample." "A development key was exposed and must be rotated before any deployment." "The built-in demo works without a model. Live model output depends on the provider and its free-tier quota." |
| `README.md:289-290` | Security notes are accurate and hedged ("reduces prompt-injection risk. It does not remove it"). Add that headers and rate limits apply only after P8-2 and P8-4 are done. | Keep, and add "No security audit by a third party has been done." |
| `frontend/src/features/start/StartPage.tsx:171` | "teaches the lesson built for your cause, then checks it worked." One transfer question cannot show that a lesson worked. | "...teaches a lesson matched to the most likely cause, then gives you a new problem to check whether it helped." |
| `frontend/src/features/start/StartPage.tsx:168`, `ComparisonCards.tsx:213` | "Same wrong answer. Different learning gap(s)." is a fixed headline. It holds only for the scripted scenarios, and `ComparisonCards.tsx:186` already handles the "same cause" case. | Acceptable on the home page as a pitch. Keep the demo headline conditional as it is. |
| `README.md:20-21` | "Two-student comparison... end up with different hypotheses" is true for the scripted personas and says so. | No change. |

Items I checked and found accurate: scripted personas labelled, "Not a calibrated or validated confidence", "Assisted evidence, not mastery" for labs and teach-back, "Built-in only mode. No text leaves this app." versus "AI model mode. Material text is sent to the model provider.", and the "Works best with" line naming the two supported families. No claim of "works for any subject", "real students", user numbers or learning gains exists.

## Counts

Of 18 checks: PASS 13, PASS with a gap or note 5, FAIL 0, UNVERIFIED items listed below. Findings: High 2 (P8-1, P8-2), Medium 7 (P8-3, P8-4, P8-5, P8-6, P8-7, P8-11, P8-14) plus carried P7-9, Low 6 (P8-8, P8-9, P8-10, P8-12, P8-13, P8-15). Backend 1512 passed 3 skipped. Frontend 375 passed. Typecheck, lint, build all exit 0.

## Not checked

- Dockerfile, `.dockerignore`, `render.yaml`, `vercel.json`, GitHub workflows: not yet created.
- Deployed behaviour: `X-Forwarded-For` shape on Render, cold start timing, CORS from the real Vercel origin, memory under a 10 MB PDF in the container, session-expired UX after a restart.
- The Linux PDF RLIMIT path and the `pdf_upload` health flag on Linux.
- Real-model prompt-injection behaviour (live tests skipped by design).
- Text inside the PNG screenshots beyond two samples, and the inside of `phase07.7z`.
- `npm audit` and `pip-audit` (not installed and no approval to install). Dependency versions: backend pinned with `==`, frontend uses caret ranges with a lockfile.
- Current Google free-tier data terms, Render and Vercel free-tier limits (no web check).
- FreeLLMAPI key value (unknown to this review).
- Accessibility and 320 px layout were not re-run in this phase. The Phase 7 Playwright suite (216) was not repeated.
