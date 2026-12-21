"""Document microservice entrypoint.

Owns document metadata (`documents`) and the encrypted originals in S3. Uploads
are AES-256-GCM encrypted in-process; the browser never receives a storage key.
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator
from sqlalchemy import text
from sqlalchemy.orm import Session

from shared.cache import status as cache_status
from shared.config import settings
from shared.database import engine, get_db
from shared.schema import ensure_schema as ensure_database_schema
from shared.throttle import RateLimitMiddleware

from . import storage
from .migrations import ensure_schema
from .reminders import run_once as run_expiry_reminders
from .routers.account_deletion import router as account_deletion_router
from .routers.comments import router as comments_router
from .routers.documents import router as documents_router
from .routers.editing import public_router as public_editing_router
from .routers.search import router as search_router
from .routers.usage import router as usage_router
from .routers.editing import router as editing_router
from .routers.export import router as export_router
from .routers.health import router as health_router
from .routers.sharing import owner_router as shares_router
from .routers.sharing import public_router as public_shares_router
from .routers.teams import router as teams_router
from .routers.versions import router as versions_router

logger = logging.getLogger("docvault.documents")


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        await asyncio.to_thread(ensure_database_schema)
    except Exception:  # pragma: no cover - surfaced through /health
        logger.exception("could not apply the database schema")

    try:
        await asyncio.to_thread(ensure_schema, engine)
    except Exception:  # pragma: no cover - surfaced by /health
        logger.exception("could not ensure document-service tables")

    try:
        status = await asyncio.to_thread(storage.ensure_versioning)
        logger.info("object versioning: %s", status)
    except Exception:  # pragma: no cover - never block startup on S3
        logger.exception("could not verify object versioning")

    reminder_task = None
    if settings.expiry_reminders_enabled:
        reminder_task = asyncio.create_task(_reminder_loop())

    yield

    if reminder_task is not None:
        reminder_task.cancel()
        with suppress(asyncio.CancelledError):
            await reminder_task


async def _reminder_loop() -> None:
    """Check once an hour; the first pass runs shortly after boot."""

    await asyncio.sleep(10)
    while True:
        try:
            stats = await asyncio.to_thread(run_expiry_reminders)
            if stats.get("sent"):
                logger.info("expiry reminders: %s", stats)
        except Exception:  # pragma: no cover - a bad run must not kill the loop
            logger.exception("expiry reminder run failed")
        await asyncio.sleep(max(60, settings.reminder_check_seconds))


app = FastAPI(
    lifespan=lifespan,
    title="DocVault Document API",
    version="1.0.0",
    description="Owner-scoped upload, download and deletion of AES-256 encrypted documents.",
    docs_url="/docs" if settings.environment != "production" else None,
    redoc_url=None,
)
# should_instrument_requests_inprogress: the library leaves this off by
# default, and without it http_requests_inprogress is never registered, so
# the "In-flight requests" panel has no series at all to plot.
Instrumentator(should_instrument_requests_inprogress=True).instrument(app).expose(
    app, endpoint="/metrics", include_in_schema=False
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "X-Requested-With",
        "X-Share-Access",
        "X-Share-Identity",
    ],
    max_age=600,
)
# Every document-service route, including routers added later, is throttled per IP.
app.add_middleware(RateLimitMiddleware, service="document-service")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy", "geolocation=(), microphone=(), camera=()"
    )
    response.headers.setdefault(
        "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
    )
    if request.url.path.startswith(
        ("/api/documents", "/api/shares", "/api/public", "/api/teams")
    ):
        response.headers.setdefault("Cache-Control", "no-store")
    if request.url.path.startswith("/api/public"):
        response.headers.setdefault("X-Robots-Tag", "noindex, nofollow")
    if settings.hsts_enabled:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


app.include_router(account_deletion_router)
app.include_router(health_router)
app.include_router(versions_router)
app.include_router(shares_router)
app.include_router(public_shares_router)
app.include_router(editing_router)
app.include_router(public_editing_router)
app.include_router(teams_router)
app.include_router(comments_router)
# Registered before documents_router so /api/documents/search is not captured
# by the dynamic /api/documents/{public_id} route.
app.include_router(search_router)
app.include_router(usage_router)
app.include_router(documents_router)
app.include_router(export_router)


@app.get("/healthz", include_in_schema=False)
def healthz() -> dict[str, str]:
    """Shallow liveness probe for ECS and the ALB: no database, no cache.

    A database failover must not make the load balancer mark every task
    unhealthy and have ECS kill them. Use /health for dependency status.
    """

    return {"status": "ok"}


@app.get("/health", tags=["health"])
def health(db: Session = Depends(get_db)) -> dict[str, str]:
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:  # pragma: no cover - surfaced through the probe
        raise HTTPException(status_code=503, detail="Database is unavailable.") from exc
    return {
        "status": "ok",
        "service": "document-api",
        "database": "connected",
        "storage": storage.current_backend(),
        "versioning": storage.versioning_status(),
        "reminders": "enabled" if settings.expiry_reminders_enabled else "disabled",
        # Optional cache: never fails this probe.
        "cache": cache_status(),
    }
