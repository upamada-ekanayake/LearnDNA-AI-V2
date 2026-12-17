"""Loop driver for the probability family over HTTP (same style as tests/loop_run.py, no network, no model)."""
from __future__ import annotations
from fastapi.testclient import TestClient
from app.domain import probability
from app.main import create_app
from tests.conftest import make_settings
from tests.loop_run import BASE, Loop

TARGET = "conditional_probability"


class ProbLoop(Loop):
    """A rules-only session on the built-in probability sample, baseline on `conditional_probability`."""

    def __init__(self, app=None, rating: int = 3, start: bool = True):
        self.app = app or create_app(make_settings(), session_limit=1000)
        self.client = TestClient(self.app, raise_server_exceptions=False)
        body = self.client.post(BASE, json={"llm_mode": "rules_only"}).json()
        self.sid, self.h = body["session_id"], {"X-Session-Token": body["token"]}
        r = self.post("material", {"sample": "probability"})
        assert r.status_code == 202, r.text
        self.baseline_response = self.client.put(f"{BASE}/{self.sid}/baseline", headers=self.h, json={
            "ratings": [{"concept_id": TARGET, "rating": rating}], "target_concept_id": TARGET})
        if start:
            self.post("advance", {"event": "start_assessing"})

    def item_body(self, item_id, persona, phase, confidence=3, **over):
        stored = self.stored(item_id)
        r = probability.persona_response(persona, phase, {"kind": stored["template_id"], "params": stored["params"]})
        reasoning = r["reasoning"] if len(r["reasoning"]) >= 10 or r["dont_know"] else "Worked this out on paper."
        body = {"item_id": item_id, "answer": r["answer"], "dont_know": r["dont_know"], "reasoning": reasoning,
                "confidence": confidence, "step_fields": r["step_fields"] or None, "hints_used": 0}
        body.update(over)
        return body

    def concept(self):
        return next(c for c in self.profile()["concepts"] if c["concept_id"] == TARGET)

    def top(self) -> str:
        return self.get("/diagnosis").json()["top_code"]

    def run_to_transfer(self, persona="P_REVERSED", after=None):
        """Wrong first answer, probes, remediation, practice, then the independent check. Returns its response."""
        self.diagnose(persona)
        self.to_practice()
        self.practice_all(after or persona)
        self.advance("practice_done")
        return self.transfer(after or persona)
