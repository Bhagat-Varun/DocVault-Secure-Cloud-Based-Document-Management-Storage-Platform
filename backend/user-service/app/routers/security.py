"""Backend for the Security page.

Everything here is scoped to the signed-in user:

* account security preferences live in `user_security_settings`;
* two-factor is the existing `users.two_factor_enabled` flag and is used by
  the login flow to decide whether an email code is required;
* sessions are the revocable rows already used by the account endpoints;
* audit events are read-only and are never deleted by this service.
"""

from __future__ import annotations

import csv
import io
from datetime import date, datetime, time, timedelta
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from ..auth_schemas import (
    AuditEventOut,
    AuditPageOut,
    SecurityOverviewOut,
    SecuritySettingsUpdateIn,
)
from shared.audit import client_ip, log_audit, user_agent
from shared.database import get_db
from shared.models import (
    AuditEvent,
    AuthOtp,
    Session as UserSession,
    UserSecuritySettings,
)
from shared.security import AuthContext, get_auth_context, utcnow

router = APIRouter(prefix="/api/security", tags=["security"])

_DEFAULT_AUTO_SIGNOUT_MINUTES = 30
_DEFAULT_TRASH_RETENTION_DAYS = 30
_DEFAULT_VERSION_RETENTION_MONTHS = 12

_AUDIT_LABELS = {
    "auth.register": "Account created",
    "auth.login": "Signed in",
    "auth.login_failed": "Failed sign-in",
    "auth.login_unverified": "Sign-in blocked · email not verified",
    "auth.login_otp_sent": "Two-factor code sent",
    "auth.logout": "Signed out",
    "auth.verify_otp": "Two-factor code verified",
    "auth.otp_failed": "Incorrect two-factor code",
    "auth.password_reset_requested": "Password reset requested",
    "auth.password_reset": "Password reset",
    "auth.change_password": "Password changed",
    "auth.change_password_failed": "Password change failed",
    "security.two_factor_enabled": "Two-factor enabled",
    "security.two_factor_disabled": "Two-factor disabled",
    "security.settings_updated": "Security settings updated",
    "security.audit_exported": "Audit log exported",
    "session.revoked": "Session signed out",
    "session.revoked_others": "Other sessions signed out",
}

_AUDIT_CATEGORIES = {
    "all": None,
    "signins": (
        "auth.login",
        "auth.logout",
        "auth.login_otp_sent",
        "auth.verify_otp",
        "auth.otp",
        "auth.resend",
    ),
    "shares": ("share.", "document.share", "team.share"),
    "downloads": ("download", "document.download"),
    "deletions": ("delete", "purge", "trash", "document.delete", "document.trash"),
}


def _audit(
    db: Session,
    *,
    user_id: int,
    action: str,
    outcome: str = "success",
    request: Request | None = None,
    target_type: str | None = None,
    target_id: str | int | None = None,
    target_label: str | None = None,
    metadata: dict | None = None,
) -> None:
    log_audit(
        db,
        actor_id=user_id,
        action=action,
        status=outcome,
        ip=client_ip(request) if request is not None else None,
        ua=user_agent(request) if request is not None else None,
        target_type=target_type,
        target_id=target_id,
        target_label=target_label,
        metadata=metadata,
    )


def _settings_row(db: Session, user_id: int) -> UserSecuritySettings:
    row = db.get(UserSecuritySettings, user_id)
    if row is None:
        row = UserSecuritySettings(
            user_id=user_id,
            require_2fa_for_shares=False,
            block_new_device_downloads=True,
            auto_signout_minutes=_DEFAULT_AUTO_SIGNOUT_MINUTES,
            trash_retention_days=_DEFAULT_TRASH_RETENTION_DAYS,
            version_retention_months=_DEFAULT_VERSION_RETENTION_MONTHS,
            last_audit_export_count=0,
            updated_at=utcnow(),
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _overview(db: Session, context: AuthContext) -> SecurityOverviewOut:
    user_id = int(context.user.id)
    row = _settings_row(db, user_id)
    session_count = db.scalar(
        select(func.count())
        .select_from(UserSession)
        .where(
            UserSession.user_id == user_id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > utcnow(),
        )
    )
    # Every document is encrypted in the document service with AES-256-GCM
    # before it is written to storage. Report the cipher that is actually used
    # instead of the onboarding label.
    return SecurityOverviewOut(
        two_factor_enabled=bool(context.user.two_factor_enabled),
        encryption_mode="AES-256-GCM",
        active_sessions=int(session_count or 0),
        require_2fa_for_shares=bool(row.require_2fa_for_shares),
        block_new_device_downloads=bool(row.block_new_device_downloads),
        auto_signout_minutes=int(row.auto_signout_minutes),
        trash_retention_days=int(row.trash_retention_days),
        version_retention_months=int(row.version_retention_months),
        last_audit_export_at=row.last_audit_export_at,
        last_audit_export_count=int(row.last_audit_export_count or 0),
        updated_at=row.updated_at,
    )


@router.get("/overview", response_model=SecurityOverviewOut)
def overview(
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> SecurityOverviewOut:
    return _overview(db, context)


@router.patch("/settings", response_model=SecurityOverviewOut)
def update_settings(
    payload: SecuritySettingsUpdateIn,
    request: Request,
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> SecurityOverviewOut:
    user_id = int(context.user.id)
    changes = payload.model_dump(exclude_unset=True)
    row = _settings_row(db, user_id)
    user = context.user

    if "two_factor_enabled" in changes and changes["two_factor_enabled"] is not None:
        enabled = bool(changes["two_factor_enabled"])
        if enabled != bool(user.two_factor_enabled):
            user.two_factor_enabled = enabled
            user.updated_at = utcnow()
            _audit(
                db,
                user_id=user_id,
                action="security.two_factor_enabled" if enabled else "security.two_factor_disabled",
                request=request,
                target_type="user",
                target_id=str(user.public_id),
                target_label=user.name,
            )
            if not enabled:
                # A code issued for the old setting must not be usable later.
                db.execute(
                    delete(AuthOtp).where(
                        AuthOtp.email == user.email,
                        AuthOtp.purpose == "login",
                        AuthOtp.consumed_at.is_(None),
                    )
                )

    for field in (
        "require_2fa_for_shares",
        "block_new_device_downloads",
        "auto_signout_minutes",
        "trash_retention_days",
        "version_retention_months",
    ):
        if field in changes and changes[field] is not None:
            setattr(row, field, changes[field])

    row.updated_at = utcnow()
    _audit(
        db,
        user_id=user_id,
        action="security.settings_updated",
        request=request,
        target_type="user",
        target_id=str(user.public_id),
        target_label=user.name,
        metadata={"fields": sorted(changes)},
    )
    db.commit()
    db.refresh(user)
    return _overview(db, context)


def _audit_conditions(
    user_id: int,
    category: str,
    from_date: date | None,
    to_date: date | None,
) -> list:
    conditions = [AuditEvent.user_id == user_id]
    prefixes = _AUDIT_CATEGORIES.get(category)
    if prefixes is None and category != "all":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Unknown audit category.",
        )
    if prefixes:
        conditions.append(or_(*(AuditEvent.action.like(f"{prefix}%") for prefix in prefixes)))
    if from_date is not None:
        conditions.append(AuditEvent.occurred_at >= datetime.combine(from_date, time.min))
    if to_date is not None:
        conditions.append(
            AuditEvent.occurred_at < datetime.combine(to_date + timedelta(days=1), time.min)
        )
    if from_date is not None and to_date is not None and from_date > to_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The start date must be on or before the end date.",
        )
    return conditions


def _audit_label(action: str) -> str:
    if action in _AUDIT_LABELS:
        return _AUDIT_LABELS[action]
    readable = action.replace(".", " · ").replace("_", " ").strip()
    return readable[:1].upper() + readable[1:]


def _audit_events(
    db: Session,
    *,
    user_id: int,
    category: str,
    from_date: date | None,
    to_date: date | None,
    limit: int,
    offset: int,
) -> tuple[list[AuditEvent], int]:
    conditions = _audit_conditions(user_id, category, from_date, to_date)
    total = db.scalar(
        select(func.count()).select_from(AuditEvent).where(*conditions)
    )
    rows = db.scalars(
        select(AuditEvent)
        .where(*conditions)
        .order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return list(rows), int(total or 0)


@router.get("/audit", response_model=AuditPageOut)
def audit_log(
    category: str = Query(default="all", max_length=20),
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> AuditPageOut:
    rows, total = _audit_events(
        db,
        user_id=int(context.user.id),
        category=category,
        from_date=from_date,
        to_date=to_date,
        limit=limit,
        offset=offset,
    )
    return AuditPageOut(
        events=[
            AuditEventOut(
                id=int(row.id),
                action=row.action,
                label=_audit_label(row.action),
                outcome=row.outcome,
                occurred_at=row.occurred_at,
            )
            for row in rows
        ],
        total=total,
    )


@router.get("/audit/export")
def export_audit_log(
    request: Request,
    category: str = Query(default="all", max_length=20),
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> Response:
    user_id = int(context.user.id)
    rows, total = _audit_events(
        db,
        user_id=user_id,
        category=category,
        from_date=from_date,
        to_date=to_date,
        limit=500_000,
        offset=0,
    )

    buffer = io.StringIO()
    buffer.write("\ufeff")
    writer = csv.writer(buffer)
    writer.writerow(["Time", "Action", "Event", "Outcome"])
    for row in rows:
        writer.writerow(
            [
                row.occurred_at.isoformat(sep=" ", timespec="seconds") if row.occurred_at else "",
                row.action,
                _audit_label(row.action),
                row.outcome,
            ]
        )

    settings_row = _settings_row(db, user_id)
    settings_row.last_audit_export_at = utcnow()
    settings_row.last_audit_export_count = total
    settings_row.updated_at = utcnow()
    _audit(
        db,
        user_id=user_id,
        action="security.audit_exported",
        request=request,
        target_type="audit",
        metadata={"count": total},
    )
    db.commit()

    label = f"docvault-audit-{utcnow().strftime('%Y%m%d')}.csv"
    return Response(
        content=buffer.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f"attachment; filename={label}; filename*=UTF-8''{quote(label)}",
            "X-Event-Count": str(total),
            "Cache-Control": "no-store",
        },
    )
