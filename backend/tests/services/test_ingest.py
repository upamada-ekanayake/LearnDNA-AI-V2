import io

import pytest

from app.services import ingest
from app.services.errors import IngestError
from app.services.pdf_worker import PdfExtraction
from tests.services.pdf_factory import build_pdf

MB = 1024 * 1024


class FakeWorker:
    """Stands in for the child process so these tests never spawn one."""

    def __init__(self, pages=None, supported=True):
        self.pages = pages or []
        self.supported = supported
        self.calls = 0

    def is_supported(self):
        return self.supported

    def extract(self, data):
        self.calls += 1
        return PdfExtraction(pages=self.pages, peak_bytes=1)


def code_of(fn, *a, **k):
    with pytest.raises(IngestError) as exc:
        fn(*a, **k)
    return exc.value.code


# ---- paste -----------------------------------------------------------------

def test_paste_too_short_rejected():
    assert code_of(ingest.ingest_text, "x" * 199) == "text_too_short"


def test_paste_too_long_rejected():
    assert code_of(ingest.ingest_text, "x" * 40_001) == "text_too_long"


def test_paste_boundaries_accepted():
    assert ingest.ingest_text("a" * 200)
    assert ingest.ingest_text(("word " * 8000)[:40_000])


def test_paste_length_counts_stripped_text():
    assert code_of(ingest.ingest_text, " " * 500 + "short") == "text_too_short"


def test_paste_chunks_keep_page_and_offsets():
    text = ("sentence number one. " * 400).strip()
    chunks = ingest.ingest_text(text)
    assert len(chunks) > 1
    for c in chunks:
        assert c.page == 1 and len(c.text) <= 2000
        assert text[c.char_start : c.char_end] == c.text
    assert len({c.id for c in chunks}) == len(chunks)


def test_chunks_cover_text_without_gaps_except_whitespace():
    text = "alpha beta gamma " * 300
    chunks = ingest.ingest_text(text.strip())
    joined = " ".join(c.text for c in chunks)
    assert joined.split() == text.split()


def test_unbroken_text_is_hard_split_at_2000():
    chunks = ingest.ingest_text("x" * 5000)
    assert [len(c.text) for c in chunks] == [2000, 2000, 1000]


# ---- read_limited ----------------------------------------------------------

def test_read_limited_returns_small_body():
    assert ingest.read_limited(io.BytesIO(b"abc"), 10) == b"abc"


def test_read_limited_rejects_oversize_early():
    class Counting(io.BytesIO):
        total = 0

        def read(self, n=-1):
            data = super().read(n)
            Counting.total += len(data)
            return data

    stream = Counting(b"0" * (30 * MB))
    assert code_of(ingest.read_limited, stream, 10 * MB) == "file_too_large"
    assert Counting.total <= 10 * MB + 64 * 1024  # never buffered far beyond the limit


def test_read_limited_accepts_exactly_the_limit():
    assert len(ingest.read_limited(io.BytesIO(b"0" * 1000), 1000)) == 1000


# ---- PDF -------------------------------------------------------------------

def test_wrong_magic_bytes_rejected_before_worker():
    worker = FakeWorker()
    assert code_of(ingest.ingest_pdf_bytes, b"PK\x03\x04 not a pdf", worker=worker) == "not_a_pdf"
    assert worker.calls == 0


def test_oversize_pdf_rejected():
    assert code_of(ingest.ingest_pdf_bytes, b"%PDF-" + b"0" * (10 * MB), worker=FakeWorker()) == "file_too_large"


def test_pdf_upload_disabled_when_worker_unsupported():
    worker = FakeWorker(supported=False)
    assert code_of(ingest.ingest_pdf_bytes, b"%PDF-1.7 x", worker=worker) == "pdf_upload_disabled"
    assert worker.calls == 0


def test_pdf_with_empty_text_layer_reports_no_text_layer():
    worker = FakeWorker(pages=[(1, ""), (2, "  \n ")])
    assert code_of(ingest.ingest_pdf_bytes, b"%PDF-1.7 x", worker=worker) == "no_text_layer"


def test_pdf_pages_become_chunks_with_page_numbers():
    worker = FakeWorker(pages=[(1, "first page text"), (2, ""), (3, "third " * 500)])
    chunks = ingest.ingest_pdf_bytes(b"%PDF-1.7 x", worker=worker)
    assert chunks[0].page == 1 and chunks[0].text == "first page text"
    assert {c.page for c in chunks} == {1, 3}
    assert all(len(c.text) <= 2000 for c in chunks)
    third = [c for c in chunks if c.page == 3]
    assert len(third) == 2 and third[1].char_start >= third[0].char_end


def test_ingest_never_writes_to_disk(monkeypatch):
    import builtins

    real_open = builtins.open
    writes = []

    def spy(file, mode="r", *a, **k):
        if any(m in mode for m in "wax+"):
            writes.append(file)
        return real_open(file, mode, *a, **k)

    monkeypatch.setattr(builtins, "open", spy)
    ingest.ingest_pdf_bytes(b"%PDF-1.7 x", worker=FakeWorker(pages=[(1, "some text " * 30)]))
    assert writes == []


def test_real_pdf_end_to_end_when_worker_available():
    from app.services.pdf_worker import PdfWorker, WorkerConfig, pdf_upload_supported

    cfg = WorkerConfig(timeout=20)
    if not pdf_upload_supported(cfg, refresh=True):
        pytest.skip("sandbox blocks child-process creation or memory limits here (capability probe failed)")
    data = build_pdf([["Gradient descent minimizes a loss function."]])
    chunks = ingest.ingest_pdf_bytes(data, worker=PdfWorker(cfg))
    assert chunks[0].page == 1 and "Gradient descent" in chunks[0].text
