"""Per-concept learner state (self-rating prior and BKT mastery)."""
from __future__ import annotations

import time
from typing import Any, Optional

from app.repositories.db import unit_of_work


class LearnerStateRepository:
    def __init__(self, path):
        self._path = path

    def get(self, session_id: str, concept_id: str) -> Optional[dict[str, Any]]:
        with unit_of_work(self._path) as c:
            r = c.execute(
                "SELECT * FROM learner_concept_state WHERE session_id = ? AND concept_id = ?",
                (session_id, concept_id),
            ).fetchone()
        return dict(r) if r else None

    def save_ratings(self, session_id: str, rows: list[tuple[str, int, float]]) -> None:
        """Store (concept_id, self_rating, p_init). Only a prior: observations reset to 0."""
        with unit_of_work(self._path) as c:
            for concept_id, rating, p in rows:
                c.execute(
                    "INSERT INTO learner_concept_state(session_id, concept_id, self_rating, mastery,"
                    " independent_observations) VALUES (?,?,?,?,0)"
                    " ON CONFLICT(session_id, concept_id) DO UPDATE SET self_rating = excluded.self_rating,"
                    " mastery = excluded.mastery, independent_observations = 0, independent_correct = 0,"
                    " confidence_mean = NULL, calibration = NULL",
                    (session_id, concept_id, rating, p),
                )

    def set_mastery(self, session_id: str, concept_id: str, mastery: float) -> None:
        with unit_of_work(self._path) as c:
            c.execute(
                "UPDATE learner_concept_state SET mastery = ? WHERE session_id = ? AND concept_id = ?",
                (mastery, session_id, concept_id),
            )

    def record_observation(self, session_id: str, concept_id: str, mastery: float, correct: bool, confidence: int,
                           calibration: Optional[str]) -> None:
        """Store one independent observation: new mastery, counts, running confidence mean, latest calibration."""
        with unit_of_work(self._path) as c:
            c.execute(
                "UPDATE learner_concept_state SET mastery = :m,"
                " confidence_mean = (COALESCE(confidence_mean, 0) * independent_observations + :conf)"
                " / (independent_observations + 1),"
                " independent_observations = independent_observations + 1,"
                " independent_correct = independent_correct + :ok, calibration = :cal,"
                " last_independent_at = :now WHERE session_id = :s AND concept_id = :c",
                {"m": mastery, "conf": confidence, "ok": int(correct), "cal": calibration, "now": time.time(),
                 "s": session_id, "c": concept_id},
            )
