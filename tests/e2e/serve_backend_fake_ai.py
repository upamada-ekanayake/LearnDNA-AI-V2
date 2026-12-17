"""E2E backend launcher with a deterministic FAKE model provider. No network and no real key is ever used.

The server runs in LLM_MODE=model with dummy local provider values (set in playwright.fake-ai.config.ts), but
`build_provider` is replaced before the app is created, so every model call goes to `E2EFakeProvider`.
The launcher is started with a working directory that has no `.env` file, so the real backend/.env is not read.

Scenario selection (by the text of the pasted or uploaded material):
- a text containing "outage drill" makes the extraction call fail (provider unavailable);
- a text containing "thin drill" gets a reply with only two concepts, below the minimum (too few concepts);
- any other text gets a reply that lists concepts whose quotes are copied from that text, with the page taken
  from the `[page N]` markers in the request, so every quote is an exact substring of the material.
Every other model purpose (remediation rewrite, grading, teach-back) is unavailable, so the built-in rules and
catalog content are used."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

# (concept name, definition, prerequisites, sentence that must be quoted when present, quote to use)
CONCEPTS = [
    ("Function", "A rule that takes an input and returns an output.", [],
     "A function takes an input and returns an output."),
    ("Derivative", "The slope of a function's graph at a point.", ["Function"],
     "The derivative of a function gives the slope of its graph at a point."),
    ("Gradient", "The direction of steepest increase of the loss.", ["Derivative"],
     "The gradient of the loss points in the direction of steepest increase."),
    ("Learning rate", "A small positive number that scales each step.", [],
     "The learning rate alpha is a small positive number that scales each step."),
    ("Gradient descent parameter update", "Updates a parameter by subtracting the learning rate alpha times the gradient of the loss.",
     ["Gradient", "Learning rate"], "theta := theta - alpha * gradient"),
    ("Convergence", "The parameter values stop changing noticeably as iterations grow.", ["Gradient descent parameter update"],
     "Convergence means the parameter values stop changing noticeably as the number of iterations grows."),
    ("Stochastic gradient descent", "Gradient descent that estimates the gradient from a random mini-batch.",
     ["Gradient descent parameter update"],
     "Stochastic gradient descent estimates the gradient from a random mini-batch of the training examples."),
    ("Gradient boosting", "An ensemble method that adds decision trees one at a time.", [],
     "Gradient boosting is an unrelated ensemble method built from decision trees."),
]
PAGE_MARK = re.compile(r"\[page (\d+)\]\n")


def build_reply(material: str, limit: int = len(CONCEPTS)) -> str:
    parts = PAGE_MARK.split(material)  # ['', '1', text1, '2', text2, ...]
    pages = [(int(parts[i]), parts[i + 1]) for i in range(1, len(parts) - 1, 2)]
    concepts = []
    for name, definition, prereqs, quote in CONCEPTS[:limit]:
        refs = []
        for page, text in pages:
            if quote in text:
                refs.append({"page": page, "quote": quote})
                break
        concepts.append({"name": name, "definition": definition, "prerequisites": prereqs, "source_refs": refs})
    return json.dumps({"concepts": concepts})


def main() -> None:
    import uvicorn
    import app.main as main_module
    from app.ai.fake import FakeProvider
    from app.ai.provider import LLMRequest, LLMResponse, ModelUnavailable

    class E2EFakeProvider(FakeProvider):
        def __init__(self) -> None:
            super().__init__({})

        def complete(self, req: LLMRequest) -> LLMResponse:
            if req.purpose != "extract_concepts":
                raise ModelUnavailable("fake provider: purpose not scripted")
            material = req.messages[-1].content if len(req.messages) < 3 else req.messages[1].content
            if "outage drill" in material.casefold():
                raise ModelUnavailable("fake provider: scripted outage")
            if "thin drill" in material.casefold():
                return LLMResponse(text=build_reply(material, 2), latency_ms=1)
            return LLMResponse(text=build_reply(material), latency_ms=1)

    main_module.build_provider = lambda _settings: E2EFakeProvider()
    from app.core.settings import Settings
    settings = Settings(_env_file=None)  # values come from the process environment only
    app = main_module.create_app(settings, overall_limit=100_000, session_limit=1_000)
    uvicorn.run(app, host="127.0.0.1", port=8765)


if __name__ == "__main__":
    main()
