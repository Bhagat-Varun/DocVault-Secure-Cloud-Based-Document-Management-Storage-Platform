"""Shared health-check thresholds and status helpers.

One place defines what "operational", "degraded" and "down" mean so the admin
console and any service probe agree on the same numbers.
"""

from __future__ import annotations

OPERATIONAL_MAX_MS = 500
DEGRADED_MAX_MS = 2000
WARN_PERCENT = 80
CRITICAL_PERCENT = 90
PROBE_TIMEOUT_SECONDS = 5

OPERATIONAL = "operational"
DEGRADED = "degraded"
DOWN = "down"

_RANK = {OPERATIONAL: 0, DEGRADED: 1, DOWN: 2, "maintenance": 1, "unknown": 2}


def status_from_latency(latency_ms: int | None, failed: bool = False) -> str:
    """Classify a probe using the shared response-time thresholds."""
    if failed or latency_ms is None or latency_ms > DEGRADED_MAX_MS:
        return DOWN
    if latency_ms >= OPERATIONAL_MAX_MS:
        return DEGRADED
    return OPERATIONAL


def status_from_usage(percent: float) -> str:
    """Classify CPU / memory / disk usage."""
    if percent >= CRITICAL_PERCENT:
        return DOWN
    if percent >= WARN_PERCENT:
        return DEGRADED
    return OPERATIONAL


def worst_status(statuses) -> str:
    """Return the most severe status in a collection."""
    return max(statuses, key=lambda value: _RANK.get(value, 2), default=OPERATIONAL)


THRESHOLDS = {
    "operational_max_ms": OPERATIONAL_MAX_MS,
    "degraded_max_ms": DEGRADED_MAX_MS,
    "warn_percent": WARN_PERCENT,
    "critical_percent": CRITICAL_PERCENT,
    "probe_timeout_seconds": PROBE_TIMEOUT_SECONDS,
}
