import json
from pathlib import Path

import pytest

from app.ai.fake import FakeProvider
from app.ai.provider import ModelUnavailable, TransportError
from app.ai.remediation import CatalogRemediation, ModelRemediation
from app.ai.structured import StructuredClient
from app.domain.wording import find_banned

CATALOG = json.loads((Path(__file__).parents[2] / "app" / "domain" / "catalog" / "gradient_descent.json")
                     .read_text(encoding="utf-8"))
EARLIER = [{"c": 3, "x0": 5}, {"x0": 5, "g": 4, "lr": 0.1}, {"x0": 2, "g": -2, "lr": 0.2}]
PURPOSE = "remediation"


class Reserver:
    def __init__(self, allow=100):
        self.allow, self.count = allow, 0

    def reserve(self, session_id):
        if self.count >= self.allow:
            return False
        self.count += 1
        return True


def model_gen(scripts, allow=100):
    prov = FakeProvider({PURPOSE: scripts})
    return ModelRemediation(StructuredClient(prov, Reserver(allow), "s1")), prov


def ctx(**kw):
    return {"seed": 7, "earlier_params": EARLIER, **kw}


def reply(text):
    return json.dumps({"lesson_md": text})


def test_a_and_b_lessons_differ():
    g = CatalogRemediation()
    a = g.generate(["DERIV_ERROR"], CATALOG, ctx())
    b = g.generate(["UPDATE_DIRECTION"], CATALOG, ctx())
    assert a["lesson_md"] != b["lesson_md"]
    assert a["origin"] == "catalog" and a["ai_generated"] is False
    assert a["hypothesis_codes"] == ["DERIV_ERROR"]
    assert all(len(p.split()) <= 250 for p in a["lesson_md"].split("\n## ") if p)


def test_inconclusive_returns_both_codes():
    out = CatalogRemediation().generate(["DERIV_ERROR", "UPDATE_DIRECTION"], CATALOG, ctx(inconclusive=True))
    assert out["hypothesis_codes"] == ["DERIV_ERROR", "UPDATE_DIRECTION"]
    assert "Differentiating" in out["lesson_md"] and "direction" in out["lesson_md"].lower()


def test_conclusive_uses_only_top_code():
    out = CatalogRemediation().generate(["DERIV_ERROR", "UPDATE_DIRECTION"], CATALOG, ctx())
    assert out["hypothesis_codes"] == ["DERIV_ERROR"]


def test_practice_is_assisted_fresh_and_distinct():
    out = CatalogRemediation().generate(["DERIV_ERROR"], CATALOG, ctx())
    items = out["practice"]
    assert len(items) == 3
    for it in items:
        assert it["assisted"] is True and it["independent"] is False
        assert it["hint"] and it["prompt_md"] and "{" not in it["prompt_md"]
        for e in EARLIER:
            assert all(it["params"][k] != e[k] for k in it["params"] if k in e)
    for i, x in enumerate(items):
        for y in items[i + 1:]:
            assert all(x["params"][k] != y["params"][k] for k in x["params"] if k in y["params"])


def test_practice_is_deterministic_for_a_seed():
    g = CatalogRemediation()
    assert g.generate(["LR_MISUSE"], CATALOG, ctx())["practice"] == g.generate(["LR_MISUSE"], CATALOG, ctx())["practice"]


def test_fallback_when_provider_fails():
    gen, _ = model_gen([TransportError("down", retryable=False)])
    out = gen.generate(["DERIV_ERROR"], CATALOG, ctx())
    assert out["origin"] == "catalog" and out["ai_generated"] is False and len(out["practice"]) == 3


def test_fallback_when_cap_reached():
    gen, prov = model_gen([reply("Plain text.")], allow=0)
    out = gen.generate(["DERIV_ERROR"], CATALOG, ctx())
    assert out["origin"] == "catalog" and prov.calls == []


def test_over_long_model_text_falls_back():
    gen, _ = model_gen([reply("word " * 251)])
    assert gen.generate(["DERIV_ERROR"], CATALOG, ctx())["origin"] == "catalog"


def test_banned_word_falls_back():
    gen, _ = model_gen([reply("The slope is certain to be negative here.")])
    assert gen.generate(["DERIV_ERROR"], CATALOG, ctx())["origin"] == "catalog"


def test_html_falls_back():
    gen, _ = model_gen([reply("Use <b>2(x - c)</b> for the slope.")])
    assert gen.generate(["DERIV_ERROR"], CATALOG, ctx())["origin"] == "catalog"


def test_happy_path_uses_model_text_and_catalog_practice():
    text = "Find the slope with 2 * (x - c). Check the sign first."
    gen, prov = model_gen([reply(text)])
    out = gen.generate(["DERIV_ERROR"], CATALOG, ctx())
    assert out["origin"] == "ai" and out["ai_generated"] is True
    assert out["lesson_md"] == text
    assert out["practice"] == CatalogRemediation().generate(["DERIV_ERROR"], CATALOG, ctx())["practice"]
    sent = " ".join(m.content for m in prov.calls[0].messages)
    assert "DERIV_ERROR" in sent and "s1" not in sent.replace("data-", "")


def test_remediation_prompt_scan():
    text = (Path(__file__).parents[2] / "app" / "ai" / "prompts" / "remediation.v1.md").read_text(encoding="utf-8")
    assert "{{DELIMITER}}" in text
    assert "<data>" not in text.lower() and "</data>" not in text.lower()
    assert find_banned(text) == []


def test_latex_dollar_markup_is_stripped_from_model_lessons():
    text = "The slope of $f(x) = (x - c)^2$ is $2(x - c)$. Example: $$f'(4) = 6$$ and \\(x\\) grows."
    gen, _ = model_gen([reply(text)])
    out = gen.generate(["DERIV_ERROR"], CATALOG, ctx())
    assert out["origin"] == "ai"
    assert "$" not in out["lesson_md"] and "\\(" not in out["lesson_md"] and "\\)" not in out["lesson_md"]
    assert "f(x) = (x - c)^2" in out["lesson_md"] and "f'(4) = 6" in out["lesson_md"]


def test_latex_commands_become_plain_symbols():
    gen, _ = model_gen([reply("Multiply $2 \\cdot (x - c)$ and then use $\\times$ with the rate.")])
    out = gen.generate(["DERIV_ERROR"], CATALOG, ctx())
    assert out["origin"] == "ai" and "\\" not in out["lesson_md"]
    assert "2 * (x - c)" in out["lesson_md"]
