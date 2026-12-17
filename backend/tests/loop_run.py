"""Test driver for the full learning loop over HTTP. Item parameters are read from the items repository."""
from __future__ import annotations

from fastapi.testclient import TestClient

from app.domain import demo
from app.main import create_app
from tests.conftest import make_settings

TARGET = "update_rule"
BASE = "/api/v1/sessions"


def make_app():
    return create_app(make_settings(), session_limit=1000)


class Loop:
    def __init__(self, app=None, rating: int = 3, llm_mode: str = "rules_only"):
        self.app = app or make_app()
        self.client = TestClient(self.app, raise_server_exceptions=False)
        body = self.client.post(BASE, json={"llm_mode": llm_mode}).json()
        self.sid, self.h = body["session_id"], {"X-Session-Token": body["token"]}
        self.post("material", {"sample": "gradient_descent"})
        self.client.put(f"{BASE}/{self.sid}/baseline", headers=self.h, json={
            "ratings": [{"concept_id": TARGET, "rating": rating}], "target_concept_id": TARGET})
        self.post("advance", {"event": "start_assessing"})

    # ---- raw http ----
    def post(self, path, body=None):
        return self.client.post(f"{BASE}/{self.sid}/{path}", json=body if body is not None else {}, headers=self.h)

    def get(self, path=""):
        return self.client.get(f"{BASE}/{self.sid}{path}", headers=self.h)

    def advance(self, event):
        return self.post("advance", {"event": event})

    @property
    def state(self) -> str:
        return self.get().json()["state"]

    # ---- answering ----
    def stored(self, item_id):
        return self.app.state.items.get(self.sid, item_id)

    def item_body(self, item_id, persona, phase, confidence=3, **over):
        stored = self.stored(item_id)
        r = demo.persona_response(persona, phase, {"kind": stored["template_id"], "params": stored["params"]})
        reasoning = r["reasoning"] if len(r["reasoning"]) >= 10 or r["dont_know"] else "Worked this out on paper."
        body = {"item_id": item_id, "answer": r["answer"], "dont_know": r["dont_know"], "reasoning": reasoning,
                "confidence": confidence, "step_fields": r["step_fields"] or None, "hints_used": 0}
        body.update(over)
        return body

    def respond(self, persona="A", phase="before", confidence=3, **over):
        item = self.post("items/next").json()
        assert "id" in item, item
        return self.post("responses", self.item_body(item["id"], persona, phase, confidence, **over)).json()

    def probe_all(self, persona="A"):
        nxt = self._last_next
        while nxt["state"] == "PROBING":
            nxt = self.respond(persona)["next"]
        self._last_next = nxt
        return nxt

    def diagnose(self, persona="A", confidence=3, **over):
        """Wrong diagnostic, then probes until a conclusion. Returns the last `next`."""
        self._last_next = self.respond(persona, "before", confidence, **over)["next"]
        return self.probe_all(persona)

    # ---- loop stages ----
    def remediation(self):
        return self.get("/remediation")

    def to_practice(self):
        assert self.advance("to_remediation").status_code == 200
        assert self.remediation().status_code == 200
        assert self.advance("remediation_viewed").status_code == 200

    def practice_all(self, persona="A"):
        out = []
        for _ in range(3):
            out.append(self.respond(persona, "after"))
        return out

    def to_transfer(self, persona="A"):
        self.to_practice()
        self.advance("practice_done")

    def transfer(self, persona="A", phase="after", **over):
        return self.respond(persona, phase, 3, **over)

    # ---- profile ----
    def profile(self):
        return self.get("/profile").json()

    def concept(self):
        return next(c for c in self.profile()["concepts"] if c["concept_id"] == TARGET)

    def mastery(self) -> float:
        return self.concept()["mastery"]
