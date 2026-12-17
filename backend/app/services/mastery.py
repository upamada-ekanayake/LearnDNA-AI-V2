"""Mastery use cases: BKT observations from independent responses, snapshots and the profile (design 9.3)."""
from __future__ import annotations

from typing import Any, Mapping, Optional

from app.domain import bayes, bkt

NOTE = "Mastery values use illustrative default parameters, not fitted to data."
OBSERVED_KINDS = ("diagnostic", "transfer")  # probes and assisted practice are never observations


def calibration_flag(confidence: int, correct: bool) -> Optional[str]:
    if confidence >= 4 and not correct:
        return "confident_error"
    if confidence <= 2 and correct:
        return "underconfident"
    return None


class MasteryService:
    def __init__(self, sessions, material, learner, snapshots, items, responses, diagnoses) -> None:
        self._sessions, self._material, self._learner = sessions, material, learner
        self._snapshots, self._items, self._responses, self._diagnoses = snapshots, items, responses, diagnoses

    # ---- writes -----------------------------------------------------------

    def observe(self, session_id: str, item: Mapping[str, Any], graded: Mapping[str, Any], confidence: int) -> bool:
        """Run BKT step 1 for one independent diagnostic or transfer response. False when not an observation."""
        if item["kind"] not in OBSERVED_KINDS or graded.get("assistance") != "independent":
            return False
        row = self._learner.get(session_id, item["concept_id"])
        if row is None:
            return False
        correct = bool(graded["correct"])
        self._learner.record_observation(
            session_id, item["concept_id"], bkt.observe(float(row["mastery"]), correct), correct, confidence,
            calibration_flag(confidence, correct))
        self.snapshot(session_id, "after_diagnosis" if item["kind"] == "diagnostic" else "after_transfer",
                      item["concept_id"])
        return True

    def snapshot(self, session_id: str, kind: str, concept_id: Optional[str] = None) -> None:
        rows = []
        for cid, state in self._material.list_learner_states(session_id).items():
            if concept_id is None or cid == concept_id:
                rows.append((cid, float(state["mastery"]), int(state["independent_observations"])))
        self._snapshots.add(session_id, kind, rows)

    # ---- profile ----------------------------------------------------------

    def profile(self, session_id: str) -> dict[str, Any]:
        states = self._material.list_learner_states(session_id)
        concepts = []
        for c in self._material.list_concepts(session_id):
            concepts.append({"concept_id": c["id"], "name": c["name"], **concept_view(states.get(c["id"]))})
        return {
            "concepts": concepts,
            "snapshots": self._snapshots.list(session_id),
            "transfer": self._transfer(session_id),
            "diagnosis": self._diagnosis(session_id),
            "note": NOTE,
        }

    def _transfer(self, session_id: str) -> Optional[dict[str, Any]]:
        for item in reversed(self._items.list_for_session(session_id)):
            if item["kind"] == "transfer":
                body = self._responses.get_body(session_id, item["id"])
                if body:
                    return {"subskill_scores": body["graded"]["subskills"], "verdict": body["graded"]["verdict"]}
        return None

    def _diagnosis(self, session_id: str) -> Optional[dict[str, Any]]:
        record = self._diagnoses.get(session_id)
        if record is None:
            return None
        return {"status": record["status"], "top_code": bayes.top_and_margin(record["data"]["posterior"])[0]}


def concept_view(row: Optional[Mapping[str, Any]]) -> dict[str, Any]:
    """Learner-state fields shared by the profile and the graph."""
    if row is None:
        return {"self_rating": None, "mastery": None, "mastery_state": "not_assessed", "observations": 0,
                "correct": 0, "low_evidence": True, "confidence_mean": None, "calibration": None}
    obs, ok, p = int(row["independent_observations"]), int(row["independent_correct"]), float(row["mastery"])
    return {"self_rating": row["self_rating"], "mastery": p, "mastery_state": bkt.mastery_state(p, obs, ok),
            "observations": obs, "correct": ok, "low_evidence": bkt.low_evidence(obs),
            "confidence_mean": row["confidence_mean"], "calibration": row["calibration"]}
