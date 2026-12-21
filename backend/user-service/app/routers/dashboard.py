"""Dashboard summary computed from this user's own rows.

The four headline metrics (documents, expiring soon, active share links and
storage) come straight from the database instead of the demo numbers the page
used to render. Every aggregate is filtered by owner_id = current user.
"""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..auth_schemas import ActivityFeedOut, ActivityItemOut, DashboardSummaryOut
from shared.database import get_db
from shared.models import (
    AuditEvent,
    Document,
    DocumentCategory,
    DocumentReminder,
    DocumentVersion,
    Plan,
    SharedLink,
    Subscription,
    TeamMember,
    User,
    UserStorage,
    UserVault,
)
from shared.security import get_current_user, utcnow

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])

DEFAULT_STORAGE_LIMIT = 30 * 1024 * 1024 * 1024


def _count(db: Session, *conditions) -> int:
    return int(
        db.scalar(select(func.count()).select_from(Document).where(*conditions)) or 0
    )


@router.get("/summary", response_model=DashboardSummaryOut)
def summary(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardSummaryOut:
    uid = int(user.id)
    now = utcnow()
    today = now.date()
    live_docs = (Document.owner_id == uid, Document.is_deleted.is_(False))

    total = _count(db, *live_docs)
    added_this_week = _count(db, *live_docs, Document.created_at >= now - timedelta(days=7))
    expiring = _count(
        db,
        *live_docs,
        Document.status != "expired",
        Document.expiry_date.is_not(None),
        Document.expiry_date >= today,
        Document.expiry_date <= today + timedelta(days=30),
    )
    expired = _count(
        db,
        *live_docs,
        or_(
            Document.status == "expired",
            Document.expiry_date < today,
        ),
    )

    storage_used = int(
        db.scalar(
            select(func.coalesce(func.sum(Document.file_size_bytes), 0)).where(*live_docs)
        )
        or 0
    )
    storage_row = db.get(UserStorage, uid)

    # The plan comes from the user's live subscription, falling back to the
    # free plan row when nobody has subscribed yet.
    plan_row = db.execute(
        select(Subscription, Plan)
        .join(Plan, Plan.id == Subscription.plan_id)
        .where(
            Subscription.user_id == uid,
            Subscription.status.in_(("active", "trialing")),
        )
        .order_by(Subscription.id.desc())
        .limit(1)
    ).first()
    plan = plan_row[1] if plan_row is not None else db.scalar(
        select(Plan).where(Plan.plan_key == "free")
    )
    plan_key = plan.plan_key if plan is not None else "free"
    plan_name = plan.name if plan is not None else "Free"

    storage_limit = (
        int(storage_row.storage_limit_bytes)
        if storage_row is not None and storage_row.storage_limit_bytes
        else int(plan.storage_bytes)
        if plan is not None and plan.storage_bytes
        else DEFAULT_STORAGE_LIMIT
    )

    vault = db.scalar(
        select(UserVault)
        .where(UserVault.owner_id == uid, UserVault.status != "deleted")
        .order_by(UserVault.created_at.desc(), UserVault.id.desc())
        .limit(1)
    )

    share_conditions = (
        SharedLink.created_by == uid,
        SharedLink.is_active.is_(True),
        SharedLink.revoked_at.is_(None),
        or_(SharedLink.expires_at.is_(None), SharedLink.expires_at > now),
    )
    active_shares = int(
        db.scalar(
            select(func.count()).select_from(SharedLink).where(*share_conditions)
        )
        or 0
    )
    trash_total = _count(db, Document.owner_id == uid, Document.is_deleted.is_(True))
    categories_total = int(
        db.scalar(
            select(func.count())
            .select_from(DocumentCategory)
            .where(
                DocumentCategory.is_active.is_(True),
                or_(DocumentCategory.user_id == uid, DocumentCategory.user_id.is_(None)),
            )
        )
        or 0
    )
    versions_total = int(
        db.scalar(
            select(func.count())
            .select_from(DocumentVersion)
            .join(Document, Document.id == DocumentVersion.document_id)
            .where(*live_docs)
        )
        or 0
    )
    teams_total = int(
        db.scalar(
            select(func.count())
            .select_from(TeamMember)
            .where(
                TeamMember.user_id == uid,
                TeamMember.status == "active",
            )
        )
        or 0
    )
    shares_expiring_24h = int(
        db.scalar(
            select(func.count())
            .select_from(SharedLink)
            .where(
                *share_conditions,
                SharedLink.expires_at.is_not(None),
                SharedLink.expires_at <= now + timedelta(hours=24),
            )
        )
        or 0
    )

    last_activity = db.scalar(
        select(func.max(Document.created_at)).where(*live_docs)
    )

    ocr_docs = (*live_docs, Document.ocr_status == "completed")
    ocr_total = _count(db, *ocr_docs)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    ocr_this_month = _count(db, *ocr_docs, Document.created_at >= month_start)

    return DashboardSummaryOut(
        documents_total=total,
        documents_added_this_week=added_this_week,
        expiring_in_30_days=expiring,
        documents_expired=expired,
        active_share_links=active_shares,
        shares_expiring_24h=shares_expiring_24h,
        categories_total=categories_total,
        versions_total=versions_total,
        teams_total=teams_total,
        trash_total=trash_total,
        storage_used_bytes=storage_used,
        storage_limit_bytes=storage_limit,
        storage_document_count=total,
        ocr_documents_total=ocr_total,
        ocr_documents_this_month=ocr_this_month,
        last_activity_at=last_activity,
        plan_key=plan_key,
        plan_name=plan_name,
        vault_name=vault.name if vault is not None else None,
    )


_AUTH_LABELS = {
    "auth.register": "Account created",
    "auth.login": "New sign-in",
    "auth.logout": "Signed out",
    "auth.verify_otp": "Email verified",
    "auth.password_reset": "Password reset",
    "auth.change_password": "Password changed",
}

_REMINDER_LABELS = {
    "14_day": "14-day expiry reminder",
    "7_day": "7-day expiry reminder",
    "1_day": "1-day expiry reminder",
}


@router.get("/activity", response_model=ActivityFeedOut)
def activity(
    limit: int = Query(default=6, ge=1, le=20),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ActivityFeedOut:
    """The newest events from this account's own rows, newest first.

    Built entirely from existing tables: uploads and trash moves from
    `documents`, shares from `shared_links`, reminder deliveries from
    `document_reminders`, and account events from `audit_events`.
    """

    uid = int(user.id)
    items: list[ActivityItemOut] = []

    for doc_id, name, file_type, created_at in db.execute(
        select(Document.id, Document.name, Document.file_type, Document.created_at)
        .where(Document.owner_id == uid, Document.is_deleted.is_(False))
        .order_by(Document.created_at.desc(), Document.id.desc())
        .limit(limit)
    ).all():
        if created_at is None:
            continue
        items.append(
            ActivityItemOut(
                id=f"upload-{doc_id}",
                kind="upload",
                title=f"Uploaded {name}",
                detail=f"{(file_type or 'file').upper()} · encrypted and filed",
                at=created_at,
            )
        )

    for doc_id, name, deleted_at in db.execute(
        select(Document.id, Document.name, Document.deleted_at)
        .where(Document.owner_id == uid, Document.deleted_at.is_not(None))
        .order_by(Document.deleted_at.desc(), Document.id.desc())
        .limit(limit)
    ).all():
        if deleted_at is None:
            continue
        items.append(
            ActivityItemOut(
                id=f"trash-{doc_id}-{deleted_at.isoformat()}",
                kind="trash",
                title=f"Moved {name} to trash",
                detail="Recoverable for 30 days",
                at=deleted_at,
            )
        )

    for share_id, name, access_type, created_at in db.execute(
        select(
            SharedLink.id,
            Document.name,
            SharedLink.access_type,
            SharedLink.created_at,
        )
        .join(Document, Document.id == SharedLink.document_id)
        .where(SharedLink.created_by == uid)
        .order_by(SharedLink.created_at.desc(), SharedLink.id.desc())
        .limit(limit)
    ).all():
        if created_at is None:
            continue
        items.append(
            ActivityItemOut(
                id=f"share-{share_id}",
                kind="share",
                title=f"Shared {name}",
                detail="Download link" if access_type == "download" else "View-only link",
                at=created_at,
            )
        )

    for reminder_id, name, kind, sent_at in db.execute(
        select(
            DocumentReminder.id,
            Document.name,
            DocumentReminder.kind,
            DocumentReminder.sent_at,
        )
        .join(Document, Document.id == DocumentReminder.document_id)
        .where(DocumentReminder.user_id == uid)
        .order_by(DocumentReminder.sent_at.desc(), DocumentReminder.id.desc())
        .limit(limit)
    ).all():
        if sent_at is None:
            continue
        items.append(
            ActivityItemOut(
                id=f"reminder-{reminder_id}",
                kind="reminder",
                title=f"Reminder sent for {name}",
                detail=_REMINDER_LABELS.get(kind, "Expiry reminder"),
                at=sent_at,
            )
        )

    for event_id, action, occurred_at in db.execute(
        select(AuditEvent.id, AuditEvent.action, AuditEvent.occurred_at)
        .where(
            AuditEvent.user_id == uid,
            AuditEvent.action.in_(tuple(_AUTH_LABELS)),
        )
        .order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc())
        .limit(limit)
    ).all():
        if occurred_at is None:
            continue
        items.append(
            ActivityItemOut(
                id=f"auth-{event_id}",
                kind="auth",
                title=_AUTH_LABELS[action],
                detail=None,
                at=occurred_at,
            )
        )

    items.sort(key=lambda item: item.at, reverse=True)
    return ActivityFeedOut(items=items[:limit])
