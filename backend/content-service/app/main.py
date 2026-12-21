"""Public content microservice entrypoint."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator
from sqlalchemy import text
from sqlalchemy.orm import Session

from shared.cache import status as cache_status
from shared.config import settings
from shared.database import get_db
from shared.schema import ensure_schema as ensure_database_schema
from shared.throttle import RateLimitMiddleware
from .routers.public import router

logger = logging.getLogger("docvault.content")


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Apply the shared schema so a first boot on Aurora needs no init script."""

    try:
        await asyncio.to_thread(ensure_database_schema)
    except Exception:  # pragma: no cover - surfaced through /health
        logger.exception("could not apply the database schema")
    yield


app = FastAPI(
    lifespan=lifespan,
    title="DocVault Content API",
    version="1.0.0",
    description="Read-only landing and page content backed by MySQL.",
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
    allow_credentials="*" not in settings.cors_origins,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["*"],
)
# Every content route, including routers added later, is throttled per IP.
app.add_middleware(RateLimitMiddleware, service="content-service")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Same hardening headers as the other APIs.

    The site is served over HTTPS on one origin, so HSTS sent from any response of
    this service covers the whole origin (and its subdomains) for the browser.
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
    if settings.hsts_enabled:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


app.include_router(router)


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
    # The cache is optional: report its state but never fail the probe for it.
    return {
        "status": "ok",
        "service": "content-api",
        "database": "connected",
        "cache": cache_status(),
    }
