"""Admin content microservice entrypoint."""

from __future__ import annotations

import logging
import threading
import time

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator
from sqlalchemy import text
from sqlalchemy.orm import Session

from shared.config import settings
from shared.database import get_db
from shared.schema import ensure_schema as ensure_database_schema
from shared.throttle import RateLimitMiddleware
from .audit_retention import start_retention_job
from .auth import router as auth_router
from .bootstrap import bootstrap_admin
from .routers.admin import overview_router, router
from .routers.admin_access import router as access_router
from .routers.admin_contact import router as contact_router
from .routers.admin_ops import (
    audit_router,
    billing_router,
    health_router,
    settings_router,
    storage_router,
    system_router,
)
from .routers.admin_users import router as users_router

logger = logging.getLogger("docvault.admin")
_BOOTSTRAP_ATTEMPTS = 30
_BOOTSTRAP_RETRY_SECONDS = 10

app = FastAPI(
    title="DocVault Admin Content API",
    version="1.0.0",
    description="Admin CRUD API for landing pages, features, FAQs, plans and navigation.",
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
    allow_credentials="*" not in settings.cors_origins,      allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)
# Every admin route, including routers added later, is throttled per IP.
app.add_middleware(RateLimitMiddleware, service="admin-service")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Hardening headers for the admin API.

    This service is reached through admin-web's nginx (tunnel) or through the
    public admin load balancer, which terminates HTTPS; both paths are covered by
    the headers below. Credential responses are never cached.
    """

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
    if request.url.path.startswith("/api/admin/auth"):
        response.headers.setdefault("Cache-Control", "no-store")
    if settings.hsts_enabled:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response

app.include_router(auth_router)
app.include_router(overview_router)
app.include_router(router)
app.include_router(users_router)
app.include_router(contact_router)
app.include_router(access_router)
app.include_router(audit_router)
app.include_router(billing_router)
app.include_router(storage_router)
app.include_router(system_router)
app.include_router(health_router)
app.include_router(settings_router)


def _bootstrap_with_retries() -> None:
    """Create the schema and the first administrator, retrying a slow database."""

    for attempt in range(1, _BOOTSTRAP_ATTEMPTS + 1):
        try:
            ensure_database_schema()
            bootstrap_admin()
        except Exception:
            logger.exception(
                "admin bootstrap failed (attempt %s/%s)", attempt, _BOOTSTRAP_ATTEMPTS
            )
            time.sleep(_BOOTSTRAP_RETRY_SECONDS)
            continue
        logger.info("admin bootstrap complete")
        return
    logger.error(
        "admin bootstrap did not complete after %s attempts: check the database "
        "connection (DATABASE_HOST, DATABASE_USER, DATABASE_PASSWORD, DATABASE_SSL_CA)",
        _BOOTSTRAP_ATTEMPTS,
    )


@app.on_event("startup")
def _bootstrap_admin() -> None:
    # CI's container smoke check runs with APP_ENV=test and no database. Keep
    # the API inspectable there; production/local startup still bootstraps the
    # schema, admin roles, settings, and first administrator against MySQL.
    if settings.environment == "test":
        return
    start_retention_job()
    # A background thread keeps /healthz answering while a slow or briefly
    # unavailable database is retried, so the task never sits in a restart loop.
    threading.Thread(
        target=_bootstrap_with_retries, name="admin-bootstrap", daemon=True
    ).start()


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
    return {"status": "ok", "service": "admin-api", "database": "connected"}
