"""User microservice entrypoint: auth, accounts, vault configuration.

Runs as its own container next to the content and admin services, sharing only
the `shared` package. It is the only service that writes `users`, `sessions`,
`auth_otps`, `password_reset_tokens` and `user_vaults`.
"""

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
from shared.database import engine, get_db
from shared.schema import ensure_schema as ensure_database_schema
from shared.throttle import RateLimitMiddleware
from shared.models import (
    AuthCaptcha,
    AuthOtp,
    Base,
    ContactMessage,
    LoginAttempt,
    Notification,
    NotificationPreference,
    PasswordResetToken,
    PendingRegistration,
    RateLimit,
    Session as UserSession,
    UserOnboarding,
    UserSecuritySettings,
    UserVault,
)
from .routers.account import router as account_router
from .routers.auth import router as auth_router
from .routers.contact import router as contact_router
from .routers.dashboard import router as dashboard_router
from .routers.notifications import router as notifications_router
from .routers.onboarding import router as onboarding_router
from .routers.security import router as security_router
from .routers.vault import router as vault_router

logger = logging.getLogger("docvault.user")


def _ensure_user_email_verified_column() -> None:
    """Add `users.email_verified` on older databases and backfill it once."""

    if settings.environment.strip().lower() == "test":
        return
    with engine.begin() as connection:
        has_column = connection.execute(
            text(
                "SELECT COUNT(*) FROM information_schema.columns "
                "WHERE table_schema = DATABASE() AND table_name = 'users' "
                "AND column_name = 'email_verified'"
            )
        ).scalar()
        if not has_column:
            connection.execute(
                text(
                    "ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL "
                    "DEFAULT FALSE AFTER email_verified_at"
                )
            )
        connection.execute(
            text(
                "UPDATE users SET email_verified = TRUE "
                "WHERE email_verified_at IS NOT NULL AND email_verified = FALSE"
            )
        )


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Create user-service tables on existing volumes without a migration step.

    `create_all` is a no-op for tables that already exist, so it is safe to run
    on every boot and lets an older database pick up the auth tables.
    """

    tables = [
        UserSession.__table__,
        PasswordResetToken.__table__,
        UserOnboarding.__table__,
        AuthOtp.__table__,
        PendingRegistration.__table__,
        AuthCaptcha.__table__,
        LoginAttempt.__table__,
        UserSecuritySettings.__table__,
        UserVault.__table__,
        ContactMessage.__table__,
        Notification.__table__,
        NotificationPreference.__table__,
        RateLimit.__table__,
    ]
    try:
        await asyncio.to_thread(ensure_database_schema)
    except Exception:  # pragma: no cover - surfaced through /health
        logger.exception("could not apply the database schema")

    try:
        Base.metadata.create_all(bind=engine, tables=tables)
    except Exception:  # pragma: no cover - surfaced by /health
        logger.exception("could not ensure user-service tables")
    try:
        await asyncio.to_thread(_ensure_user_email_verified_column)
    except Exception:  # pragma: no cover - surfaced by /health
        logger.exception("could not ensure the users.email_verified column")
    yield


app = FastAPI(
    lifespan=lifespan,
    title="DocVault User API",
    version="1.0.0",
    description="Registration, login, OTP verification, password recovery and vault configuration.",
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
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
    max_age=600,
)
# Every user-service route, including routers added later, is throttled per IP.
app.add_middleware(RateLimitMiddleware, service="user-service")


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
    if request.url.path.startswith(("/api/auth", "/api/security", "/api/vaults")):
        response.headers.setdefault("Cache-Control", "no-store")
    if settings.hsts_enabled:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


app.include_router(auth_router)
app.include_router(account_router)
app.include_router(contact_router)
app.include_router(onboarding_router)
app.include_router(dashboard_router)
app.include_router(security_router)
app.include_router(vault_router)
app.include_router(notifications_router)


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
    # Cache problems never fail this probe; MySQL remains the source of truth.
    return {
        "status": "ok",
        "service": "user-api",
        "database": "connected",
        "cache": cache_status(),
    }
