"""Per-client-IP throttling for every API route.

Each service registers :class:`RateLimitMiddleware` in ``main.py``, so endpoints
added by a new router are rate limited without touching the router itself. The
limiter is layered on top of the stricter per-endpoint guards (login, register,
share unlock, export, contact) rather than replacing them.

Two fixed windows are enforced per address:

* a short window (``API_RATE_LIMIT`` per ``API_RATE_LIMIT_WINDOW``) that stops
  bursts, and
* a sustained window (``API_RATE_LIMIT_HOURLY`` per hour) that stops an address
  from hammering the API for a long stretch just under the burst limit.

The client address comes from :func:`shared.netutil.client_ip`, so a forged
``X-Forwarded-For`` header cannot move the caller into a fresh bucket.

Health probes, metrics scrapes, preflight requests and the OpenAPI docs are
exempt: they are infrastructure traffic, not API use.

Fail-open is deliberate: the counters live in MySQL, and a database outage
should not turn every route into a 429. Endpoints that enforce their own
security limits keep their fail-closed behaviour.
"""

from __future__ import annotations

import logging

from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from .config import settings
from .netutil import client_ip
from .ratelimit import hit_all

logger = logging.getLogger("docvault.ratelimit")

_EXEMPT_PATHS = frozenset(
    {"/health", "/healthz", "/metrics", "/api/documents/health/storage"}
)
_EXEMPT_PREFIXES = ("/docs", "/redoc", "/openapi.json")


def _exempt(path: str) -> bool:
    return path in _EXEMPT_PATHS or path.startswith(_EXEMPT_PREFIXES)


def _buckets(service: str, ip: str) -> list[tuple[str, int, int]]:
    return [
        (
            f"api:{service}:ip:{ip}",
            settings.api_rate_limit,
            settings.api_rate_limit_window_seconds,
        ),
        (
            f"api:{service}:ip:hour:{ip}",
            settings.api_rate_limit_hourly,
            3600,
        ),
    ]


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Count every request per client IP against a burst and an hourly bucket."""

    def __init__(self, app, *, service: str) -> None:
        super().__init__(app)
        self.service = service

    async def dispatch(self, request: Request, call_next):
        # APP_ENV=test runs the suite without a database; the limiter itself is
        # covered by unit tests, and production never gets this shortcut.
        if (
            not settings.api_rate_limit_enabled
            or settings.environment == "test"
            or request.method == "OPTIONS"
            or _exempt(request.url.path)
        ):
            return await call_next(request)

        ip = client_ip(request)
        try:
            allowed = await run_in_threadpool(hit_all, _buckets(self.service, ip))
        except Exception:  # pragma: no cover - surfaced through metrics/logs
            logger.exception("rate limiter unavailable; allowing the request")
            return await call_next(request)

        if not allowed:
            return JSONResponse(
                status_code=429,
                content={
                    "detail": "Too many requests. Please slow down and try again shortly.",
                    "code": "rate_limited",
                },
                headers={
                    "Retry-After": str(max(1, settings.api_rate_limit_retry_after)),
                    "Cache-Control": "no-store",
                },
            )
        return await call_next(request)
