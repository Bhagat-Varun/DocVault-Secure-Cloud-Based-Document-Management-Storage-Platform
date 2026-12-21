"""Write API used by the DocVault admin console."""

from __future__ import annotations

import time as clock
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta
from urllib.request import urlopen

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from shared.audit import client_ip, log_audit, user_agent
from shared.config import settings
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.content_service import (
    build_admin_page,
    build_admin_pages,
    load_categories,
    load_faqs,
    load_features,
    load_navigation,
    load_plans,
)
from shared.database import get_db
from shared.models import (
    AdminActivityHeatmap,
    AdminStorageHistory,
    AuditEvent,
    BackgroundQueue,
    Document,
    DocumentCategory,
    Invoice,
    LandingFaq,
    LandingFeature,
    Plan,
    ServiceHealth,
    SiteContentBlock,
    SiteNavigation,
    SitePage,
    StorageClass,
    StorageHealthCheck,
    Subscription,
    User,
    UserStorage,
)
from shared.schemas import (
    AdminOverview,
    AttentionUser,
    BlockOut,
    BlockUpsert,
    CategoryOut,
    FaqIn,
    FaqOut,
    FeatureIn,
    FeatureOut,
    NavIn,
    NavOut,
    PageOut,
    PageUpdate,
    PlanIn,
    PlanOut,
    HealthRow,
    HeatmapCell,
    PlatformKpis,
    PlatformOverview,
    PlanUsage,
    StorageHistoryPoint,
    TopStorageUser,
)
from ..auth import get_admin_context, require_permission
from ..auth import AdminContext

router = APIRouter(
    prefix="/api/admin/content",
    tags=["admin-content"],
    dependencies=[Depends(require_permission("content.manage"))],
)

# The overview is the landing section for every admin role, so it has its own
# permission instead of inheriting content.manage from the content router.
overview_router = APIRouter(
    prefix="/api/admin/content",
    tags=["admin-overview"],
    dependencies=[Depends(require_permission(("overview.view", "content.manage")))],
)


def _count(db: Session, model: type) -> int:
    return int(db.scalar(select(func.count()).select_from(model)) or 0)


def _get_or_404(db: Session, model: type, item_id: int, label: str):
    item = db.get(model, item_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{label} {item_id} was not found.",
        )
    return item


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That change conflicts with an existing unique value.",
        ) from exc


def _apply(item, payload) -> None:
    for field, value in payload.model_dump().items():
        setattr(item, field, value)


def _count_where(db: Session, model: type, *conditions) -> int:
    stmt = select(func.count()).select_from(model)
    for condition in conditions:
        stmt = stmt.where(condition)
    return int(db.scalar(stmt) or 0)


def _shift_month(value: date, months: int) -> date:
    year = value.year + (value.month - 1 + months) // 12
    month = (value.month - 1 + months) % 12 + 1
    return date(year, month, 1)


def _pct_delta(current: float, previous: float) -> float | None:
    if previous <= 0:
        return None
    return round((current - previous) / previous * 100, 1)


def _service_probe_url(host: str) -> str:
    """Health URL for a sibling service.

    ECS resolves Cloud Map names such as ``content-api.<namespace>``; Compose
    only resolves the bare service name, so an empty discovery domain means
    "use the bare host".
    """
    domain = settings.service_discovery_domain.strip()
    suffix = f".{domain}" if domain else ""
    return f"http://{host}{suffix}:8000/health"


def _probe_container(label: str, url: str) -> HealthRow:
    if not url.startswith(("http://", "https://")):
        return HealthRow(label=label, value="Invalid probe URL", tone="red")
    started = clock.perf_counter()
    try:
        # Internal HTTP(S) health probes only; scheme validated above.
        with urlopen(url, timeout=1.5) as response:  # nosec B310  # noqa: S310
            healthy = 200 <= int(response.status) < 400
    except Exception:
        return HealthRow(label=label, value="Unreachable", tone="red")
    elapsed = round((clock.perf_counter() - started) * 1000)
    return HealthRow(
        label=label,
        value=f"Connected · {elapsed} ms" if healthy else "Unhealthy response",
        tone="green" if healthy else "red",
    )


def _initials(name: str) -> str:
    parts = [part for part in (name or "").split() if part]
    if not parts:
        return "?"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return (parts[0][0] + parts[-1][0]).upper()


@overview_router.get("/overview", response_model=AdminOverview)
def overview(db: Session = Depends(get_db)) -> AdminOverview:
    return AdminOverview(
        pages=_count(db, SitePage),
        blocks=_count(db, SiteContentBlock),
        features=_count(db, LandingFeature),
        faqs=_count(db, LandingFaq),
        plans=_count(db, Plan),
        navigation=_count(db, SiteNavigation),
        categories=_count(db, DocumentCategory),
        database="connected",
    )


@overview_router.get("/platform-overview", response_model=PlatformOverview)
def platform_overview(db: Session = Depends(get_db)) -> PlatformOverview:
    now = datetime.utcnow()
    today = now.date()
    month_start = today.replace(day=1)
    previous_month_start = _shift_month(month_start, -1)
    month_start_at = datetime.combine(month_start, time.min)
    window = timedelta(days=30)

    # User totals plus activity in the last 30 days.
    total_users = _count_where(db, User, User.deleted_at.is_(None))
    users_this_month = _count_where(
        db,
        User,
        User.deleted_at.is_(None),
        User.created_at >= month_start_at,
    )
    active_users = _count_where(
        db,
        User,
        User.status == "active",
        User.deleted_at.is_(None),
        User.last_login_at >= now - window,
    )
    previous_active_users = _count_where(
        db,
        User,
        User.status == "active",
        User.deleted_at.is_(None),
        User.last_login_at >= now - window * 2,
        User.last_login_at < now - window,
    )

    # Documents and OCR throughput.
    not_deleted = Document.is_deleted.is_(False)
    documents = _count_where(db, Document, not_deleted)
    documents_this_month = _count_where(
        db, Document, not_deleted, Document.created_at >= month_start_at
    )
    ocr_completed = _count_where(db, Document, not_deleted, Document.ocr_status == "completed")
    ocr_failed = _count_where(db, Document, not_deleted, Document.ocr_status == "failed")
    ocr_scanned = ocr_completed + ocr_failed
    ocr_success_rate = (
        round(ocr_completed / ocr_scanned * 100, 1) if ocr_scanned else None
    )

    # Billing: paid invoices for the current and previous calendar month.
    monthly_revenue = float(
        db.scalar(
            select(func.coalesce(func.sum(Invoice.amount), 0)).where(
                Invoice.status == "paid",
                Invoice.billing_date >= month_start,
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

    # Object storage capacity and the recorded monthly history.
    storage_used_bytes = int(
        db.scalar(select(func.coalesce(func.sum(StorageClass.used_bytes), 0))) or 0
    )
    storage_capacity_bytes = int(
        db.scalar(select(func.coalesce(func.sum(StorageClass.capacity_bytes), 0))) or 0
    )
    top_storage_users = [
        TopStorageUser(
            id=int(user.id),
            name=user.name,
            email=user.email,
            used_bytes=int(storage.storage_used_bytes),
            limit_bytes=int(storage.storage_limit_bytes),
            document_count=int(storage.document_count),
        )
        for user, storage in db.execute(
            select(User, UserStorage)
            .join(UserStorage, UserStorage.user_id == User.id)
            .where(User.deleted_at.is_(None))
            .order_by(UserStorage.storage_used_bytes.desc(), User.id.asc())
            .limit(6)
        ).all()
    ]
    history_rows = list(
        db.scalars(
            select(AdminStorageHistory)
            .order_by(AdminStorageHistory.record_date.desc())
            .limit(12)
        )
    )
    storage_history = [
        StorageHistoryPoint(
            month=row.record_date.strftime("%Y-%m"),
            label=row.record_date.strftime("%b"),
            documents_bytes=int(row.standard_documents_bytes),
            ocr_bytes=int(row.ocr_derivatives_bytes),
        )
        for row in reversed(history_rows)
    ]

    # Upload activity heatmap for the last seven calendar days.
    heatmap_rows = list(
        db.scalars(
            select(AdminActivityHeatmap).where(
                AdminActivityHeatmap.activity_date >= today - timedelta(days=6)
            )
        )
    )
    heatmap = [
        HeatmapCell(
            weekday=row.activity_date.weekday(),
            slot=int(row.hour_slot),
            level=max(0, min(3, int(row.activity_level))),
        )
        for row in heatmap_rows
    ]
    heatmap_peak: str | None = None
    if heatmap:
        busiest = max(heatmap, key=lambda cell: cell.level)
        if busiest.level > 0:
            weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
            hour = busiest.slot * 2
            heatmap_peak = (
                f"peak {weekdays[busiest.weekday]}, {hour:02d}:00–{hour + 2:02d}:00"
            )

    # System health: database, every application container, queue backlog and
    # storage checks. Container probes run in parallel so one down service does
    # not slow the overview.
    health = [HealthRow(label="Database", value="Connected", tone="green")]
    health.append(HealthRow(label="Admin API", value="Connected", tone="green"))
    probes = [
        ("Content API", _service_probe_url("content-api")),
        ("User API", _service_probe_url("user-api")),
        ("Document API", _service_probe_url("document-api")),
    ]
    with ThreadPoolExecutor(max_workers=len(probes)) as pool:
        health.extend(pool.map(lambda item: _probe_container(*item), probes))
    queues = list(db.scalars(select(BackgroundQueue)))
    if queues:
        queued_jobs = sum(int(queue.queued_jobs) for queue in queues)
        failed_jobs = sum(int(queue.failed_jobs) for queue in queues)
        health.append(
            HealthRow(
                label="Background queues",
                value=f"{queued_jobs:,} queued · {failed_jobs} failed",
                tone="amber" if failed_jobs else "green",
            )
        )
    for service in db.scalars(select(ServiceHealth).order_by(ServiceHealth.service_name)):
        parts = [service.status.capitalize()]
        if service.latency_ms is not None:
            parts.append(f"{int(service.latency_ms)} ms")
        if service.uptime_percent is not None:
            parts.append(f"{float(service.uptime_percent):.2f}%")
        health.append(
            HealthRow(
                label=service.service_name,
                value=" · ".join(parts),
                tone={
                    "operational": "green",
                    "degraded": "amber",
                    "down": "red",
                    "maintenance": "amber",
                }.get(service.status, "plain"),
            )
        )
    for check in db.scalars(select(StorageHealthCheck).order_by(StorageHealthCheck.id)):
        health.append(
            HealthRow(
                label=check.label,
                value=check.status_value,
                tone={"ok": "green", "warning": "amber", "error": "red"}.get(
                    check.status_type, "plain"
                ),
            )
        )

    # Accounts needing attention, most severe reason first.
    reasons: dict[int, tuple[int, str, str]] = {}

    def note(user_id: int, priority: int, reason: str, action: str) -> None:
        current = reasons.get(user_id)
        if current is None or priority < current[0]:
            reasons[user_id] = (priority, reason, action)

    for user_id in db.scalars(
        select(User.id).where(User.status == "suspended", User.deleted_at.is_(None))
    ):
        note(int(user_id), 0, "Account suspended", "Review")

    for user_id in db.scalars(
        select(Subscription.user_id).where(Subscription.status == "past_due")
    ):
        note(int(user_id), 1, "Payment past due", "Review")

    failed_events = db.execute(
        select(AuditEvent.user_id, func.count())
        .where(
            AuditEvent.outcome == "failed",
            AuditEvent.user_id.is_not(None),
            AuditEvent.occurred_at >= now - timedelta(days=7),
        )
        .group_by(AuditEvent.user_id)
    ).all()
    for user_id, failures in failed_events:
        if int(failures) >= 3:
            note(int(user_id), 2, f"{int(failures)} failed sign-ins", "Suspend")

    for storage in db.scalars(
        select(UserStorage).where(UserStorage.storage_limit_bytes > 0)
    ):
        used_pct = storage.storage_used_bytes / storage.storage_limit_bytes * 100
        if used_pct >= 90:
            note(int(storage.user_id), 3, f"Storage {used_pct:.0f}% full", "Review")

    attention_users: list[AttentionUser] = []
    if reasons:
        users = {
            int(user.id): user
            for user in db.scalars(select(User).where(User.id.in_(reasons)))
        }
        storage_by_user = {
            int(storage.user_id): storage
            for storage in db.scalars(
                select(UserStorage).where(UserStorage.user_id.in_(reasons))
            )
        }
        plan_by_user = {
            int(user_id): plan_name
            for user_id, plan_name in db.execute(
                select(Subscription.user_id, Plan.name)
                .join(Plan, Plan.id == Subscription.plan_id)
                .where(
                    Subscription.user_id.in_(reasons),
                    Subscription.status.in_(("active", "trialing")),
                )
            ).all()
        }
        ranked = sorted(reasons.items(), key=lambda item: (item[1][0], item[0]))
        for user_id, (_priority, reason, action) in ranked[:6]:
            user = users.get(user_id)
            if user is None:
                continue
            storage = storage_by_user.get(user_id)
            attention_users.append(
                AttentionUser(
                    id=user_id,
                    name=user.name,
                    email=user.email,
                    initials=_initials(user.name),
                    plan=plan_by_user.get(user_id, "Free"),
                    storage_used_bytes=int(storage.storage_used_bytes) if storage else 0,
                    storage_limit_bytes=int(storage.storage_limit_bytes) if storage else 0,
                    document_count=int(storage.document_count) if storage else 0,
                    last_active_at=user.last_login_at,
                    reason=reason,
                    action=action,
                )
            )

    # Workspaces and normalized monthly revenue per billing plan.
    monthly_amount = case(
        (Subscription.billing_cycle == "yearly", Subscription.amount / 12),
        else_=Subscription.amount,
    )
    workspaces_by_plan = {
        int(plan_id): int(workspaces)
        for plan_id, workspaces in db.execute(
            select(
                Subscription.plan_id,
                func.count(func.distinct(Subscription.user_id)),
            )
            .where(Subscription.status.in_(("active", "trialing")))
            .group_by(Subscription.plan_id)
        ).all()
    }
    revenue_by_plan = {
        int(plan_id): float(revenue or 0)
        for plan_id, revenue in db.execute(
            select(
                Subscription.plan_id,
                func.coalesce(func.sum(monthly_amount), 0),
            )
            .where(Subscription.status.in_(("active", "trialing")))
            .group_by(Subscription.plan_id)
        ).all()
    }
    total_workspaces = sum(workspaces_by_plan.values())
    plans = [
        PlanUsage(
            key=plan.plan_key,
            name=plan.name,
            monthly_price=float(plan.monthly_price),
            workspaces=workspaces_by_plan.get(int(plan.id), 0),
            monthly_revenue=round(revenue_by_plan.get(int(plan.id), 0.0), 2),
            share_pct=round(
                workspaces_by_plan.get(int(plan.id), 0) / total_workspaces * 100, 1
            )
            if total_workspaces
            else 0.0,
        )
        for plan in db.scalars(select(Plan).order_by(Plan.sort_order, Plan.id))
    ]

    return PlatformOverview(
        kpis=PlatformKpis(
            total_users=total_users,
            users_this_month=users_this_month,
            active_users=active_users,
            active_users_delta_pct=_pct_delta(active_users, previous_active_users),
            documents=documents,
            documents_this_month=documents_this_month,
            ocr_success_rate=ocr_success_rate,
            ocr_scanned=ocr_scanned,
            monthly_revenue=round(monthly_revenue, 2),
            revenue_delta_pct=_pct_delta(monthly_revenue, previous_revenue),
            paid_workspaces=paid_workspaces,
        ),
        storage_history=storage_history,
        storage_used_bytes=storage_used_bytes,
        storage_capacity_bytes=storage_capacity_bytes,
        top_storage_users=top_storage_users,
        heatmap=heatmap,
        heatmap_peak=heatmap_peak,
        health=health,
        attention_users=attention_users,
        plans=plans,
        database="connected",
    )


# ---------------------------------------------------------------------------
# Pages and content blocks
# ---------------------------------------------------------------------------


@router.get("/pages", response_model=list[PageOut])
def list_pages(db: Session = Depends(get_db)) -> list[PageOut]:
    return build_admin_pages(db)


@router.get("/pages/{slug}", response_model=PageOut)
def get_page(slug: str, db: Session = Depends(get_db)) -> PageOut:
    page = db.scalar(select(SitePage).where(SitePage.slug == slug))
    if page is None:
        raise HTTPException(status_code=404, detail=f"Page '{slug}' was not found.")
    return build_admin_page(db, page)


@router.put("/pages/{slug}", response_model=PageOut)
def update_page(
    slug: str, payload: PageUpdate, db: Session = Depends(get_db)
) -> PageOut:
    page = db.scalar(select(SitePage).where(SitePage.slug == slug))
    if page is None:
        raise HTTPException(status_code=404, detail=f"Page '{slug}' was not found.")

    page.title = payload.title
    page.meta_title = payload.meta_title
    page.meta_description = payload.meta_description
    page.og_image_url = payload.og_image_url
    page.status = payload.status
    if payload.status == "published" and page.published_at is None:
        page.published_at = datetime.utcnow()

    _commit(db)
    db.refresh(page)
    return build_admin_page(db, page)


@router.put("/pages/{slug}/blocks/{section_key}", response_model=BlockOut)
def upsert_block(
    slug: str,
    section_key: str,
    payload: BlockUpsert,
    db: Session = Depends(get_db),
) -> BlockOut:
    page = db.scalar(select(SitePage).where(SitePage.slug == slug))
    if page is None:
        raise HTTPException(status_code=404, detail=f"Page '{slug}' was not found.")

    clean_key = section_key.strip()
    if not clean_key:
        raise HTTPException(status_code=422, detail="A section key is required.")

    block = db.scalar(
        select(SiteContentBlock).where(
            SiteContentBlock.page_slug == slug,
            SiteContentBlock.section_key == clean_key,
            SiteContentBlock.locale == payload.locale,
        )
    )
    if block is None:
        block = SiteContentBlock(
            page_slug=slug,
            section_key=clean_key,
            locale=payload.locale,
        )
        db.add(block)

    block.content = payload.content
    block.sort_order = payload.sort_order
    block.is_active = payload.is_active

    _commit(db)
    db.refresh(block)
    return BlockOut.model_validate(block)


@router.delete(
    "/pages/{slug}/blocks/{section_key}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_block(
    slug: str,
    section_key: str,
    locale: str = "en",
    db: Session = Depends(get_db),
) -> Response:
    block = db.scalar(
        select(SiteContentBlock).where(
            SiteContentBlock.page_slug == slug,
            SiteContentBlock.section_key == section_key,
            SiteContentBlock.locale == locale,
        )
    )
    if block is None:
        raise HTTPException(status_code=404, detail="Content block was not found.")
    db.delete(block)
    _commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Landing features
# ---------------------------------------------------------------------------


@router.get("/features", response_model=list[FeatureOut])
def list_features(db: Session = Depends(get_db)) -> list[FeatureOut]:
    return load_features(db, active_only=False)


@router.post("/features", response_model=FeatureOut, status_code=201)
def create_feature(
    payload: FeatureIn, db: Session = Depends(get_db)
) -> FeatureOut:
    item = LandingFeature(**payload.model_dump())
    db.add(item)
    _commit(db)
    db.refresh(item)
    return FeatureOut.model_validate(item)


@router.put("/features/{item_id}", response_model=FeatureOut)
def update_feature(
    item_id: int, payload: FeatureIn, db: Session = Depends(get_db)
) -> FeatureOut:
    item = _get_or_404(db, LandingFeature, item_id, "Feature")
    _apply(item, payload)
    _commit(db)
    db.refresh(item)
    return FeatureOut.model_validate(item)


@router.delete("/features/{item_id}", status_code=204)
def delete_feature(item_id: int, db: Session = Depends(get_db)) -> Response:
    item = _get_or_404(db, LandingFeature, item_id, "Feature")
    db.delete(item)
    _commit(db)
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# FAQs
# ---------------------------------------------------------------------------


@router.get("/faqs", response_model=list[FaqOut])
def list_faqs(db: Session = Depends(get_db)) -> list[FaqOut]:
    return load_faqs(db, active_only=False)


@router.post("/faqs", response_model=FaqOut, status_code=201)
def create_faq(payload: FaqIn, db: Session = Depends(get_db)) -> FaqOut:
    item = LandingFaq(**payload.model_dump())
    db.add(item)
    _commit(db)
    db.refresh(item)
    return FaqOut.model_validate(item)


@router.put("/faqs/{item_id}", response_model=FaqOut)
def update_faq(
    item_id: int, payload: FaqIn, db: Session = Depends(get_db)
) -> FaqOut:
    item = _get_or_404(db, LandingFaq, item_id, "FAQ")
    _apply(item, payload)
    _commit(db)
    db.refresh(item)
    return FaqOut.model_validate(item)


@router.delete("/faqs/{item_id}", status_code=204)
def delete_faq(item_id: int, db: Session = Depends(get_db)) -> Response:
    item = _get_or_404(db, LandingFaq, item_id, "FAQ")
    db.delete(item)
    _commit(db)
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Public plans
# ---------------------------------------------------------------------------


@router.get("/plans", response_model=list[PlanOut])
def list_plans(db: Session = Depends(get_db)) -> list[PlanOut]:
    return load_plans(db, active_only=False)


@router.post("/plans", response_model=PlanOut, status_code=201)
def create_plan(
    payload: PlanIn,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> PlanOut:
    existing = db.scalar(
        select(Plan).where(Plan.plan_key == payload.plan_key)
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="That plan key already exists.")
    item = Plan(**payload.model_dump())
    db.add(item)
    _commit(db)
    db.refresh(item)
    log_audit(
        db,
        actor_id=int(context.user.id) if context.user else None,
        action="admin.plan_created",
        ip=client_ip(request),
        ua=user_agent(request),
        target_type="plan",
        target_id=str(item.id),
        target_label=item.plan_key,
        commit=True,
    )
    return PlanOut.model_validate(item)


@router.put("/plans/{item_id}", response_model=PlanOut)
def update_plan(
    item_id: int,
    payload: PlanIn,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> PlanOut:
    item = _get_or_404(db, Plan, item_id, "Plan")
    existing = db.scalar(
        select(Plan).where(
            Plan.plan_key == payload.plan_key,
            Plan.id != item_id,
        )
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="That plan key already exists.")
    _apply(item, payload)
    _commit(db)
    db.refresh(item)
    log_audit(
        db,
        actor_id=int(context.user.id) if context.user else None,
        action="admin.plan_updated",
        ip=client_ip(request),
        ua=user_agent(request),
        target_type="plan",
        target_id=str(item.id),
        target_label=item.plan_key,
        commit=True,
    )
    return PlanOut.model_validate(item)


@router.delete("/plans/{item_id}", status_code=204)
def delete_plan(
    item_id: int,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> Response:
    item = _get_or_404(db, Plan, item_id, "Plan")
    plan_key = item.plan_key
    db.delete(item)
    _commit(db)
    log_audit(
        db,
        actor_id=int(context.user.id) if context.user else None,
        action="admin.plan_deleted",
        ip=client_ip(request),
        ua=user_agent(request),
        target_type="plan",
        target_id=str(item_id),
        target_label=plan_key,
        commit=True,
    )
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Navigation
# ---------------------------------------------------------------------------


@router.get("/navigation", response_model=list[NavOut])
def list_navigation(db: Session = Depends(get_db)) -> list[NavOut]:
    grouped = load_navigation(db, active_only=False)
    return [item for items in grouped.values() for item in items]


@router.post("/navigation", response_model=NavOut, status_code=201)
def create_navigation(payload: NavIn, db: Session = Depends(get_db)) -> NavOut:
    item = SiteNavigation(**payload.model_dump())
    db.add(item)
    _commit(db)
    db.refresh(item)
    return NavOut.model_validate(item)


@router.put("/navigation/{item_id}", response_model=NavOut)
def update_navigation(
    item_id: int, payload: NavIn, db: Session = Depends(get_db)
) -> NavOut:
    item = _get_or_404(db, SiteNavigation, item_id, "Navigation item")
    _apply(item, payload)
    _commit(db)
    db.refresh(item)
    return NavOut.model_validate(item)


@router.delete("/navigation/{item_id}", status_code=204)
def delete_navigation(item_id: int, db: Session = Depends(get_db)) -> Response:
    item = _get_or_404(db, SiteNavigation, item_id, "Navigation item")
    db.delete(item)
    _commit(db)
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Read-only reference data
# ---------------------------------------------------------------------------


@router.get("/categories", response_model=list[CategoryOut])
def list_categories(db: Session = Depends(get_db)) -> list[CategoryOut]:
    return load_categories(db, active_only=False)
