"""Job runner: sample path (no model) and the extraction path behind ExtractionPort."""
from __future__ import annotations

import logging
from typing import Any, Callable, Mapping, Optional, Sequence

from app.ai.extraction import ModelExtraction
from app.ai.fake import RulesOnlyProvider
from app.ai.structured import StructuredClient
from app.domain.flow import State
from app.domain.graph import assign_layers, break_cycles, build_graph, drop_invalid_prerequisites
from app.domain.sources import Chunk, filter_refs
from app.services.errors import IngestError
from app.services.ingest import ingest_pdf_bytes
from app.services.ports import ExtractionPort

EXTRACTION_UNAVAILABLE = "extraction_unavailable"
DEFAULT_SAMPLE = "gradient_descent"
log = logging.getLogger("learndna.jobs")


class ExtractionUnavailable(Exception):
    """No extraction adapter is wired in."""


class UnavailableExtraction:
    """Default ExtractionPort until T10b: always refuses."""

    def extract(self, material_text: str) -> Mapping[str, Any]:
        raise ExtractionUnavailable(EXTRACTION_UNAVAILABLE)


def sample_rows(sample: Mapping[str, Any]) -> tuple[list[Chunk], list[dict[str, Any]]]:
    """Chunks per page and concepts with quotes verified against those chunks."""
    chunks: list[Chunk] = []
    page_chunk: dict[int, Chunk] = {}
    for i, page in enumerate(sample["pages"], start=1):
        text = page["text"]
        chunk = Chunk(id=f"c{i}", page=int(page["page"]), char_start=0, char_end=len(text), text=text)
        chunks.append(chunk)
        page_chunk[chunk.page] = chunk
    concepts = []
    for c in sample["concepts"]:
        refs = [
            {"chunk_id": page_chunk[r["page"]].id, "quote": r["quote"]}
            for r in c.get("source_refs", []) if r.get("page") in page_chunk
        ]
        kept, sourced = filter_refs(refs, chunks)
        concepts.append({
            "id": c["id"], "name": c["name"], "definition": c["definition"],
            "prerequisite_ids": c.get("prerequisite_ids", []), "source_refs": kept,
            "sourced": sourced, "origin": "sample", "ai_generated": False,
        })
    return chunks, concepts


def build_stored_graph(
    concepts: Sequence[Mapping[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, str]], dict[str, int]]:
    """Drop invalid prerequisites, break cycles, assign layers.

    Returns (concepts with only kept prerequisites, removed edges, layers).
    Edge direction is prerequisite -> dependent.
    """
    cleaned, dropped = drop_invalid_prerequisites(concepts)
    removed = [{"source": pid, "target": cid, "reason": "invalid_prerequisite"} for cid, pid in dropped]
    graph = build_graph(cleaned)
    for u, v, _ in break_cycles(graph):
        removed.append({"source": u, "target": v, "reason": "cycle"})
    layers = assign_layers(graph)
    for c in cleaned:
        c["prerequisite_ids"] = [p for p in graph.predecessors(c["id"])]
    return cleaned, removed, layers


class JobRunner:
    def __init__(
        self, jobs, material, sessions, sample: Mapping[str, Any], extraction: Optional[ExtractionPort] = None,
        provider_factory: Optional[Callable[[], Any]] = None, reserver: Any = None, pdf_worker: Any = None,
        mapper: Any = None, samples: Optional[Mapping[str, Mapping[str, Any]]] = None,
    ):
        self._jobs, self._material, self._sessions = jobs, material, sessions
        self._sample = sample
        self._samples: Mapping[str, Mapping[str, Any]] = samples if samples is not None else {DEFAULT_SAMPLE: sample}
        self._mapper = mapper
        self._extraction: ExtractionPort = extraction or UnavailableExtraction()
        self.provider_factory = provider_factory
        self.reserver = reserver
        self.pdf_worker = pdf_worker

    def create_job(self, session_id: str) -> str:
        return self._jobs.create(session_id, status="running", stage="reading")

    def has_sample(self, sample_id: str) -> bool:
        return sample_id in self._samples

    def _map_concepts(self, session_id: str) -> None:
        """Link the stored concepts to catalogs. A failure leaves them unmapped, so they stay source-only."""
        if self._mapper is None:
            return
        try:
            self._mapper.compute(session_id)
        except Exception as exc:
            log.error("concept mapping failed type=%s", type(exc).__name__)

    def run_sample(self, session_id: str, job_id: Optional[str] = None, sample_id: str = DEFAULT_SAMPLE) -> str:
        """Synchronous. reading -> building_graph -> done."""
        job_id = job_id or self.create_job(session_id)
        try:
            chunks, concepts = sample_rows(self._samples[sample_id])
            self._material.replace_chunks(session_id, chunks)
            self._sessions.set_state(session_id, State.MATERIAL_READY.value)
            self._jobs.update(job_id, stage="building_graph", progress=0.5)
            cleaned, removed, _ = build_stored_graph(concepts)
            self._material.replace_concepts(session_id, cleaned)
            self._material.replace_removed_edges(session_id, removed)
            self._map_concepts(session_id)
            self._sessions.set_state(session_id, State.GRAPH_READY.value)
            self._jobs.update(job_id, status="done", progress=1.0)
        except Exception:
            self._jobs.update(job_id, status="failed", error_code="graph_build_failed", fallback_used=True)
        return job_id

    def _fail(self, job_id: str, code: str, **extra: Any) -> None:
        self._jobs.update(job_id, status="failed", error_code=code, fallback_used=True, **extra)

    def _provider(self, session_id: str) -> Any:
        """The provider for this session, or None when no text may be sent to a model."""
        record = self._sessions.get(session_id)
        if record is None or record.llm_mode == "rules_only" or self.provider_factory is None:
            return None
        provider = self.provider_factory()
        return None if provider is None or isinstance(provider, RulesOnlyProvider) else provider

    def run_extraction(
        self, session_id: str, job_id: str, chunks: Sequence[Chunk], pdf_bytes: Optional[bytes] = None
    ) -> None:
        """Pasted text (chunks) or an uploaded PDF (pdf_bytes). Safe as a BackgroundTasks target.

        On any failure the session stays MATERIAL_READY (when chunks were stored) so the sample can still load.
        """
        try:
            self._jobs.update(job_id, stage="reading", progress=0.1)
            if pdf_bytes is not None:
                try:
                    chunks = ingest_pdf_bytes(pdf_bytes, self.pdf_worker)
                except IngestError as exc:
                    self._fail(job_id, exc.code)
                    return
            if chunks:
                self._material.replace_chunks(session_id, chunks)
                self._sessions.set_state(session_id, State.MATERIAL_READY.value)
            provider = self._provider(session_id)
            if provider is None or not chunks:
                self._fail(job_id, EXTRACTION_UNAVAILABLE)
                return
            self._jobs.update(job_id, stage="extracting", progress=0.3)
            client = StructuredClient(provider, self.reserver, session_id)
            result = ModelExtraction(client).extract_chunks(self._material.list_chunks(session_id))
            if result.fallback_used:
                self._fail(job_id, result.error_code or EXTRACTION_UNAVAILABLE,
                           truncated=result.truncated, used_chars=result.used_chars)
                return
            self._jobs.update(job_id, stage="building_graph", progress=0.8)
            cleaned, removed, _ = build_stored_graph(result.concepts)
            removed = [{"source": e["source"], "target": e["target"], "reason": "cycle"}
                       for e in result.removed_edges] + removed
            for c in cleaned:
                c.setdefault("origin", "material")
                c.setdefault("ai_generated", True)
            self._material.replace_concepts(session_id, cleaned)
            self._material.replace_removed_edges(session_id, removed)
            self._map_concepts(session_id)
            self._sessions.set_state(session_id, State.GRAPH_READY.value)
            self._jobs.update(job_id, status="done", progress=1.0,
                              truncated=result.truncated, used_chars=result.used_chars)
        except ExtractionUnavailable:
            self._fail(job_id, EXTRACTION_UNAVAILABLE)
        except Exception:
            self._fail(job_id, "extraction_failed")
