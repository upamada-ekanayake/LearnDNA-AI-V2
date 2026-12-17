"""Material ingestion: paste limits, PDF checks, chunking. Nothing is written to disk.

Service functions only. The POST /sessions/{id}/material endpoint is deferred to T8/T10.
"""
from __future__ import annotations

from typing import BinaryIO, Optional, Protocol, Sequence

from app.domain.sources import Chunk
from app.services.errors import IngestError
from app.services.pdf_worker import PdfExtraction, default_worker

MIN_PASTE_CHARS = 200
MAX_PASTE_CHARS = 40_000
MAX_CHUNK_CHARS = 2_000
MAX_PDF_BYTES = 10 * 1024 * 1024
PDF_MAGIC = b"%PDF-"
_READ_BLOCK = 64 * 1024


class PdfExtractor(Protocol):
    def is_supported(self) -> bool: ...
    def extract(self, data: bytes) -> PdfExtraction: ...


def read_limited(stream: BinaryIO, limit: int = MAX_PDF_BYTES) -> bytes:
    """Read a body in blocks and fail as soon as it exceeds `limit`, never buffering more than limit + 1 block."""
    parts: list[bytes] = []
    size = 0
    while True:
        block = stream.read(_READ_BLOCK)
        if not block:
            return b"".join(parts)
        size += len(block)
        if size > limit:
            raise IngestError("file_too_large", f"The file is larger than {limit // (1024 * 1024)} MB.")
        parts.append(block)


def chunk_text(text: str, page: int = 1, first_id: int = 1) -> list[Chunk]:
    """Split one page of text into chunks of at most 2,000 chars, preferring whitespace boundaries.

    char_start/char_end are offsets into `text`, so text[char_start:char_end] == chunk.text.
    """
    chunks: list[Chunk] = []
    n = len(text)
    pos = 0
    while pos < n:
        while pos < n and text[pos].isspace():
            pos += 1
        if pos >= n:
            break
        end = min(pos + MAX_CHUNK_CHARS, n)
        if end < n:
            cut = max(text.rfind(" ", pos, end), text.rfind("\n", pos, end))
            if cut > pos:
                end = cut
        piece = text[pos:end].rstrip()
        if piece:
            chunks.append(
                Chunk(id=f"c{first_id + len(chunks)}", page=page, char_start=pos, char_end=pos + len(piece), text=piece)
            )
        pos = end
    return chunks


def _chunk_pages(pages: Sequence[tuple[int, str]]) -> list[Chunk]:
    chunks: list[Chunk] = []
    for page, text in pages:
        chunks.extend(chunk_text(text, page=page, first_id=len(chunks) + 1))
    return chunks


def ingest_text(text: str) -> list[Chunk]:
    stripped = text.strip()
    if len(stripped) < MIN_PASTE_CHARS:
        raise IngestError("text_too_short", f"Paste at least {MIN_PASTE_CHARS} characters.")
    if len(stripped) > MAX_PASTE_CHARS:
        raise IngestError("text_too_long", f"Paste at most {MAX_PASTE_CHARS:,} characters.")
    return chunk_text(stripped, page=1)


def ingest_pdf_bytes(data: bytes, worker: Optional[PdfExtractor] = None) -> list[Chunk]:
    if not data.startswith(PDF_MAGIC):
        raise IngestError("not_a_pdf", "The file is not a PDF.")
    if len(data) > MAX_PDF_BYTES:
        raise IngestError("file_too_large", "The file is larger than 10 MB.")
    worker = worker or default_worker()
    if not worker.is_supported():
        raise IngestError(
            "pdf_upload_disabled",
            "PDF upload is unavailable on this server. Paste text or use the sample material.",
        )
    extraction = worker.extract(data)
    pages = [(n, t) for n, t in extraction.pages if t.strip()]
    if not pages:
        raise IngestError(
            "no_text_layer",
            "This PDF has no text layer (scanned PDFs are not supported). Paste text or use the sample material.",
        )
    return _chunk_pages(pages)
