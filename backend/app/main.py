import asyncio
import contextlib
import logging
from pathlib import Path

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.ai.factory import build_provider
from app.api import demo, diagnosis, flow, graph, mapping, material, profile, provider_status, remediation, responses, sessions, teachback
from app.api.errors import register_error_handlers
from app.core.body_limit import MultipartBodyLimitMiddleware
from app.core.limiter import RateLimitMiddleware, SlidingWindowLimiter
from app.core.logging import configure_logging
from app.core.security_headers import SecurityHeadersMiddleware
from app.core.settings import Settings
from app.repositories.catalog import load_catalogs
from app.repositories.concept_mappings import ConceptMappingRepository
from app.repositories.db import migrate
from app.repositories.diagnoses import DiagnosisRepository
from app.repositories.instruction_events import InstructionEventRepository
from app.repositories.items import ItemRepository
from app.repositories.jobs import JobRepository
from app.repositories.learner_state import LearnerStateRepository
from app.repositories.material import MaterialRepository
from app.repositories.remediations import RemediationRepository
from app.repositories.responses import ResponseRepository
from app.repositories.sessions import SessionRepository
from app.repositories.snapshots import SnapshotRepository
from app.repositories.teachbacks import TeachbackRepository
from app.repositories.usage import SqliteUsageReserver
from app.services.demo import DemoService
from app.services.diagnosis import DiagnosisService
from app.services.flow import FlowService
from app.services.jobs import JobRunner
from app.services.mapping import MappingService
from app.services.pdf_worker import configure_default_worker, pdf_upload_supported, worker_config_from_settings
from app.services.mastery import MasteryService
from app.services.remediation import RemediationService
from app.services.responses import ResponseService
from app.services.teachback import TeachbackService
from app.services.transfer import LoopHook, TransferService

VERSION = "0.1.0"
CATALOG_DIR = Path(__file__).parent / "domain" / "catalog"
PURGE_INTERVAL_SECONDS = 15 * 60
log = logging.getLogger("learndna.main")


def create_app(
    settings: Settings | None = None,
    overall_limit: int = 120,
    session_limit: int = 10,
    catalog_dir: Path | None = None,
    purge_interval_seconds: float = PURGE_INTERVAL_SECONDS,
) -> FastAPI:
    settings = settings or Settings()
    configure_logging(settings)
    configure_default_worker(worker_config_from_settings(settings))

    # Fail at startup: an invalid required catalog or an unusable database stops the app.
    catalogs = load_catalogs(catalog_dir or CATALOG_DIR)
    db_path = settings.database_path
    migrate(db_path)
    sessions_repo = SessionRepository(db_path, ttl_hours=settings.session_ttl_hours)
    jobs_repo = JobRepository(db_path)

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        # Real server startup only: building the app (for example by a second process importing this module)
        # must not fail jobs another process is still running.
        try:
            stale = await asyncio.to_thread(jobs_repo.mark_stale_running_failed)
            if stale:
                log.warning("marked %d stale running job(s) as failed", stale)
        except Exception as exc:
            log.error("stale job sweep failed type=%s", type(exc).__name__)
        async def purge_loop() -> None:
            while True:
                await asyncio.sleep(purge_interval_seconds)
                try:
                    await asyncio.to_thread(sessions_repo.purge_expired)
                except Exception as exc:  # keep the loop alive
                    log.error("purge failed type=%s", type(exc).__name__)

        try:  # cache the capability probe once; a failed probe means uploads stay disabled
            app.state.pdf_upload_ok = bool(await asyncio.to_thread(pdf_upload_supported))
        except Exception:
            app.state.pdf_upload_ok = False
        task = asyncio.create_task(purge_loop())
        try:
            yield
        finally:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    app = FastAPI(title="LearnDNA AI", version=VERSION, docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.catalogs = catalogs
    app.state.pdf_upload_ok = False  # set by the startup probe in lifespan
    app.state.sessions = sessions_repo
    app.state.jobs = jobs_repo
    app.state.material = MaterialRepository(db_path)
    app.state.instruction_events = InstructionEventRepository(db_path)
    app.state.learner_state = LearnerStateRepository(db_path)
    app.state.items = ItemRepository(db_path)
    responses_repo = ResponseRepository(db_path)
    app.state.diagnoses = DiagnosisRepository(db_path)
    app.state.diagnosis = DiagnosisService(
        sessions_repo, app.state.items, responses_repo, app.state.diagnoses, catalogs)
    app.state.mappings = ConceptMappingRepository(db_path)
    app.state.mapper = MappingService(app.state.mappings, app.state.material, sessions_repo, catalogs)
    app.state.usage_reserver = SqliteUsageReserver(
        db_path, settings.max_model_calls_per_session, settings.max_model_calls_per_day
    )
    provider = build_provider(settings)
    app.state.job_runner = JobRunner(
        jobs_repo, app.state.material, sessions_repo, catalogs.sample,
        provider_factory=lambda: provider, reserver=app.state.usage_reserver,
        mapper=app.state.mapper, samples=catalogs.samples)
    snapshots_repo = SnapshotRepository(db_path)
    remediations_repo = RemediationRepository(db_path)
    app.state.mastery = MasteryService(
        sessions_repo, app.state.material, app.state.learner_state, snapshots_repo, app.state.items,
        responses_repo, app.state.diagnoses)
    app.state.transfer = TransferService(sessions_repo, app.state.items, responses_repo, app.state.instruction_events)
    app.state.remediation = RemediationService(
        sessions_repo, app.state.items, app.state.diagnoses, catalogs, remediations_repo,
        app.state.instruction_events, provider, app.state.usage_reserver)
    app.state.teachback = TeachbackService(
        sessions_repo, app.state.diagnoses, catalogs, remediations_repo, TeachbackRepository(db_path),
        provider=provider, usage_reserver=app.state.usage_reserver)
    app.state.diagnosis_hook = LoopHook(app.state.diagnosis, sessions_repo, app.state.items)
    app.state.flow = FlowService(
        sessions_repo, app.state.material, app.state.learner_state, app.state.instruction_events,
        app.state.items, catalogs, app.state.diagnosis, mastery=app.state.mastery,
        remediation=app.state.remediation, transfer=app.state.transfer, mapper=app.state.mapper,
    )
    app.state.responses = ResponseService(
        sessions_repo, app.state.items, responses_repo, app.state.diagnosis_hook, app.state.mastery,
        provider=provider, usage_reserver=app.state.usage_reserver,
    )
    app.state.demo = DemoService(
        sessions_repo, app.state.job_runner, app.state.flow, app.state.items, responses_repo, app.state.responses,
        app.state.remediation, remediations_repo, app.state.diagnosis, app.state.mastery,
        app.state.instruction_events, catalogs, mapper=app.state.mapper)
    app.state.settings = settings
    app.state.trusted_proxy_hops = settings.trusted_proxy_hops
    app.state.session_limiter = SlidingWindowLimiter(session_limit)

    # Added first = inner. CORS is added last so it wraps 429 responses too.
    app.add_middleware(MultipartBodyLimitMiddleware)
    app.add_middleware(
        RateLimitMiddleware,
        limiter=SlidingWindowLimiter(overall_limit),
        trusted_proxy_hops=settings.trusted_proxy_hops,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["X-Session-Token", "X-Session-Token-A", "X-Session-Token-B", "Content-Type"],
    )
    app.add_middleware(SecurityHeadersMiddleware)  # outermost: also covers CORS and 429 responses
    register_error_handlers(app)

    router = APIRouter(prefix="/api/v1")

    @router.get("/health")
    def health() -> dict:
        return {"status": "ok", "version": VERSION, "pdf_upload": "enabled" if app.state.pdf_upload_ok else "disabled", "catalogs": dict(catalogs.status)}

    router.include_router(sessions.router)
    router.include_router(material.router)
    router.include_router(graph.router)
    router.include_router(flow.router)
    router.include_router(mapping.router)
    router.include_router(responses.router)
    router.include_router(diagnosis.router)
    router.include_router(remediation.router)
    router.include_router(profile.router)
    router.include_router(teachback.router)
    router.include_router(provider_status.router)
    router.include_router(demo.router)
    app.include_router(router)
    return app


_default_app: FastAPI | None = None


def __getattr__(name: str):
    """Build the default app on first access, so `uvicorn app.main:app` works but importing has no side effects."""
    global _default_app
    if name == "app":
        if _default_app is None:
            _default_app = create_app()
        return _default_app
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")