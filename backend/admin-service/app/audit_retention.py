"""Background-only retention for audit events (never exposed through the UI)."""

from __future__ import annotations

import logging
import threading
import time

from sqlalchemy import delete, select

from shared.audit import retention_cutoff
from shared.database import SessionLocal
from shared.models import AuditEvent

logger = logging.getLogger("docvault.audit-retention")
_DAY_SECONDS = 86_400
_BATCH = 1000


def cleanup_once() -> int:
    removed = 0
    db = SessionLocal()
    try:
        cutoff = retention_cutoff()
        while True:
            ids = list(
                db.scalars(
                    select(AuditEvent.id)
                    .where(AuditEvent.occurred_at < cutoff)
                    .limit(_BATCH)
                )
            )
            if not ids:
                break
            db.execute(delete(AuditEvent).where(AuditEvent.id.in_(ids)))
            db.commit()
            removed += len(ids)
    except Exception:
        db.rollback()
        logger.exception("audit retention cleanup failed")
    finally:
        db.close()
    return removed


def start_retention_job() -> None:
    def loop() -> None:
        while True:
            cleanup_once()
            time.sleep(_DAY_SECONDS)

    threading.Thread(target=loop, name="audit-retention", daemon=True).start()
