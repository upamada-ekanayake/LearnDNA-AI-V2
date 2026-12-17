"""Material upload and job polling."""
from __future__ import annotations

import json
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, ValidationError, model_validator

from app.api.deps import get_path_session
from app.api.errors import error_response
from app.domain.flow import State
from app.domain.job_messages import message_for
from app.repositories.sessions import SessionRecord
from app.services.errors import IngestError
from app.services.ingest import MAX_PASTE_CHARS, MAX_PDF_BYTES, PDF_MAGIC, ingest_text, read_limited

router = APIRouter(prefix="/sessions", tags=["material"])

MAX_JSON_BODY_BYTES = 4 * MAX_PASTE_CHARS + 4096
MAX_UPLOAD_BYTES = 10 * 1024 * 1024 + 64 * 1024


class MaterialRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    sample: Optional[Literal["gradient_descent", "probability"]] = None
    text: Optional[str] = None

    @model_validator(mode="after")
    def _exactly_one(self):
        if (self.sample is None) == (self.text is None):
            raise ValueError("send exactly one of sample or text")
        return self


class JobStatus(BaseModel):
    job_id: str
    status: str
    stage: Optional[str]
    progress: float
    error_code: Optional[str]
    fallback_used: bool
    truncated: bool = False
    used_chars: int = 0
    message: Optional[str] = None


def _accepted(job_id: str) -> JSONResponse:
    return JSONResponse({"job_id": job_id}, status_code=202)


async def _post_pdf(request: Request, background: BackgroundTasks, record: SessionRecord):
    if not request.app.state.pdf_upload_ok:
        return error_response(503, "pdf_upload_disabled", "PDF upload is unavailable. Paste text or use the sample.")
    try:
        form = await request.form(max_files=1, max_fields=2)
    except Exception:
        return error_response(422, "validation_error", "Invalid multipart request.")
    upload = form.get("file")
    if upload is None or not hasattr(upload, "file"):
        return error_response(422, "validation_error", "Send the PDF in the multipart field 'file'.")
    try:
        if (upload.content_type or "").lower() != "application/pdf":
            return error_response(415, "unsupported_media", "Only PDF files are accepted.")
        try:
            data = await run_in_threadpool(read_limited, upload.file, MAX_PDF_BYTES)
        except IngestError:
            return error_response(413, "payload_too_large", "The PDF is larger than 10 MB.")
        if not data.startswith(PDF_MAGIC):
            return error_response(415, "not_a_pdf", "The file is not a PDF.")
    finally:
        await form.close()
    runner = request.app.state.job_runner
    job_id = runner.create_job(record.id)
    background.add_task(runner.run_extraction, record.id, job_id, [], data)
    return _accepted(job_id)

@router.post("/{session_id}/material", status_code=202)
async def post_material(request: Request, background: BackgroundTasks, record: SessionRecord = Depends(get_path_session)):
    if record.state not in (State.CREATED.value, State.MATERIAL_READY.value):
        return error_response(409, "invalid_state", f"Material cannot be added in state {record.state}.")
    ctype = request.headers.get("content-type", "").split(";")[0].strip().lower()
    declared = request.headers.get("content-length")
    limit = MAX_UPLOAD_BYTES if ctype == "multipart/form-data" else MAX_JSON_BODY_BYTES
    if declared and declared.isdigit() and int(declared) > limit:
        return error_response(413, "payload_too_large", "The request body is too large.")
    if ctype == "multipart/form-data":
        return await _post_pdf(request, background, record)
    if ctype != "application/json":
        return error_response(415, "unsupported_media", "Send JSON or a multipart PDF upload.")
    raw = b""
    async for part in request.stream():
        raw += part
        if len(raw) > limit:
            return error_response(413, "payload_too_large", "The request body is too large.")
    try:
        body = MaterialRequest.model_validate(json.loads(raw))
    except (ValueError, ValidationError):
        return error_response(422, "validation_error", "Invalid request: send exactly one of sample or text.")
    if body.sample:
        if not request.app.state.job_runner.has_sample(body.sample):
            return error_response(422, "validation_error", f"The {body.sample} sample is not available yet.")
        job_id = await run_in_threadpool(request.app.state.job_runner.run_sample, record.id, None, body.sample)
        return _accepted(job_id)
    try:
        chunks = ingest_text(body.text or "")
    except IngestError as exc:
        return error_response(422, exc.code, exc.message)
    runner = request.app.state.job_runner
    job_id = runner.create_job(record.id)
    background.add_task(runner.run_extraction, record.id, job_id, chunks)
    return _accepted(job_id)


@router.get("/{session_id}/jobs/{job_id}", response_model=JobStatus)
def get_job(job_id: str, request: Request, record: SessionRecord = Depends(get_path_session)):
    job = request.app.state.jobs.get(job_id, session_id=record.id)
    if job is None:
        return error_response(404, "not_found", "Resource not found")
    return JobStatus(
        job_id=job["id"], status=job["status"], stage=job["stage"], progress=job["progress"],
        error_code=job["error_code"], fallback_used=job["fallback_used"],
        truncated=job["truncated"], used_chars=job["used_chars"], message=message_for(job["error_code"]),
    )
