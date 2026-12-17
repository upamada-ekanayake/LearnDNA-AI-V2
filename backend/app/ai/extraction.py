"""Concept extraction behind ExtractionPort (design section 4). The model output is untrusted:
quotes are verified against stored chunk text and the graph is cleaned by pure domain functions."""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from typing import Any, Mapping, Optional, Sequence

from pydantic import Field, ValidationError

from app.ai.prompts import load_prompt
from app.ai.provider import ModelUnavailable, StructuredOutputError, TransportError
from app.ai.structured import StrictModel, StructuredClient
from app.domain.graph import MAX_CONCEPTS, MIN_CONCEPTS, break_cycles, build_graph
from app.domain.sources import Chunk, filter_refs

PURPOSE = "extract_concepts"
PROMPT = "extract_concepts.v1"
CALL_CHARS = 12_000
MAX_CALLS = 3
MAX_TOKENS = 4096  # a 30-concept reply is about 3,000 tokens; 1024 truncated the JSON mid-object
TIMEOUT_S = 90.0
TOO_FEW = "extraction_too_few_concepts"
UNAVAILABLE = "model_unavailable"
INVALID = "extraction_invalid"


class _Ref(StrictModel):
    page: int = Field(ge=0, le=100_000)
    quote: str = Field(max_length=240)


class _Concept(StrictModel):
    name: str = Field(min_length=1, max_length=80)
    definition: str = Field(default="", max_length=300)
    prerequisites: list[str] = Field(default_factory=list, max_length=10)
    confidence: Optional[float] = Field(default=None, ge=0, le=1)
    source_refs: list[_Ref] = Field(default_factory=list, max_length=3)


class _Output(StrictModel):
    """Envelope only. Each concept is validated on its own so one bad item cannot sink the reply."""
    concepts: list[dict[str, Any]] = Field(min_length=1, max_length=MAX_CONCEPTS)


def _validate_concept(item: dict[str, Any]) -> tuple[Optional[_Concept], int]:
    """Return (concept, dropped_refs). Invalid refs are removed whole (a quote is never shortened);
    any other error drops the concept."""
    try:
        return _Concept.model_validate(item), 0
    except ValidationError as err:
        bad = {e["loc"][1] for e in err.errors()
               if len(e["loc"]) >= 2 and e["loc"][0] == "source_refs" and isinstance(e["loc"][1], int)}
        only_refs = all(e["loc"] and e["loc"][0] == "source_refs" and len(e["loc"]) >= 2
                        for e in err.errors())
        refs = item.get("source_refs")
        if not bad or not only_refs or not isinstance(refs, list):
            return None, 0
        kept = {**item, "source_refs": [r for i, r in enumerate(refs) if i not in bad]}
        try:
            return _Concept.model_validate(kept), len(bad)
        except ValidationError:
            return None, 0


@dataclass
class ExtractionResult:
    concepts: list[dict[str, Any]] = field(default_factory=list)
    removed_edges: list[dict[str, Any]] = field(default_factory=list)
    used_chars: int = 0
    truncated: bool = False
    fallback_used: bool = False
    error_code: Optional[str] = None
    dropped_invalid: int = 0
    dropped_refs: int = 0


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.casefold()).strip("-")[:80]


def pack(chunks: Sequence[Chunk]) -> tuple[list[str], bool]:
    """Pack chunks in order into at most MAX_CALLS texts of at most CALL_CHARS characters each.
    Returns (texts, truncated)."""
    texts: list[str] = []
    buf = ""
    for ch in chunks:
        rest = ch.text
        header = f"[page {ch.page}]\n"
        while rest:
            room = CALL_CHARS - len(buf) - len(header) - 1
            if room <= 0:
                texts.append(buf)
                buf = ""
                if len(texts) >= MAX_CALLS:
                    return texts, True
                continue
            buf += header + rest[:room] + "\n"
            rest = rest[room:]
    if buf:
        texts.append(buf)
    return texts, False


class ModelExtraction:
    """ExtractionPort adapter. `extract_chunks` keeps page and chunk ids; `extract` takes plain text."""

    def __init__(self, client: StructuredClient) -> None:
        self._client = client

    def extract(self, material_text: str) -> Mapping[str, Any]:
        text = material_text or ""
        chunks = [Chunk(id=f"text-{i}", page=1, char_start=s, char_end=min(s + CALL_CHARS, len(text)),
                        text=text[s:s + CALL_CHARS]) for i, s in enumerate(range(0, len(text), CALL_CHARS))]
        return asdict(self.extract_chunks(chunks))

    def extract_chunks(self, chunks: Sequence[Chunk]) -> ExtractionResult:
        texts, truncated = pack(chunks)
        raw: list[_Concept] = []
        used = 0
        dropped = dropped_refs = 0
        prompt = load_prompt(PROMPT)
        for n, material in enumerate(texts):
            try:
                out = self._client.call(_Output, prompt, {"material": material}, PURPOSE,
                                        max_tokens=MAX_TOKENS, timeout_s=TIMEOUT_S)
            except (ModelUnavailable, StructuredOutputError, TransportError) as exc:
                code = INVALID if isinstance(exc, StructuredOutputError) else UNAVAILABLE
                if n == 0:
                    return ExtractionResult(used_chars=used, truncated=truncated, fallback_used=True,
                                            error_code=code)
                truncated = True  # later call failed: keep what we have
                break
            used += len(material)
            for item in out.concepts:
                c, refs_dropped = _validate_concept(item)
                if c is None:
                    dropped += 1
                else:
                    raw.append(c)
                    dropped_refs += refs_dropped
            if n == 0 and not raw:
                return ExtractionResult(used_chars=used, truncated=truncated, fallback_used=True,
                                        error_code=INVALID, dropped_invalid=dropped)
        res = self._build(raw, chunks, used, truncated)
        res.dropped_invalid, res.dropped_refs = dropped, dropped_refs
        return res

    def _build(self, raw: Sequence[_Concept], chunks: Sequence[Chunk], used: int, truncated: bool):
        merged: dict[str, dict[str, Any]] = {}
        for c in raw:
            cid = slugify(c.name)
            if not cid:
                continue
            m = merged.setdefault(cid, {"id": cid, "name": c.name.strip(), "definition": c.definition,
                                        "prereq_names": {}, "refs": []})
            if not m["definition"]:
                m["definition"] = c.definition
            for p in c.prerequisites:
                m["prereq_names"].setdefault(slugify(p), c.confidence if c.confidence is not None else 1.0)
            for r in c.source_refs:
                if (r.page, r.quote) not in [(x.page, x.quote) for x in m["refs"]]:
                    m["refs"].append(r)
        items = list(merged.values())[:MAX_CONCEPTS]
        if len(items) < MIN_CONCEPTS:
            return ExtractionResult(used_chars=used, truncated=truncated, fallback_used=True,
                                    error_code=TOO_FEW)
        by_page: dict[int, list[Chunk]] = {}
        for ch in chunks:
            by_page.setdefault(ch.page, []).append(ch)
        concepts: list[dict[str, Any]] = []
        for m in items:
            refs: list[dict[str, Any]] = []
            for r in m["refs"]:
                for ch in by_page.get(r.page, []):
                    kept, _ = filter_refs([{"chunk_id": ch.id, "quote": r.quote}], [ch])
                    if kept:
                        refs.extend(kept)
                        break
            ids = {i["id"] for i in items}
            pre = {p: w for p, w in m["prereq_names"].items() if p in ids and p != m["id"]}
            concepts.append({"id": m["id"], "name": m["name"], "definition": m["definition"],
                             "prerequisite_ids": list(pre), "prerequisite_weights": pre,
                             "source_refs": refs, "sourced": bool(refs)})
        graph = build_graph(concepts)
        removed = [{"source": u, "target": v, "weight": w} for u, v, w in break_cycles(graph)]
        for c in concepts:
            c["prerequisite_ids"] = [p for p in c["prerequisite_ids"] if graph.has_edge(p, c["id"])]
            del c["prerequisite_weights"]
        return ExtractionResult(concepts=concepts, removed_edges=removed, used_chars=used,
                                truncated=truncated)
