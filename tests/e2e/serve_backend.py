"""E2E backend launcher: the production rate limits (120 requests and 10 sessions per minute per IP)
would throttle a full browser run from one machine, so only the limits are raised here.
All other settings come from the environment set in playwright.config.ts (LLM_MODE=rules_only)."""
import sys
from pathlib import Path


def main() -> None:
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
    import uvicorn

    from app.main import create_app

    import os
    if os.environ.get("E2E_DEFAULT_LIMITS") == "1":  # production limits, used by the burst test on its own port
        uvicorn.run(create_app(), host="127.0.0.1", port=int(os.environ.get("E2E_PORT", "8766")))
        return
    uvicorn.run(create_app(overall_limit=100_000, session_limit=1_000), host="127.0.0.1", port=8765)


if __name__ == "__main__":
    main()

