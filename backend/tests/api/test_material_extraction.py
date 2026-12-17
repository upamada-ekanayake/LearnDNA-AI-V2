import asyncio
import json
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.ai.fake import FakeProvider
from app.ai.provider import ModelUnavailable
from app.core.body_limit import MAX_MULTIPART_BYTES
from app.main import create_app
from app.repositories.jobs import JobRepository
from app.services.pdf_worker import PdfWorker, WorkerConfig, pdf_upload_supported
from tests.conftest import make_settings
from tests.services.pdf_factory import build_pdf

SENTENCES = [
    "A function maps inputs to outputs.",
    "A limit describes the value a function approaches.",
    "A derivative is the rate of change of a function.",
    "The gradient collects partial derivatives of a function.",
    "Gradient descent steps against the gradient to reduce a loss.",
]
TEXT = " ".join(SENTENCES) + " " + "Extra filler sentence for length. " * 8
NAMES = ["Function", "Limit", "Derivative", "Gradient", "Gradient Descent"]


def good_reply() -> str:
    concepts = []
    for i, (name, sentence) in enumerate(zip(NAMES, SENTENCES)):
        concepts.append({
            "name": name, "definition": f"{name} definition.",
            "prerequisites": [NAMES[i - 1]] if i else [],
            "source_refs": [{"page": 1, "quote": sentence}],
        })
    return json.dumps({"concepts": concepts})


def make(mode="model", provider=None, **settings):
    app = create_app(make_settings(**settings), session_limit=1000)
    runner = app.state.job_runner
    runner.provider_factory = lambda: provider
    client = TestClient(app, raise_server_exceptions=False)
    sid_body = client.post("/api/v1/sessions", json={"llm_mode": mode}).json()
    return app, client, sid_body["session_id"], {"X-Session-Token": sid_body["token"]}


def post_text(client, sid, h):
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"text": TEXT}, headers=h)
    assert r.status_code == 202
    return client.get(f"/api/v1/sessions/{sid}/jobs/{r.json()['job_id']}", headers=h).json()


def state(client, sid, h):
    return client.get(f"/api/v1/sessions/{sid}", headers=h).json()["state"]


def test_pasted_text_reaches_graph_ready_with_verified_concepts():
    app, client, sid, h = make(provider=FakeProvider({"extract_concepts": [good_reply()]}))
    job = post_text(client, sid, h)
    assert (job["status"], job["progress"], job["fallback_used"]) == ("done", 1.0, False)
    assert job["used_chars"] > 0 and job["truncated"] is False
    assert state(client, sid, h) == "GRAPH_READY"
    concepts = app.state.material.list_concepts(sid)
    assert len(concepts) == 5
    assert all(c["sourced"] and c["source_refs"] for c in concepts)


def test_provider_failure_fails_job_with_fallback_and_sample_still_loads():
    provider = FakeProvider({"extract_concepts": [ModelUnavailable("down")]})
    _, client, sid, h = make(provider=provider)
    job = post_text(client, sid, h)
    assert (job["status"], job["error_code"], job["fallback_used"]) == ("failed", "model_unavailable", True)
    assert state(client, sid, h) == "MATERIAL_READY"
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"sample": "gradient_descent"}, headers=h)
    assert r.status_code == 202
    assert state(client, sid, h) == "GRAPH_READY"


def test_cap_reached_falls_back_without_calling_provider():
    provider = FakeProvider({"extract_concepts": [good_reply()]})
    _, client, sid, h = make(provider=provider, max_model_calls_per_session=0)
    job = post_text(client, sid, h)
    assert (job["status"], job["error_code"], job["fallback_used"]) == ("failed", "model_unavailable", True)
    assert provider.calls == []


def test_too_few_concepts_reports_code():
    reply = json.dumps({"concepts": [{"name": "Only", "definition": "x"}]})
    _, client, sid, h = make(provider=FakeProvider({"extract_concepts": [reply]}))
    assert post_text(client, sid, h)["error_code"] == "extraction_too_few_concepts"


def test_job_progress_advances_through_stages(monkeypatch):
    history = []
    original = JobRepository.update

    def spy(self, job_id, **fields):
        history.append(dict(fields))
        return original(self, job_id, **fields)

    monkeypatch.setattr(JobRepository, "update", spy)
    _, client, sid, h = make(provider=FakeProvider({"extract_concepts": [good_reply()]}))
    post_text(client, sid, h)
    assert [x["stage"] for x in history if "stage" in x] == ["reading", "extracting", "building_graph"]
    progress = [x["progress"] for x in history if "progress" in x]
    assert progress == sorted(progress) and progress[-1] == 1.0
    assert history[-1]["status"] == "done"


def test_rules_only_never_calls_provider():
    provider = FakeProvider({"extract_concepts": [good_reply()]})
    _, client, sid, h = make(mode="rules_only", provider=provider)
    job = post_text(client, sid, h)
    assert (job["status"], job["error_code"], job["fallback_used"]) == ("failed", "extraction_unavailable", True)
    assert provider.calls == []


class StubPdfWorker:
    def is_supported(self):
        return True

    def extract(self, data):
        from app.services.pdf_worker import PdfExtraction
        return PdfExtraction(pages=[(1, TEXT)])


def upload(client, sid, h, data, ctype="application/pdf"):
    return client.post(f"/api/v1/sessions/{sid}/material", files={"file": ("a.pdf", data, ctype)}, headers=h)


def test_pdf_upload_disabled_returns_503():
    app, client, sid, h = make()
    app.state.pdf_upload_ok = False
    r = upload(client, sid, h, b"%PDF-1.7 hello")
    assert r.status_code == 503 and r.json()["error"]["code"] == "pdf_upload_disabled"


def test_pdf_wrong_magic_is_415():
    app, client, sid, h = make()
    app.state.pdf_upload_ok = True
    r = upload(client, sid, h, b"not a pdf at all")
    assert r.status_code == 415 and r.json()["error"]["code"] == "not_a_pdf"


def test_pdf_wrong_content_type_is_415():
    app, client, sid, h = make()
    app.state.pdf_upload_ok = True
    r = upload(client, sid, h, b"%PDF-1.7 hello", ctype="text/plain")
    assert r.status_code == 415 and r.json()["error"]["code"] == "unsupported_media"


def test_pdf_oversize_is_413():
    app, client, sid, h = make()
    app.state.pdf_upload_ok = True
    r = upload(client, sid, h, b"%PDF-" + b"0" * (10 * 1024 * 1024))
    assert r.status_code == 413 and r.json()["error"]["code"] == "payload_too_large"


def test_pdf_text_is_extracted_and_used():
    provider = FakeProvider({"extract_concepts": [good_reply()]})
    app, client, sid, h = make(provider=provider)
    app.state.pdf_upload_ok = True
    app.state.job_runner.pdf_worker = StubPdfWorker()
    r = upload(client, sid, h, b"%PDF-1.7 hello")
    assert r.status_code == 202
    job = client.get(f"/api/v1/sessions/{sid}/jobs/{r.json()['job_id']}", headers=h).json()
    assert job["status"] == "done" and state(client, sid, h) == "GRAPH_READY"
    assert "A function maps inputs" in provider.calls[0].messages[1].content


def test_pdf_ingest_error_maps_to_failed_job_with_code():
    class NoText(StubPdfWorker):
        def extract(self, data):
            from app.services.pdf_worker import PdfExtraction
            return PdfExtraction(pages=[(1, "   ")])

    app, client, sid, h = make(provider=FakeProvider({}))
    app.state.pdf_upload_ok = True
    app.state.job_runner.pdf_worker = NoText()
    r = upload(client, sid, h, b"%PDF-1.7 hello")
    job = client.get(f"/api/v1/sessions/{sid}/jobs/{r.json()['job_id']}", headers=h).json()
    assert (job["status"], job["error_code"], job["fallback_used"]) == ("failed", "no_text_layer", True)


@pytest.mark.parametrize("supported,expected", [(True, "enabled"), (False, "disabled")])
def test_health_pdf_upload_matches_capability(monkeypatch, supported, expected):
    import app.main as main
    monkeypatch.setattr(main, "pdf_upload_supported", lambda: supported)
    app = create_app(make_settings())
    with TestClient(app) as client:  # runs lifespan, which caches the probe
        assert client.get("/api/v1/health").json()["pdf_upload"] == expected


# --- D1: chunked multipart bodies are counted before parsing ---


def _multipart(size: int):
    boundary = "XBOUNDARYX"
    head = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.pdf\"\r\n"
            "Content-Type: application/pdf\r\n\r\n").encode()
    tail = f"\r\n--{boundary}--\r\n".encode()

    def gen():
        yield head
        remaining = size
        while remaining > 0:
            n = min(65536, remaining)
            yield b"%" * n
            remaining -= n
        yield tail

    return gen(), {"Content-Type": f"multipart/form-data; boundary={boundary}"}


def test_chunked_multipart_over_limit_is_413():
    app, client, sid, h = make()
    app.state.pdf_upload_ok = True  # the endpoint reads (and so spools) the body only when uploads are on
    body, ct = _multipart(MAX_MULTIPART_BYTES + 1024 * 1024)
    r = client.post(f"/api/v1/sessions/{sid}/material", content=body, headers={**h, **ct})
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "payload_too_large"


def test_chunked_multipart_under_limit_reaches_pdf_path():
    app, client, sid, h = make()
    app.state.pdf_upload_ok = False
    body, ct = _multipart(1024)
    r = client.post(f"/api/v1/sessions/{sid}/material", content=body, headers={**h, **ct})
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "pdf_upload_disabled"


def test_content_length_over_limit_still_413():
    app, client, sid, h = make()
    boundary = "XBOUNDARYX"
    data = b"x" * (MAX_MULTIPART_BYTES + 10)
    r = client.post(f"/api/v1/sessions/{sid}/material", content=data,
                    headers={**h, "Content-Type": f"multipart/form-data; boundary={boundary}"})
    assert r.status_code == 413


def test_other_routes_unaffected_by_body_limit():
    app, client, sid, h = make()
    r = client.post(f"/api/v1/sessions/{sid}/material", json={"text": TEXT}, headers=h)
    assert r.status_code == 202
    assert client.get("/api/v1/health").status_code == 200




# --- T7: middleware response and cleanup behaviour, and a real chunked PDF upload ---




def _asgi_scope(sid, token, ctype):
    return {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
        "scheme": "http", "path": f"/api/v1/sessions/{sid}/material", "raw_path": None,
        "query_string": b"", "root_path": "", "server": ("test", 80), "client": ("test", 1),
        "headers": [(b"content-type", ctype.encode()), (b"x-session-token", token.encode()),
                    (b"host", b"test")],
    }


def _run_asgi(app, scope, chunks):
    sent = []
    queue = list(chunks)

    async def receive():
        if queue:
            return {"type": "http.request", "body": queue.pop(0), "more_body": bool(queue)}
        await asyncio.sleep(0.01)
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    return sent


def _chunks(size):
    gen, headers = _multipart(size)
    return list(gen), headers["Content-Type"]


def _new_session(app):
    client = TestClient(app, raise_server_exceptions=False)
    body = client.post("/api/v1/sessions", json={"llm_mode": "model"}).json()
    return body["session_id"], body["token"]


def test_over_limit_chunked_upload_sends_exactly_one_response_start():
    app = create_app(make_settings(), session_limit=1000)
    app.state.pdf_upload_ok = True
    sid, token = _new_session(app)
    chunks, ctype = _chunks(MAX_MULTIPART_BYTES + 1024 * 1024)
    sent = _run_asgi(app, _asgi_scope(sid, token, ctype), chunks)
    starts = [m for m in sent if m["type"] == "http.response.start"]
    assert len(starts) == 1 and starts[0]["status"] == 413
    assert len([m for m in sent if m["type"] == "http.response.body" and not m.get("more_body")]) == 1


def test_over_limit_chunked_upload_leaves_no_spool_files():
    tmp = Path(tempfile.gettempdir())
    before = {p.name for p in tmp.iterdir()}
    app = create_app(make_settings(), session_limit=1000)
    app.state.pdf_upload_ok = True
    sid, token = _new_session(app)
    chunks, ctype = _chunks(MAX_MULTIPART_BYTES + 1024 * 1024)
    _run_asgi(app, _asgi_scope(sid, token, ctype), chunks)
    leftovers = {p.name for p in tmp.iterdir()} - before
    assert not [n for n in leftovers if n.startswith("tmp")]


def test_under_limit_upload_leaves_no_spool_files():
    tmp = Path(tempfile.gettempdir())
    app, client, sid, h = make()
    app.state.pdf_upload_ok = True
    app.state.job_runner.pdf_worker = StubPdfWorker()
    before = {p.name for p in tmp.iterdir()}
    boundary = "XBOUNDARYX"
    payload = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.pdf\"\r\n"
               "Content-Type: application/pdf\r\n\r\n").encode() + b"%PDF-" + b"0" * (3 * 1024 * 1024) + f"\r\n--{boundary}--\r\n".encode()
    # 3 MB is larger than Starlette's 1 MB in-memory spool, so it rolls to a temp file
    r = client.post(f"/api/v1/sessions/{sid}/material", content=payload, headers={
        **h, "Content-Type": f"multipart/form-data; boundary={boundary}"})
    assert r.status_code == 202
    assert not [n for n in {p.name for p in tmp.iterdir()} - before if n.startswith("tmp")]


class RecordingWorker:
    def __init__(self, inner):
        self.inner, self.calls = inner, 0

    def is_supported(self):
        return True

    def extract(self, data):
        self.calls += 1
        return self.inner.extract(data)


def _small_real_pdf() -> bytes:
    return build_pdf([SENTENCES + ["Extra filler sentence for length."] * 10], font_size=10)


def test_under_limit_chunked_real_pdf_reaches_worker_and_job_completes():
    if not pdf_upload_supported(WorkerConfig(timeout=20), refresh=True):
        pytest.skip("PDF child process or memory limit unavailable here")
    provider = FakeProvider({"extract_concepts": [good_reply()]})
    app, client, sid, h = make(provider=provider)
    app.state.pdf_upload_ok = True
    worker = RecordingWorker(PdfWorker(WorkerConfig(timeout=30)))
    app.state.job_runner.pdf_worker = worker
    pdf = _small_real_pdf()
    boundary = "XBOUNDARYX"
    head = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.pdf\"\r\n"
            "Content-Type: application/pdf\r\n\r\n").encode()
    tail = f"\r\n--{boundary}--\r\n".encode()

    def gen():  # generator body => chunked transfer, no Content-Length
        yield head
        for i in range(0, len(pdf), 1024):
            yield pdf[i:i + 1024]
        yield tail

    r = client.post(f"/api/v1/sessions/{sid}/material", content=gen(), headers={
        **h, "Content-Type": f"multipart/form-data; boundary={boundary}"})
    assert r.status_code == 202
    job = client.get(f"/api/v1/sessions/{sid}/jobs/{r.json()['job_id']}", headers=h).json()
    assert worker.calls == 1
    assert (job["status"], job["error_code"]) == ("done", None)
    assert state(client, sid, h) == "GRAPH_READY"
    assert provider.calls and "Gradient descent steps" in provider.calls[0].messages[1].content


def test_too_few_concepts_has_friendly_actionable_message_and_keeps_fallback():
    reply = json.dumps({"concepts": [{"name": "Only", "definition": "x"}]})
    _, client, sid, h = make(provider=FakeProvider({"extract_concepts": [reply]}))
    job = post_text(client, sid, h)
    assert job["fallback_used"] is True
    message = job["message"].lower()
    assert "longer" in message and "pdf" in message and "sample" in message
    assert "extraction_too_few_concepts" not in message


def test_job_without_error_has_no_message():
    _, client, sid, h = make(provider=FakeProvider({"extract_concepts": [good_reply()]}))
    assert post_text(client, sid, h)["message"] is None
