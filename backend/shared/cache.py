"""Optional Redis cache shared by the DocVault services.

Redis is an accelerator, never a dependency. If the cache is slow, down or
misconfigured, every helper here fails open and the caller reads MySQL exactly
as it would without Redis.

A small circuit breaker makes that safe in practice: after one failed
connection attempt, Redis is skipped for ``_BREAKER_SECONDS`` instead of adding
a timeout to every request. It is retried automatically after the cooldown, so
the cache returns by itself once ElastiCache is healthy again.

Session and credential data deliberately stays in MySQL: a stale cache must
never keep a revoked session alive.
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any

from .config import settings

logger = logging.getLogger("docvault.cache")

_BREAKER_SECONDS = 30

_client: Any = None
_disabled = False  # Redis package missing or URL invalid: never try again
_down_until = 0.0
_last_error: str | None = None


def _trip(reason: str) -> None:
    """Skip Redis for a while and log each distinct failure once."""

    global _down_until, _last_error
    _down_until = time.monotonic() + _BREAKER_SECONDS
    if reason != _last_error:
        logger.warning("Redis unavailable, serving from MySQL only: %s", reason)
        _last_error = reason


def _heal() -> None:
    global _down_until, _last_error
    if _last_error is not None:
        logger.info("Redis cache is available again")
    _down_until = 0.0
    _last_error = None


def _connect() -> Any:
    """Return a live client, or None while the cache is off or tripped."""

    global _client, _disabled
    if _disabled or not settings.redis_url:
        return None
    if time.monotonic() < _down_until:
        return None
    if _client is not None:
        return _client
    try:
        import redis  # lazy: a missing package must not stop the services
    except ImportError as exc:  # pragma: no cover - dependency is installed in images
        logger.warning("Redis package is not installed; cache disabled: %s", exc)
        _disabled = True
        return None
    try:
        kwargs: dict[str, Any] = {
            "socket_connect_timeout": 0.5,
            "socket_timeout": 0.5,
            "decode_responses": True,
        }
        if settings.redis_url.startswith("rediss://"):
            # ElastiCache in-transit encryption. The image ships the Amazon
            # Trust Services roots, so normal certificate checks work.
            kwargs["ssl_cert_reqs"] = "required"
        _client = redis.Redis.from_url(settings.redis_url, **kwargs)
    except Exception as exc:  # pragma: no cover - environment dependent
        _trip(f"client setup failed: {exc}")
        return None
    return _client


def status() -> str:
    """Cache state for /health: ``ok``, ``down`` or ``off``.

    This does one cheap PING, never raises, and respects the circuit breaker so
    a dead Redis cannot slow down the health probe.
    """

    if not settings.redis_url or _disabled:
        return "off"
    client = _connect()
    if client is None:
        return "down"
    try:
        client.ping()
    except Exception as exc:  # pragma: no cover - environment dependent
        _trip(str(exc))
        return "down"
    _heal()
    return "ok"


def available() -> bool:
    return status() == "ok"


def get_json(key: str) -> Any | None:
    """Return a cached JSON value, or None on a miss or any Redis problem."""

    client = _connect()
    if client is None:
        return None
    try:
        raw = client.get(key)
    except Exception as exc:  # pragma: no cover - environment dependent
        _trip(str(exc))
        return None
    _heal()
    if not raw:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


def set_json(key: str, value: Any, *, ttl_seconds: int | None = None) -> None:
    """Store a JSON value with a short TTL. Errors never reach the caller."""

    client = _connect()
    if client is None:
        return
    ttl = settings.redis_cache_ttl_seconds if ttl_seconds is None else ttl_seconds
    try:
        client.set(key, json.dumps(value), ex=max(1, int(ttl)))
    except Exception as exc:  # pragma: no cover - environment dependent
        _trip(str(exc))
        return
    _heal()


def delete(*keys: str) -> None:
    """Drop cached keys (used when content is edited in the admin console)."""

    client = _connect()
    if client is None or not keys:
        return
    try:
        client.delete(*keys)
    except Exception as exc:  # pragma: no cover - environment dependent
        _trip(str(exc))
        return
    _heal()
