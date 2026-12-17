# Provider check (T3)
Gemini is the primary live provider (Phase 04). FreeLLMAPI stays as an optional OpenAI-compatible provider. No key or `.env` content is recorded here.

## Key hygiene
The FreeLLMAPI key that appeared in chat during development is no longer used anywhere: `backend/.env` holds a Gemini key, and the live-test guard skips if that old key is ever configured again. Revocation could not be verified from here. **Revoke that FreeLLMAPI key yourself.** The Gemini key pasted in chat is also exposed in the conversation. Treat it as temporary and rotate it at https://aistudio.google.com/apikey when you finish. A scan of the repository (excluding `backend/.env`, `node_modules`, venvs and `.git`) found the Gemini key in no file.

## Gemini: compatibility (measured 2026-12-16)
Endpoint `https://generativelanguage.googleapis.com/v1beta/openai`, `Authorization: Bearer <key>`, handled by the existing `OpenAICompatibleProvider`.
| Check | Result |
|---|---|
| `GET /models` with Bearer auth | HTTP 200, 71 models. Ids are listed as `models/gemini-...`. |
| `chat/completions` with the bare id (`gemini-3.5-flash-lite`) | HTTP 200. `choices[0].message.content`, `finish_reason: "stop"`, `usage` present. Responses add `message.extra_content.google.thought_signature`, which is ignored. |
| `chat/completions` with the `models/` prefix | The provider strips the prefix, so either spelling in `LLM_MODEL` works. |
| `system` role messages | Accepted. |
| `gemini-2.5-flash`, `gemini-2.5-flash-lite` | HTTP 404 "no longer available to new users" (both spellings). Not usable with this key. |
| Rate limits | The free tier returns HTTP 429 when calls come in bursts (seen on `gemini-3.1-flash-lite`, `gemini-3.5-flash`, `gemini-flash-latest`) and HTTP 503 "high demand" once on `gemini-flash-latest`. |
| `gemini-flash-latest`, `gemini-3.5-flash` | Slow: a tiny completion took 42 to 45 s (thinking models). |

Provider changes for Gemini:
- `backend/app/ai/openai_compatible.py:17` strips the `models/` prefix.
- `openai_compatible.py:37-42` maps HTTP 429 to a retryable error carrying `retry_after_s` (the `Retry-After` header, else 2 s). 5xx carries a 1 s default.
- `openai_compatible.py:48-53` reads `finish_reason` and treats null or empty content as a malformed reply.
- `backend/app/ai/structured.py:129-135`: the single retry waits `retry_after_s` first and is skipped when the wait is over 10 s.
- `extraction.py:127` and `reasoning.py:188`: a `TransportError` now means "model unavailable" and the caller falls back, instead of the error escaping (it would have been an HTTP 500 on `POST /responses`).
- Still one HTTP attempt per `complete()` and one usage reservation per attempt.

## Gemini: T3 trials
Same criteria as `design.md` section 5: at least 9/10 repair-free valid on extraction and on reasoning parsing, ranked by validity, median latency, p95. Real code paths: `ModelExtraction.extract_chunks` on the three `sample_material.json` pages, and `StructuredClient` with the `parse_reasoning` prompt, alternating Student A (slope 4, subtract) and Student B ("minus four ... adding"). Repair-free means valid with exactly 1 reserved provider call, so a transport retry also counts against a trial. Trials were paced 3 to 6 s apart after the first runs hit 429. Early stop once 9/10 was out of reach.

| Candidate | Extraction repair-free / valid | Ext. median / p95 ms | Reasoning repair-free / valid | Rea. median / p95 ms | Verdict |
|---|---|---|---|---|---|
| gemini-3.5-flash-lite | 10/10 / 10 | 1945 / 8313 | 10/10 / 10 (paced rerun) | 1789 / 3250 | meets the bar |
| gemini-3.1-flash-lite | 10/10 / 10 | 2289 / 5531 | 10/10 / 10 (paced rerun) | 1328 / 6969 | meets the bar |
| gemini-flash-latest | 3/5 / 5 (stopped) | 6875 / 96922 | 5/7 / 6 (stopped, one 429) | 3296 / 14531 | fails |
| gemini-3.5-flash | 7/9 / 9 (stopped) | 55625 / 94985 | 3/4 / 3 (stopped by 429) | 3703 / 5047 | fails |
| gemini-2.5-flash | 404 | | | | not available |
| gemini-2.5-flash-lite | 404 | | | | not available |

p95 over 10 trials is the slowest trial. The first, unpaced reasoning runs of the two lite models had retries caused by 429 (3.5-flash-lite 8/10 repair-free, 3.1-flash-lite stopped at trial 8 by a 429). Those are not hidden: bursts above roughly 10 calls per minute hit the free-tier limit. The paced reruns, with every call logged as `ok:stop`, are the figures in the table. The lite models were added to the brief's candidate list because the two 2.5 models return 404. The API does not report free-tier status, no billing was enabled, and no model was knowingly paid-only.

## Decision
`LLM_MODEL=gemini-3.5-flash-lite` (set in `backend/.env`). It and `gemini-3.1-flash-lite` both meet the bar and are within noise on latency. 3.5-flash-lite is chosen because Google's own 404 message names it as the replacement for the retired 2.5 models, so it is the likelier to stay available. The thinking models (`gemini-flash-latest`, `gemini-3.5-flash`) fail the repair-free bar and take 40 to 95 s per extraction. The choice is provisional: model availability for new keys changes, so re-run the trials if a model starts returning 404.

## FreeLLMAPI (optional, earlier measurements, not used now)
Local OpenAI-compatible gateway at port 3001. `GET /models` returned 353 models and needed a key (401 without). To use it again set `LLM_BASE_URL=http://localhost:3001/v1`, a new key and `LLM_MODEL=auto:fast-chat` in `backend/.env`. Nothing in the settings requires it.

Earlier trials (10 per cell, fewer after early stops; "after fix" is after the extraction token and timeout fix):

| Candidate | Extraction repair-free (first / after fix) | Ext. median / p95 ms (after fix) | Reasoning repair-free |
|---|---|---|---|
| auto:fast-chat | 6/10 / 10/10 | 8664 / 22889 | 10/10 |
| auto | 5/10 / 10/10 | 3109 / 16983 | 10/10 |
| qwen3.8-27b | 2/5 / 1/4 (HTTP 429) | 38 / 2108 | 0/3 (HTTP 429) |
| minimax-m3.1-flash | 0/3 | | 0/3 |

The first-run extraction failures came from `max_tokens=1024` truncating the JSON mid-object. The fix is `max_tokens=4096`, `timeout_s=90` (`extraction.py:21-23`) and per-concept validation (`extraction.py:41-74`). Several named routes returned 502, 429 or timed out during screening. `auto:fast-chat` was the pick on that gateway.

## Limitations
- One session per candidate on one day, at most 10 trials per cell, so the rates are coarse.
- Free-tier quota and model availability change without notice.
- For the single 2-call trials on `gemini-flash-latest` and `gemini-3.5-flash` extraction, the cause (retry or repair) was not logged.
- The Student A/B texts in the trials are one sentence each, not a full classroom set.
