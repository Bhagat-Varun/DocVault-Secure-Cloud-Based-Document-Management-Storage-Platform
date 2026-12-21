"""Prometheus counters shared by every service.

The FastAPI instrumentator already exposes request count, latency and in-flight
gauges. This module adds the counters that are specific to DocVault's own
security controls, so the dashboards can show when limits start rejecting
traffic.

Labels are deliberately low-cardinality: a rejection is labelled by the limit
family (``login``, ``upload``, ``download``, ``api``, ...) and never by the IP,
email or token that triggered it. The identity part of the bucket key is
hashed before storage anyway, but it must not become a metric label either.
"""

from __future__ import annotations

from prometheus_client import Counter

RATE_LIMIT_REJECTIONS = Counter(
    "docvault_rate_limit_rejections",
    "Requests rejected because a rate-limit bucket was exceeded.",
    ("policy",),
)

# A Counter series only exists once `.labels()` has been called, so a dashboard
# panel is blank until the first rejection of that family ever happens. That is
# exactly the wrong way round for an on-call graph: "no rejections" and "no
# data" must look different. Prime every policy family the code base uses at
# import time, so each service exports the whole set from its first scrape and
# an idle family reads as 0 instead of "No data".
_KNOWN_POLICIES = (
    "account-delete",
    "admin-login",
    "api",
    "contact",
    "download",
    "export",
    "login",
    "otp",
    "preview",
    "register",
    "reset",
    "search",
    "share",
    "share-access",
    "share-print",
    "share-unlock",
    "team",
    "upload",
)

for _policy in _KNOWN_POLICIES:
    RATE_LIMIT_REJECTIONS.labels(policy=_policy).inc(0)


def record_rejection(key: str) -> None:
    """Count one rejection for the limit family encoded in a bucket key."""

    policy = key.split(":", 1)[0].strip()[:40] or "unknown"
    RATE_LIMIT_REJECTIONS.labels(policy=policy).inc()


__all__ = ["RATE_LIMIT_REJECTIONS", "record_rejection"]
