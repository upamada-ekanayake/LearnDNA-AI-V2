"""Remediation use case: generate the lesson and assisted practice once per loop, then serve it (design 6, 9.1)."""
from __future__ import annotations

import zlib
from typing import Any, Mapping

from app.ai.remediation import CatalogRemediation, ModelRemediation
from app.ai.structured import StructuredClient
from app.domain.flow import State
from app.services import families, items as item_factory
from app.services.flow import FlowError
from app.services.ports import RemediationGenerator

ASSISTED_NOTE = "Assisted practice does not count toward mastery."
PRACTICE_COUNT = 3
LEGAL_STATES = (State.REMEDIATING.value, State.PRACTICING.value)


class FamilyCatalogRemediation(CatalogRemediation):
    """Catalog lesson text; practice items come from the family generators and the family prompt renderer."""
    def __init__(self, family) -> None:
        self._family = family
    def _practice(self, code: str, catalog: Mapping[str, Any], context: Mapping[str, Any]) -> list[dict]:
        seed = int(context.get("seed", 0))
        used: list[Mapping[str, Any]] = list(context.get("earlier_params", []))
        items = []
        for n, spec in enumerate(catalog["lessons"][code]["practice"][:PRACTICE_COUNT]):
            item = self._family.make_probe_item(spec["template"], seed + n, used)
            used.append(item["params"])
            items.append({"template": spec["template"], "params": item["params"],
                          "prompt_md": self._family.practice_prompt(spec["template"], item["params"], catalog),
                          "hint": spec["hint"], "assisted": True, "independent": False})
        return items
class RemediationService:
    def __init__(self, sessions, items, diagnoses, catalogs, remediations, events,
                 provider=None, usage_reserver=None) -> None:
        self._sessions, self._items, self._diagnoses = sessions, items, diagnoses
        self._catalogs, self._remediations, self._events = catalogs, remediations, events
        self._provider, self._reserver = provider, usage_reserver

    # ---- generator --------------------------------------------------------

    def _generator(self, record, family) -> RemediationGenerator:
        """Catalog text in rules-only mode; the model rewrite otherwise, which always falls back to the catalog."""
        catalog_text = FamilyCatalogRemediation(family)
        if record.llm_mode == "rules_only" or self._provider is None or self._reserver is None:
            return catalog_text
        return ModelRemediation(StructuredClient(self._provider, self._reserver, record.id), fallback=catalog_text)

    def _family(self, session_id: str):
        family = families.find_family(families.catalog_id_of(self._sessions.get(session_id)))
        if family is None:
            raise FlowError(409, "diagnosis_unavailable", "Diagnosis is not available for this concept yet.")
        return family

    # ---- queries ----------------------------------------------------------

    def get(self, record) -> dict[str, Any]:
        state = self._sessions.get(record.id).state
        if state not in LEGAL_STATES:
            raise FlowError(409, "invalid_state", f"No remediation is available in state {state}.")
        loop = self._events.current_loop(record.id)
        stored = self._remediations.get(record.id, loop) or self._generate(record, loop)
        family = self._family(record.id)
        practice = [item_factory.public_item(self._items.get(record.id, i), family) for i in stored["item_ids"]]
        return {"id": stored["id"], "hypothesis_codes": stored["hypothesis_codes"], "lesson_md": stored["lesson_md"],
                "practice_items": practice, "origin": stored["origin"], "ai_generated": stored["ai_generated"],
                "assisted_note": ASSISTED_NOTE}

    def next_practice(self, record) -> dict[str, Any]:
        """The next practice item that has no response yet (POST /items/next in PRACTICING)."""
        stored = self._remediations.get(record.id, self._events.current_loop(record.id))
        for item_id in (stored["item_ids"] if stored else []):
            if self._items.is_unanswered(record.id, item_id):
                return item_factory.public_item(self._items.get(record.id, item_id), self._family(record.id))
        raise FlowError(409, "invalid_state", "Every practice item is answered. Finish the practice to continue.")

    # ---- generation -------------------------------------------------------

    def _generate(self, record, loop: int) -> dict[str, Any]:
        diagnosis = self._diagnoses.get(record.id)
        if diagnosis is None:
            raise FlowError(409, "invalid_state", "No diagnosis is available for remediation.")
        resolved = families.resolve(self._sessions, self._catalogs, record.id)
        if resolved is None:
            raise FlowError(409, "diagnosis_unavailable", "Diagnosis is not available for this concept yet.")
        family, catalog = resolved
        posterior = diagnosis["data"]["posterior"]
        order = {h["code"]: n for n, h in enumerate(catalog["hypotheses"])}
        codes = sorted(posterior, key=lambda c: (-posterior[c], order.get(c, 99)))[:2]
        earlier = self._items.list_for_session(record.id)
        seed = zlib.crc32(record.id.encode()) % 100000 + len(earlier)
        generator = self._generator(record, family)

        def draw(earlier_params: list[dict[str, float]]) -> Mapping[str, Any]:
            context = {"seed": seed, "earlier_params": earlier_params,
                       "inconclusive": diagnosis["status"] == "inconclusive"}
            return generator.generate(codes, catalog, context)

        made = item_factory.draw_fresh(draw, earlier)
        concept = self._sessions.get(record.id).target_concept_id or ""
        item_ids = []
        for p in made["practice"]:
            created = self._items.create(
                record.id, concept, "practice", p["template"], p["prompt_md"], p["params"],
                {"answer": family.truth(p["template"], p["params"])}, independent=False, hints=[p["hint"]],
                loop=loop)
            item_ids.append(created["id"])
        data = {"hypothesis_codes": list(made["hypothesis_codes"]), "lesson_md": made["lesson_md"],
                "origin": made["origin"], "ai_generated": bool(made["ai_generated"]), "item_ids": item_ids}
        return self._remediations.create(record.id, loop, data) or self._remediations.get(record.id, loop) or data
