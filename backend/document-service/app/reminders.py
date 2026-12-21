"""Expiry reminder emails: 14 days, 7 days and 1 day before expiry.

The scheduler in `main.py` calls `send_due_reminders` once an hour. Each
(document, kind) pair is recorded in `document_reminders`, so a restart or a
second replica cannot send the same reminder twice.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from shared.config import settings
from shared.mailer import expiry_reminder_email, send_email
from shared.models import Document, DocumentCategory, DocumentReminder, User
from shared.security import utcnow

logger = logging.getLogger("docvault.reminders")

REMINDER_DAYS = (14, 7, 1)


def _kind(days: int) -> str:
    return f"{days}_day"


def _already_sent(db: Session, document_id: int, kind: str) -> bool:
    return (
        db.scalar(
            select(DocumentReminder.id).where(
                DocumentReminder.document_id == document_id,
                DocumentReminder.kind == kind,
            )
        )
        is not None
    )


def send_due_reminders(db: Session, *, today=None) -> dict[str, int]:
    """Send every reminder that is due today. Returns counts for logging."""

    today = today or utcnow().date()
    stats = {"sent": 0, "skipped": 0, "failed": 0}

    for days in REMINDER_DAYS:
        target = today + timedelta(days=days)
        rows = db.execute(
            select(Document, User)
            .join(User, User.id == Document.owner_id)
            .where(
                Document.expiry_date == target,
                Document.is_deleted.is_(False),
                User.deleted_at.is_(None),
                User.status == "active",
            )
        ).all()

        for document, user in rows:
            kind = _kind(days)
            if _already_sent(db, int(document.id), kind):
                stats["skipped"] += 1
                continue

            category = None
            if document.category_id:
                category_row = db.get(DocumentCategory, int(document.category_id))
                category = category_row.name if category_row else None

            link = f"{settings.frontend_base_url.rstrip('/')}/app/documents/{document.public_id}"
            subject, text, html = expiry_reminder_email(
                user_name=user.display_name or user.name,
                document_name=document.name,
                category=category,
                expiry_date=document.expiry_date.strftime("%d %b %Y"),
                days_left=days,
                link=link,
            )
            result = send_email(to=user.email, subject=subject, text=text, html=html)

            if not result.sent and result.transport != "console":
                stats["failed"] += 1
                logger.warning(
                    "reminder not recorded for document %s (%s): transport=%s",
                    document.public_id,
                    kind,
                    result.transport,
                )
                continue

            db.add(
                DocumentReminder(
                    document_id=int(document.id),
                    user_id=int(user.id),
                    kind=kind,
                    email=user.email,
                    sent_at=utcnow(),
                )
            )
            db.commit()
            stats["sent"] += 1
            logger.info(
                "sent %s expiry reminder for %s to %s", kind, document.public_id, user.email
            )

    if any(stats.values()):
        logger.info("expiry reminder run finished: %s", stats)
    return stats


def run_once() -> dict[str, int]:
    """Open a short-lived session; used by the background scheduler."""

    from shared.database import SessionLocal

    with SessionLocal() as db:
        return send_due_reminders(db)
