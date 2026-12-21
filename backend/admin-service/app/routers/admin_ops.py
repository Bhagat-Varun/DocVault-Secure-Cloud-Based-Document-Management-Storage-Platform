"""Live admin console APIs for audit, billing, storage, health and settings."""

from __future__ import annotations

import calendar
import csv
import io
import time as clock
from datetime import date, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import Session

from shared.audit import client_ip, log_audit, user_agent
from shared.config import settings
from shared.database import get_db
from shared.health import THRESHOLDS, status_from_latency, worst_status
from shared.models import (
    AdminUser,
    AdminSetting,
    AuditEvent,
    BackgroundQueue,
    Document,
    DocumentFile,
    DocumentVersion,
    HealthSample,
    Invoice,
    Plan,
    Subscription,
    User,
    UserStorage,
)
from shared.schemas import (
    AdminAuditEventOut,
    AdminAuditList,
    AdminBillingOut,
    AdminSettingOut,
    AdminSettingsOut,
    AdminSettingUpdateIn,
    AdminStorageOut,
    AdminSystemHealthOut,
    BillingInvoiceOut,
    BillingPlanOut,
    StorageBreakdownOut,
    StorageCheckOut,
    StorageDocumentOut,
    StorageHistoryPoint,
    StorageUserOut,
    SystemQueueOut,
    SystemServiceOut,
)
from shared.security import utcnow

from ..auth import AdminContext, get_admin_context, require_permission
from ..bootstrap import SETTING_OPTIONS
from ..health_probe import run_remote_probes

audit_router = APIRouter(
    prefix="/api/admin/audit",
    tags=["admin-audit"],
    dependencies=[Depends(require_permission("audit.view"))],
)
billing_router = APIRouter(
    prefix="/api/admin/billing",
    tags=["admin-billing"],
    dependencies=[Depends(require_permission("billing.manage"))],
)
storage_router = APIRouter(
    prefix="/api/admin/storage",
    tags=["admin-storage"],
    dependencies=[Depends(require_permission("storage.manage"))],
)
system_router = APIRouter(
    prefix="/api/admin/system-health",
    tags=["admin-system"],
    dependencies=[Depends(require_permission("system.operate"))],
)
health_router = APIRouter(
    prefix="/api/admin",
    tags=["admin-health"],
    dependencies=[Depends(require_permission("system.operate"))],
)
settings_router = APIRouter(
    prefix="/api/admin/settings",
    tags=["admin-settings"],
    dependencies=[Depends(require_permission("settings.manage"))],
)

AuditCategory = Literal["all", "auth", "admin", "document", "billing", "other"]
AuditSort = Literal["occurred_at", "id", "action", "actor", "outcome"]


def _action_category(action: str) -> str:
    prefix = action.split(".", 1)[0].lower()
    if prefix == "auth":
        return "auth"
    if prefix == "admin":
        return "admin"
    if prefix in {"document", "documents"}:
        return "document"
    if prefix in {"billing", "invoice", "subscription"}:
        return "billing"
    return "other"


def _shift_month(value: date, months: int) -> date:
    year = value.year + (value.month - 1 + months) // 12
    month = (value.month - 1 + months) % 12 + 1
    return date(year, month, 1)


def _pct_delta(current: float, previous: float) -> float | None:
    if previous <= 0:
        return None
    return round((current - previous) / previous * 100, 1)


def _audit_filters(
    stmt,
    *,
    q: str | None,
    category: AuditCategory,
    outcome: str | None,
    date_from: date | None = None,
    date_to: date | None = None,
    user_id: int | None = None,
    action: str | None = None,
    after_id: int | None = None,
):
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                AuditEvent.action.ilike(pattern),
                User.name.ilike(pattern),
                User.email.ilike(pattern),
                AdminUser.name.ilike(pattern),
                AdminUser.email.ilike(pattern),
                AuditEvent.target_label.ilike(pattern),
                AuditEvent.target_id.ilike(pattern),
                AuditEvent.ip.ilike(pattern),
            )
        )
    if date_from:
        stmt = stmt.where(AuditEvent.occurred_at >= datetime.combine(date_from, time.min))
    if date_to:
        stmt = stmt.where(AuditEvent.occurred_at <= datetime.combine(date_to, time.max))
    if user_id:
        stmt = stmt.where(AuditEvent.user_id == user_id)
    if action:
        stmt = stmt.where(AuditEvent.action.ilike(f"%{action.strip()}%"))
    if after_id:
        stmt = stmt.where(AuditEvent.id > after_id)
    if category != "all":
        prefix = {
            "auth": "auth.%",
            "admin": "admin.%",
            "document": "document.%",
            "billing": "billing.%",
            "other": "%",
        }[category]
        stmt = stmt.where(AuditEvent.action.like(prefix))
        if category == "other":
            stmt = stmt.where(
                ~AuditEvent.action.like("auth.%"),
                ~AuditEvent.action.like("admin.%"),
                ~AuditEvent.action.like("document.%"),
                ~AuditEvent.action.like("billing.%"),
            )
    if outcome:
        stmt = stmt.where(AuditEvent.outcome == outcome)
    return stmt


def _audit_event(row: tuple[AuditEvent, User | None, AdminUser | None]) -> AdminAuditEventOut:
    event, user, admin = row
    # Admin actions carry an admin_users id; client actions carry a users id.
    # Both id spaces overlap, so choose the actor table by the action prefix.
    if admin is not None and (user is None or str(event.action).startswith("admin.")):
        actor_user = admin
    else:
        actor_user = user
    detail = " · ".join(
        part for part in (event.target_label, event.ip) if part
    ) or None
    return AdminAuditEventOut(
        id=int(event.id),
        occurred_at=event.occurred_at,
        user_id=int(event.user_id) if event.user_id else None,
        actor=actor_user.name if actor_user else ("System" if event.user_id is None else f"User {event.user_id}"),
        actor_email=actor_user.email if actor_user else None,
        action=event.action,
        category=_action_category(event.action),
        outcome=event.outcome,
        target_type=event.target_type,
        target_id=event.target_id,
        target_label=event.target_label,
        ip=event.ip,
        user_agent=event.user_agent,
        detail=detail,
    )


@audit_router.get("", response_model=AdminAuditList)
def list_audit(
    q: str | None = Query(default=None, max_length=190),
    category: AuditCategory = "all",
    outcome: str | None = Query(default=None, max_length=20),
    status: str | None = Query(default=None, max_length=20),
    date_from: date | None = None,
    date_to: date | None = None,
    user_id: int | None = Query(default=None, ge=1),
    action: str | None = Query(default=None, max_length=100),
    after_id: int | None = Query(default=None, ge=0),
    sort_by: AuditSort = "occurred_at",
    sort_order: Literal["asc", "desc"] = "desc",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=200),
    db: Session = Depends(get_db),
) -> AdminAuditList:
    base = (
        select(AuditEvent, User, AdminUser)
        .outerjoin(User, User.id == AuditEvent.user_id)
        .outerjoin(AdminUser, AdminUser.id == AuditEvent.user_id)
    )
    filtered = _audit_filters(
        base,
        q=q,
        category=category,
        outcome=outcome or status,
        date_from=date_from,
        date_to=date_to,
        user_id=user_id,
        action=action,
        after_id=after_id,
    )
    total = int(db.scalar(select(func.count()).select_from(filtered.subquery())) or 0)
    sort_columns = {
        "occurred_at": AuditEvent.occurred_at,
        "id": AuditEvent.id,
        "action": AuditEvent.action,
        "actor": func.coalesce(AdminUser.name, User.name),
        "outcome": AuditEvent.outcome,
    }
    column = sort_columns[sort_by]
    ordering = column.asc() if sort_order == "asc" else column.desc()
    rows = db.execute(
        filtered.order_by(ordering, AuditEvent.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    today_start = datetime.combine(date.today(), time.min)
    counts = {
        "all": int(
            db.scalar(
                select(func.count())
                .select_from(AuditEvent)
                .where(AuditEvent.occurred_at >= today_start)
            )
            or 0
        )
    }
    for name, prefix in (
        ("auth", "auth.%"),
        ("admin", "admin.%"),
        ("document", "document.%"),
        ("billing", "billing.%"),
    ):
        counts[name] = int(
            db.scalar(
                select(func.count())
                .select_from(AuditEvent)
                .where(
                    AuditEvent.occurred_at >= today_start,
                    AuditEvent.action.like(prefix),
                )
            )
            or 0
        )
    counts["alerts"] = int(
        db.scalar(
            select(func.count())
            .select_from(AuditEvent)
            .where(
                AuditEvent.occurred_at >= today_start - timedelta(days=7),
                AuditEvent.outcome.in_(("failed", "denied")),
            )
        )
        or 0
    )

    return AdminAuditList(
        items=[_audit_event(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        counts=counts,
    )


def _csv_cell(value) -> str:
    """Escape spreadsheet formula injection without changing normal values."""
    text = "" if value is None else str(value)
    if text.lstrip()[:1] in ("=", "+", "-", "@"):
        return "'" + text
    return text


@audit_router.get("/export")
def export_audit(
    request: Request,
    q: str | None = Query(default=None, max_length=190),
    category: AuditCategory = "all",
    outcome: str | None = Query(default=None, max_length=20),
    status: str | None = Query(default=None, max_length=20),
    date_from: date | None = None,
    date_to: date | None = None,
    user_id: int | None = Query(default=None, ge=1),
    action: str | None = Query(default=None, max_length=100),
    sort_by: AuditSort = "occurred_at",
    sort_order: Literal["asc", "desc"] = "desc",
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> Response:
    # Reading sensitive audit data is itself an auditable admin action.
    log_audit(
        db,
        actor_id=int(context.user.id),
        action="admin.audit_export",
        target_type="audit",
        ip=client_ip(request),
        ua=user_agent(request),
        metadata={"filtered": bool(q or date_from or date_to or user_id or action)},
        commit=True,
    )
    filtered = _audit_filters(
        select(AuditEvent, User, AdminUser)
        .outerjoin(User, User.id == AuditEvent.user_id)
        .outerjoin(AdminUser, AdminUser.id == AuditEvent.user_id),
        q=q,
        category=category,
        outcome=outcome or status,
        date_from=date_from,
        date_to=date_to,
        user_id=user_id,
        action=action,
    )
    sort_columns = {
        "occurred_at": AuditEvent.occurred_at,
        "id": AuditEvent.id,
        "action": AuditEvent.action,
        "actor": func.coalesce(AdminUser.name, User.name),
        "outcome": AuditEvent.outcome,
    }
    column = sort_columns[sort_by]
    ordering = column.asc() if sort_order == "asc" else column.desc()
    rows = db.execute(
        filtered.order_by(ordering, AuditEvent.id.desc()).limit(5000)
    ).all()
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["Timestamp", "Actor", "Email", "Action", "Category", "Outcome"])
    for row in rows:
        event = _audit_event(row)
        writer.writerow(
            [
                _csv_cell(event.occurred_at.isoformat() if event.occurred_at else ""),
                _csv_cell(event.actor),
                _csv_cell(event.actor_email),
                _csv_cell(event.action),
                _csv_cell(event.category),
                _csv_cell(event.outcome),
            ]
        )
    filename = f"docvault-audit-{datetime.utcnow().strftime('%Y%m%d-%H%M')}.csv"
    return Response(
        content="\ufeff" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@billing_router.get("", response_model=AdminBillingOut)
def billing_overview(db: Session = Depends(get_db)) -> AdminBillingOut:
    today = date.today()
    month_start = today.replace(day=1)
    previous_month_start = _shift_month(month_start, -1)

    monthly_revenue = float(
        db.scalar(
            select(func.coalesce(func.sum(Invoice.amount), 0)).where(
                Invoice.status == "paid", Invoice.billing_date >= month_start
            )
        )
        or 0
    )
    previous_revenue = float(
        db.scalar(
            select(func.coalesce(func.sum(Invoice.amount), 0)).where(
                Invoice.status == "paid",
                Invoice.billing_date >= previous_month_start,
                Invoice.billing_date < month_start,
            )
        )
        or 0
    )
    paid_workspaces = int(
        db.scalar(
            select(func.count(func.distinct(Subscription.user_id)))
            .join(Plan, Plan.id == Subscription.plan_id)
            .where(
                Subscription.status.in_(("active", "trialing")),
                Plan.monthly_price > 0,
            )
        )
        or 0
    )
    renewals_due = int(
        db.scalar(
            select(func.count())
            .select_from(Subscription)
            .where(
                Subscription.status.in_(("active", "trialing")),
                Subscription.renews_at.is_not(None),
                Subscription.renews_at <= datetime.utcnow() + timedelta(days=7),
            )
        )
        or 0
    )
    payment_failures = int(
        db.scalar(
            select(func.count())
            .select_from(Invoice)
            .where(Invoice.status == "failed")
        )
        or 0
    )
    outstanding = float(
        db.scalar(
            select(func.coalesce(func.sum(Invoice.amount), 0)).where(
                Invoice.status.in_(("open", "failed"))
            )
        )
        or 0
    )

    active_subs = (
        select(func.count(func.distinct(Subscription.user_id)))
        .where(
            Subscription.plan_id == Plan.id,
            Subscription.status.in_(("active", "trialing")),
        )
        .correlate(Plan)
        .scalar_subquery()
    )
    plan_rows = []
    total_workspaces = 0
    for plan, workspaces in db.execute(
        select(Plan, active_subs).order_by(Plan.sort_order, Plan.id)
    ).all():
        count = int(workspaces or 0)
        total_workspaces += count
        plan_rows.append((plan, count))
    plan_ids = [int(plan.id) for plan, _ in plan_rows]
    revenue_by_plan = {
        int(plan_id): float(amount or 0)
        for plan_id, amount in db.execute(
            select(Subscription.plan_id, func.coalesce(func.sum(Subscription.amount), 0))
            .where(
                Subscription.plan_id.in_(plan_ids or [-1]),
                Subscription.status.in_(("active", "trialing")),
            )
            .group_by(Subscription.plan_id)
        ).all()
    }
    plans = [
        BillingPlanOut(
            key=plan.plan_key,
            name=plan.name,
            workspaces=count,
            monthly_price=float(plan.monthly_price),
            monthly_revenue=round(revenue_by_plan.get(int(plan.id), 0.0), 2),
            share_pct=round(count / total_workspaces * 100, 1) if total_workspaces else 0.0,
            storage_bytes=int(plan.storage_bytes),
            max_members=plan.max_members,
            is_active=bool(plan.is_active),
        )
        for plan, count in plan_rows
    ]

    invoice_rows = db.execute(
        select(Invoice, User)
        .outerjoin(User, User.id == Invoice.user_id)
        .order_by(Invoice.billing_date.desc(), Invoice.id.desc())
        .limit(25)
    ).all()
    invoices = [
        BillingInvoiceOut(
            id=int(invoice.id),
            invoice_number=invoice.invoice_number,
            customer=user.name if user else f"User {invoice.user_id}",
            amount=float(invoice.amount),
            currency=invoice.currency,
            status=invoice.status,
            billing_date=datetime.combine(invoice.billing_date, time.min),
            due_date=datetime.combine(invoice.due_date, time.min) if invoice.due_date else None,
        )
        for invoice, user in invoice_rows
    ]

    return AdminBillingOut(
        monthly_revenue=round(monthly_revenue, 2),
        revenue_delta_pct=_pct_delta(monthly_revenue, previous_revenue),
        paid_workspaces=paid_workspaces,
        renewals_due=renewals_due,
        payment_failures=payment_failures,
        outstanding_amount=round(outstanding, 2),
        plans=plans,
        invoices=invoices,
    )


FILE_GROUPS: dict[str, tuple[str, str]] = {
    "pdf": ("pdf", "PDF documents"),
    "jpg": ("images", "Images"),
    "png": ("images", "Images"),
    "webp": ("images", "Images"),
    "gif": ("images", "Images"),
    "bmp": ("images", "Images"),
    "tif": ("images", "Images"),
    "svg": ("images", "Images"),
    "avif": ("images", "Images"),
    "ico": ("images", "Images"),
    "doc": ("word", "Word documents"),
    "docx": ("word", "Word documents"),
    "docm": ("word", "Word documents"),
    "rtf": ("word", "Word documents"),
    "xls": ("spreadsheets", "Spreadsheets"),
    "xlsx": ("spreadsheets", "Spreadsheets"),
    "xlsm": ("spreadsheets", "Spreadsheets"),
    "csv": ("spreadsheets", "Spreadsheets"),
    "tsv": ("spreadsheets", "Spreadsheets"),
    "ppt": ("presentations", "Presentations"),
    "pptx": ("presentations", "Presentations"),
    "pptm": ("presentations", "Presentations"),
    "ppsx": ("presentations", "Presentations"),
    "mp3": ("audio", "Audio"),
    "wav": ("audio", "Audio"),
    "ogg": ("audio", "Audio"),
    "flac": ("audio", "Audio"),
    "m4a": ("audio", "Audio"),
    "aac": ("audio", "Audio"),
    "mp4": ("video", "Video"),
    "m4v": ("video", "Video"),
    "webm": ("video", "Video"),
    "mov": ("video", "Video"),
}

GROUP_LABELS: dict[str, str] = {
    "pdf": "PDF documents",
    "images": "Images",
    "word": "Word documents",
    "spreadsheets": "Spreadsheets",
    "presentations": "Presentations",
    "audio": "Audio",
    "video": "Video",
    "text": "Text & code",
    "versions": "Version history",
    "trash": "Trash",
    "other": "Other files",
}


def _storage_group(file_type: str | None) -> str:
    key = (file_type or "").strip().lower()
    if key in FILE_GROUPS:
        return FILE_GROUPS[key][0]
    if key in {"md", "markdown", "json", "jsonc", "ipynb", "xml", "yaml", "yml", "toml", "txt", "log", "sql", "py", "js", "ts", "tsx", "jsx", "html", "css"}:
        return "text"
    return "other"


def _month_key(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


@storage_router.get("", response_model=AdminStorageOut)
def storage_overview(db: Session = Depends(get_db)) -> AdminStorageOut:
    active = Document.is_deleted.is_(False)

    used, total_docs = db.execute(
        select(
            func.coalesce(func.sum(Document.file_size_bytes), 0),
            func.count(Document.id),
        ).where(active)
    ).one()
    used = int(used or 0)
    total_docs = int(total_docs or 0)

    month_start = datetime.combine(date.today().replace(day=1), time.min)
    docs_month = int(
        db.scalar(
            select(func.count())
            .select_from(Document)
            .where(active, Document.created_at >= month_start)
        )
        or 0
    )
    pending_cleanup, pending_cleanup_bytes = db.execute(
        select(
            func.count(Document.id),
            func.coalesce(func.sum(Document.file_size_bytes), 0),
        ).where(Document.is_deleted.is_(True))
    ).one()
    pending_cleanup = int(pending_cleanup or 0)
    pending_cleanup_bytes = int(pending_cleanup_bytes or 0)

    version_count, version_bytes = db.execute(
        select(
            func.count(DocumentVersion.id),
            func.coalesce(func.sum(DocumentVersion.content_length), 0),
        )
    ).one()
    version_count = int(version_count or 0)
    version_bytes = int(version_bytes or 0)

    doc_agg = (
        select(
            Document.owner_id.label("owner_id"),
            func.coalesce(func.sum(Document.file_size_bytes), 0).label("used_bytes"),
            func.count(Document.id).label("document_count"),
        )
        .where(active)
        .group_by(Document.owner_id)
        .subquery()
    )
    user_rows = db.execute(
        select(
            User.id,
            User.name,
            User.email,
            func.coalesce(doc_agg.c.used_bytes, 0),
            func.coalesce(doc_agg.c.document_count, 0),
            func.coalesce(UserStorage.storage_limit_bytes, 0),
            UserStorage.updated_at,
        )
        .outerjoin(doc_agg, doc_agg.c.owner_id == User.id)
        .outerjoin(UserStorage, UserStorage.user_id == User.id)
        .where(User.deleted_at.is_(None))
    ).all()

    users: list[StorageUserOut] = []
    for user_id, name, email, user_used, user_docs, limit, updated_at in user_rows:
        limit_bytes = int(limit or 0)
        user_used = int(user_used or 0)
        users.append(
            StorageUserOut(
                id=int(user_id),
                name=name,
                email=email,
                used_bytes=user_used,
                limit_bytes=limit_bytes,
                used_pct=round(user_used / limit_bytes * 100, 1) if limit_bytes else 0.0,
                document_count=int(user_docs or 0),
                updated_at=updated_at,
            )
        )
    users.sort(key=lambda item: (item.used_bytes, item.document_count), reverse=True)
    capacity = sum(item.limit_bytes for item in users)
    quota_alert_count = sum(
        1 for item in users if item.limit_bytes and item.used_pct >= 90
    )

    type_rows = db.execute(
        select(
            func.lower(func.coalesce(Document.file_type, "other")),
            func.count(Document.id),
            func.coalesce(func.sum(Document.file_size_bytes), 0),
        )
        .where(active)
        .group_by(func.lower(func.coalesce(Document.file_type, "other")))
    ).all()
    grouped: dict[str, dict[str, int]] = {}
    for file_type, count, size in type_rows:
        key = _storage_group(file_type)
        bucket = grouped.setdefault(key, {"bytes": 0, "count": 0})
        bucket["bytes"] += int(size or 0)
        bucket["count"] += int(count or 0)
    if version_bytes or version_count:
        grouped["versions"] = {"bytes": version_bytes, "count": version_count}
    if pending_cleanup_bytes or pending_cleanup:
        grouped["trash"] = {"bytes": pending_cleanup_bytes, "count": pending_cleanup}

    breakdown_total = sum(item["bytes"] for item in grouped.values())
    classes_out = [
        StorageBreakdownOut(
            key=key,
            name=GROUP_LABELS.get(key, key.title()),
            bytes=item["bytes"],
            count=item["count"],
            share_pct=round(item["bytes"] / breakdown_total * 100, 1)
            if breakdown_total
            else 0.0,
        )
        for key, item in sorted(
            grouped.items(), key=lambda pair: pair[1]["bytes"], reverse=True
        )
    ]

    # Real storage growth: cumulative active document bytes at the end of each
    # of the last 12 months, built from document upload timestamps.
    monthly_rows = db.execute(
        select(
            func.date_format(Document.created_at, "%Y-%m"),
            func.coalesce(func.sum(Document.file_size_bytes), 0),
        )
        .where(active, Document.created_at.is_not(None))
        .group_by(func.date_format(Document.created_at, "%Y-%m"))
    ).all()
    monthly = {str(key): int(value or 0) for key, value in monthly_rows if key}
    monthly_items = sorted(monthly.items())

    def cumulative_through(key: str) -> int:
        return sum(value for month, value in monthly_items if month <= key)

    history: list[StorageHistoryPoint] = []
    today = date.today()
    for offset in range(11, -1, -1):
        total_month = today.year * 12 + today.month - 1 - offset
        year, month_index = divmod(total_month, 12)
        key = _month_key(year, month_index + 1)
        history.append(
            StorageHistoryPoint(
                month=key,
                label=calendar.month_abbr[month_index + 1],
                documents_bytes=cumulative_through(key),
                ocr_bytes=0,
            )
        )

    files_total = int(db.scalar(select(func.count(DocumentFile.id))) or 0)
    non_aes_files = int(
        db.scalar(
            select(func.count(DocumentFile.id)).where(
                func.lower(func.coalesce(DocumentFile.algorithm, "")) != "aes-256-gcm"
            )
        )
        or 0
    )
    file_word = "file" if files_total == 1 else "files"
    version_word = "version" if version_count == 1 else "versions"
    if non_aes_files:
        encryption_value = f"{non_aes_files} of {files_total} not AES-256-GCM"
        encryption_tone = "red"
    elif files_total:
        encryption_value = f"AES-256-GCM · {files_total} {file_word}"
        encryption_tone = "green"
    elif settings.document_encryption_key.strip():
        encryption_value = "AES-256-GCM ready"
        encryption_tone = "green"
    else:
        encryption_value = "Encryption key not configured"
        encryption_tone = "amber"

    if settings.storage_backend == "s3":
        backend_value = f"S3 · {settings.s3_bucket}" if settings.s3_bucket else "S3 · bucket missing"
        backend_tone = "green" if settings.s3_bucket else "amber"
    elif settings.storage_backend == "local":
        backend_value = "Local encrypted disk"
        backend_tone = "green"
    else:
        backend_value = f"{settings.storage_backend or 'Not configured'}"
        backend_tone = "amber"

    orphaned_docs = int(
        db.scalar(
            select(func.count(Document.id))
            .select_from(Document)
            .outerjoin(DocumentFile, DocumentFile.document_id == Document.id)
            .where(active, DocumentFile.id.is_(None))
        )
        or 0
    )
    overdue_trash = int(
        db.scalar(
            select(func.count(Document.id)).where(
                Document.is_deleted.is_(True),
                Document.deleted_at.is_not(None),
                Document.deleted_at < utcnow() - timedelta(days=30),
            )
        )
        or 0
    )

    now = utcnow()
    checks = [
        StorageCheckOut(
            key="encryption-at-rest",
            label="Encryption at rest",
            value=encryption_value,
            tone=encryption_tone,
            checked_at=now,
        ),
        StorageCheckOut(
            key="object-backend",
            label="Object backend",
            value=backend_value,
            tone=backend_tone,
            checked_at=now,
        ),
        StorageCheckOut(
            key="object-integrity",
            label="Object metadata",
            value=f"{orphaned_docs} documents missing files" if orphaned_docs else "All documents linked",
            tone="amber" if orphaned_docs else "green",
            checked_at=now,
        ),
        StorageCheckOut(
            key="versioning",
            label="Version history",
            value=f"{version_count:,} {version_word} · {round(version_bytes / 1024 ** 2, 1)} MB"
            if version_count
            else ("Enabled · no versions yet" if settings.document_versioning_enabled else "Disabled"),
            tone="green" if settings.document_versioning_enabled else "amber",
            checked_at=now,
        ),
        StorageCheckOut(
            key="retention",
            label="Trash retention",
            value=f"{overdue_trash} overdue for purge" if overdue_trash else "Within 30-day policy",
            tone="amber" if overdue_trash else "green",
            checked_at=now,
        ),
        StorageCheckOut(
            key="quota-pressure",
            label="Quota pressure",
            value=f"{quota_alert_count} users above 90%" if quota_alert_count else "All quotas healthy",
            tone="amber" if quota_alert_count else "green",
            checked_at=now,
        ),
    ]

    largest_documents = [
        StorageDocumentOut(
            public_id=doc.public_id,
            name=doc.name,
            owner_name=owner_name,
            owner_email=owner_email,
            file_type=doc.file_type,
            size_bytes=int(doc.file_size_bytes or 0),
            created_at=doc.created_at,
        )
        for doc, owner_name, owner_email in db.execute(
            select(Document, User.name, User.email)
            .join(User, User.id == Document.owner_id)
            .where(active)
            .order_by(Document.file_size_bytes.desc(), Document.id.desc())
            .limit(8)
        ).all()
    ]

    return AdminStorageOut(
        used_bytes=used,
        capacity_bytes=capacity,
        used_pct=round(used / capacity * 100, 1) if capacity else 0.0,
        document_count=total_docs,
        documents_this_month=docs_month,
        pending_cleanup=pending_cleanup,
        pending_cleanup_bytes=pending_cleanup_bytes,
        version_count=version_count,
        version_bytes=version_bytes,
        user_count=len(users),
        average_document_bytes=round(used / total_docs) if total_docs else 0,
        quota_alert_count=quota_alert_count,
        backend=backend_value,
        bucket=settings.s3_bucket,
        classes=classes_out,
        checks=checks,
        history=history,
        users=users,
        largest_documents=largest_documents,
    )


def _human_bytes(value: int) -> str:
    size = float(value or 0)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if size < 1024 or unit == "TB":
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} TB"


def _system_health_payload(db: Session) -> AdminSystemHealthOut:
    """Build one live snapshot. Never raises: a failed probe becomes a row."""
    started = clock.perf_counter()
    now = utcnow()

    # Database probe: round-trip timing plus the live connection count.
    db_ok = True
    db_started = clock.perf_counter()
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    db_latency = max(0, round((clock.perf_counter() - db_started) * 1000))
    try:
        row = db.execute(text("SHOW STATUS LIKE 'Threads_connected'")).first()
        connections = int(row[1]) if row else None
    except Exception:
        connections = None

    # Same totals the Storage Management page reports.
    try:
        used = int(
            db.scalar(
                select(func.coalesce(func.sum(Document.file_size_bytes), 0)).where(
                    Document.is_deleted.is_(False)
                )
            )
            or 0
        )
        capacity = int(
            db.scalar(
                select(func.coalesce(func.sum(UserStorage.storage_limit_bytes), 0))
                .join(User, User.id == UserStorage.user_id)
                .where(User.deleted_at.is_(None))
            )
            or 0
        )
        used_pct = round(used / capacity * 100, 1) if capacity else None
    except Exception:
        used = capacity = 0
        used_pct = None

    queues = list(db.scalars(select(BackgroundQueue).order_by(BackgroundQueue.id)))
    rows: list[SystemServiceOut] = []

    def add(key: str, name: str, status: str, latency: int | None, detail: str | None = None):
        rows.append(
            SystemServiceOut(
                key=key,
                name=name,
                status=status,
                latency_ms=latency,
                uptime_percent=None,
                checked_at=now,
                detail=detail,
            )
        )

    add(
        "admin-api",
        "Admin API",
        "operational",
        max(0, round((clock.perf_counter() - started) * 1000)),
        "Serving this check",
    )
    add(
        "mysql",
        "MySQL database",
        status_from_latency(db_latency, failed=not db_ok),
        db_latency if db_ok else None,
        f"{connections} connections" if connections is not None else "Connection count unavailable",
    )
    for probe in run_remote_probes():
        detail = probe.detail
        if probe.key == "file-storage" and used_pct is not None:
            usage = f"{used_pct}% used · {_human_bytes(used)} of {_human_bytes(capacity)}"
            detail = f"{detail} · {usage}" if probe.status == "down" and detail else usage
        add(probe.key, probe.name, probe.status, probe.latency_ms, detail)

    # Record at most one sample per minute, then derive uptime from real history.
    try:
        # Keep only the rolling 24-hour window used for the uptime figure.
        db.execute(
            text("DELETE FROM health_check_samples WHERE checked_at < :cutoff"),
            {"cutoff": now - timedelta(hours=24)},
        )
        for row in rows:
            recent = db.scalar(
                select(func.count())
                .select_from(HealthSample)
                .where(
                    HealthSample.service_key == row.key,
                    HealthSample.checked_at >= now - timedelta(minutes=1),
                )
            )
            if not recent:
                db.add(
                    HealthSample(
                        service_key=row.key,
                        status=row.status,
                        latency_ms=row.latency_ms,
                        checked_at=now,
                    )
                )
        db.commit()
        for row in rows:
            samples = db.execute(
                select(HealthSample.status).where(
                    HealthSample.service_key == row.key,
                    HealthSample.checked_at >= now - timedelta(hours=24),
                )
            ).scalars().all()
            if samples:
                up = sum(1 for value in samples if value != "down")
                row.uptime_percent = round(up / len(samples) * 100, 2)
    except Exception:
        db.rollback()  # Uptime stays unknown; the rest of the snapshot still works.

    uptimes = [float(row.uptime_percent) for row in rows if row.uptime_percent is not None]
    latencies = [int(row.latency_ms) for row in rows if row.latency_ms is not None]
    return AdminSystemHealthOut(
        services=rows,
        queues=[
            SystemQueueOut(
                key=item.queue_key,
                name=item.queue_name,
                queued=int(item.queued_jobs),
                processing=int(item.processing_jobs),
                failed=int(item.failed_jobs),
                utilization=float(item.utilization_percent),
            )
            for item in queues
        ],
        availability=round(sum(uptimes) / len(uptimes), 2) if uptimes else None,
        average_latency_ms=round(sum(latencies) / len(latencies)) if latencies else None,
        queued_jobs=sum(int(item.queued_jobs) for item in queues),
        failed_jobs=sum(int(item.failed_jobs) for item in queues),
        checked_at=now,
        overall_status=worst_status(row.status for row in rows),
        thresholds=THRESHOLDS,
    )


@system_router.get("", response_model=AdminSystemHealthOut)
def system_health(db: Session = Depends(get_db)) -> AdminSystemHealthOut:
    return _system_health_payload(db)


@health_router.get("/health", response_model=AdminSystemHealthOut)
def admin_health(db: Session = Depends(get_db)) -> AdminSystemHealthOut:
    """Authenticated aggregate health endpoint used by the console."""
    return _system_health_payload(db)


def _settings_out(row: AdminSetting) -> AdminSettingOut:
    return AdminSettingOut(
        key=row.setting_key,
        label=row.label,
        description=row.description,
        value=row.value,
        category=row.category,
        options=list(SETTING_OPTIONS.get(row.setting_key, ())),
    )


@settings_router.get("", response_model=AdminSettingsOut)
def list_settings(db: Session = Depends(get_db)) -> AdminSettingsOut:
    rows = list(db.scalars(select(AdminSetting).order_by(AdminSetting.id)))
    policy = [_settings_out(row) for row in rows if row.category == "policy"]
    notifications = [_settings_out(row) for row in rows if row.category == "notification"]
    try:
        db.execute(select(1))
        database = "Connected"
    except Exception:
        database = "Unavailable"
    services = [
        AdminSettingOut(key="service_database", label="MySQL database", value=database, category="service"),
        AdminSettingOut(
            key="service_storage",
            label="Document storage",
            value=f"{settings.storage_backend.upper()} · AES-256-GCM",
            category="service",
        ),
        AdminSettingOut(
            key="service_email",
            label="Email delivery",
            value=settings.email_provider.capitalize(),
            category="service",
        ),
        AdminSettingOut(key="service_admin_api", label="Admin API", value="Connected", category="service"),
    ]
    return AdminSettingsOut(settings=policy, notifications=notifications, services=services)


@settings_router.put("/{setting_key}", response_model=AdminSettingsOut)
def update_setting(
    setting_key: str,
    payload: AdminSettingUpdateIn,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> AdminSettingsOut:
    row = db.scalar(select(AdminSetting).where(AdminSetting.setting_key == setting_key))
    if row is None:
        raise HTTPException(status_code=404, detail=f"Setting '{setting_key}' was not found.")
    if row.category == "service":
        raise HTTPException(status_code=409, detail="Connected service status is read-only.")
    value = payload.value.strip()
    allowed = SETTING_OPTIONS.get(setting_key)
    if allowed and value not in allowed:
        raise HTTPException(
            status_code=422,
            detail=f"Choose one of the allowed values for {row.label}: {', '.join(allowed)}.",
        )
    row.value = value
    row.updated_at = utcnow()
    log_audit(
        db,
        actor_id=int(context.user.id) if context.user else None,
        action=f"admin.setting_updated.{setting_key}",
        ip=client_ip(request),
        ua=user_agent(request),
        target_type="setting",
        target_id=setting_key,
        target_label=setting_key,
        metadata={"value_length": len(payload.value.strip())},
    )
    db.commit()
    return list_settings(db)
