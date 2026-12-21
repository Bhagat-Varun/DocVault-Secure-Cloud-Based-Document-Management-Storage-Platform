"""Database-backed rate limiting shared by every service instance.

A fixed-window counter in MySQL replaces the old per-process dictionaries, so
limits still hold when a service runs several Uvicorn workers or replicas.
Keys are hashed before storage; no email address or IP is written in clear.
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from .database import SessionLocal
from .metrics import record_rejection


def _bucket_start(window_seconds: int) -> datetime:
    epoch = int(datetime.utcnow().timestamp())
    return datetime.utcfromtimestamp(epoch - (epoch % window_seconds))


def _subject(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def hit(key: str, *, limit: int, window_seconds: int) -> bool:
    """Record one attempt. Returns False when the caller is over the limit."""

    window_seconds = max(1, int(window_seconds))
    limit = max(1, int(limit))
    start = _bucket_start(window_seconds)
    subject = _subject(key)
    with SessionLocal() as db:
        try:
            db.execute(
                text(
                    "INSERT INTO rate_limits (scope, subject_hash, window_start, hits) "
                    "VALUES ('api', :subject, :start, 1) "
                    "ON DUPLICATE KEY UPDATE hits = hits + 1"
                ),
                {"subject": subject, "start": start},
            )
            hits = db.execute(
                text(
                    "SELECT hits FROM rate_limits "
                    "WHERE scope = 'api' AND subject_hash = :subject "
                    "AND window_start = :start"
                ),
                {"subject": subject, "start": start},
            ).scalar_one()
            if hits == 1:
                db.execute(
                    text("DELETE FROM rate_limits WHERE window_start < :cutoff"),
                    {"cutoff": start - timedelta(days=1)},
                )
            db.commit()
        except SQLAlchemyError:
            db.rollback()
            raise
    allowed = int(hits) <= limit
    if not allowed:
        record_rejection(key)
    return allowed


def hit_all(buckets: list[tuple[str, int, int]]) -> bool:
    """Record one attempt in several (key, limit, window) buckets at once.

    Returns False when the caller is over the limit in any bucket. Used by the
    per-IP middleware so a request costs one connection and one transaction
    instead of one per window, and so a burst breach still counts towards the
    sustained (hourly) window.
    """

    if not buckets:
        return True
    windows = [max(1, int(window)) for _, _, window in buckets]
    starts = [_bucket_start(window) for window in windows]
    subjects = [_subject(key) for key, _, _ in buckets]
    allowed = True
    with SessionLocal() as db:
        try:
            hits: list[int] = []
            for subject, start in zip(subjects, starts, strict=True):
                db.execute(
                    text(
                        "INSERT INTO rate_limits (scope, subject_hash, window_start, hits) "
                        "VALUES ('api', :subject, :start, 1) "
                        "ON DUPLICATE KEY UPDATE hits = hits + 1"
                    ),
                    {"subject": subject, "start": start},
                )
                hits.append(
                    int(
                        db.execute(
                            text(
                                "SELECT hits FROM rate_limits "
                                "WHERE scope = 'api' AND subject_hash = :subject "
                                "AND window_start = :start"
                            ),
                            {"subject": subject, "start": start},
                        ).scalar_one()
                    )
                )
            if any(hit_count == 1 for hit_count in hits):
                db.execute(
                    text("DELETE FROM rate_limits WHERE window_start < :cutoff"),
                    {"cutoff": min(starts) - timedelta(days=1)},
                )
            db.commit()
        except SQLAlchemyError:
            db.rollback()
            raise
    for (key, limit, _), hit_count in zip(buckets, hits, strict=True):
        if hit_count > max(1, int(limit)):
            record_rejection(key)
            allowed = False
    return allowed


def clear(key: str) -> None:
    """Drop every window for a key, used after a successful login."""

    subject = _subject(key)
    with SessionLocal() as db:
        db.execute(
            text("DELETE FROM rate_limits WHERE scope = 'api' AND subject_hash = :subject"),
            {"subject": subject},
        )
        db.commit()


def count(key: str, *, window_seconds: int) -> int:
    """Read the current window's hits without incrementing it.

    Used by the share unlock throttle to report how many guesses have already
    been spent, so the response delay can grow with each attempt.
    """

    window_seconds = max(1, int(window_seconds))
    start = _bucket_start(window_seconds)
    subject = _subject(key)
    with SessionLocal() as db:
        try:
            hits = db.execute(
                text(
                    "SELECT hits FROM rate_limits "
                    "WHERE scope = 'api' AND subject_hash = :subject "
                    "AND window_start = :start"
                ),
                {"subject": subject, "start": start},
            ).scalar()
        except SQLAlchemyError:
            db.rollback()
            return 0
    return int(hits or 0)
