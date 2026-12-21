"""Admin authentication and section authorization.

The admin console signs in with an account from the dedicated ``admin_users``
table that has an administrator role. Administrator accounts are separate from
client accounts in ``users``: they have their own sessions, password setup
tokens and recovery flow. The legacy ADMIN_API_KEY remains a break-glass
credential for internal automation, but the browser console always uses a real
admin login.
"""

from __future__ import annotations

import ipaddress
import secrets
from dataclasses import dataclass
from datetime import timedelta

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from shared.audit import client_ip, log_audit, user_agent
from shared.config import settings
from shared.database import get_db
from shared.models import (
    AdminPasswordResetToken,
    AdminRole,
    AdminRoleAssignment,
    AdminRolePermission,
    AdminSession,
    AdminUser,
    LoginAttempt,
)
from shared.ratelimit import hit_all
from shared.schemas import (
    AdminAcceptInviteIn,
    AdminLoginIn,
    AdminLoginOut,
    AdminPasswordChangeIn,
    AdminProfileOut,
    AdminRoleOut,
)
from shared.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    hash_token,
    password_policy_errors,
    session_expiry,
    utcnow,
    verify_password,
)

from .permissions import PERMISSION_KEYS

router = APIRouter(prefix="/api/admin/auth", tags=["admin-auth"])


@dataclass
class AdminContext:
    user: AdminUser | None
    session: AdminSession | None
    role: AdminRole | None
    permissions: frozenset[str]
    via_api_key: bool = False


def _client_ip(request: Request) -> str | None:
    return client_ip(request)


def _is_internal_ip(value: str | None) -> bool:
    """Break-glass keys are only accepted from the host or a private network."""

    if not value:
        return False
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        return False
    return address.is_loopback or address.is_private


def _login_locked(db: Session, email: str) -> bool:
    window_start = utcnow() - timedelta(minutes=settings.login_lockout_minutes)
    failures = db.scalar(
        select(func.count(LoginAttempt.id)).where(
            LoginAttempt.email == email,
            LoginAttempt.succeeded.is_(False),
            LoginAttempt.attempted_at >= window_start,
        )
    )
    return int(failures or 0) >= settings.max_login_attempts


def _audit(
    db: Session,
    action: str,
    outcome: str,
    user_id: int | None,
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


def _role_permissions(db: Session, role: AdminRole | None) -> frozenset[str]:
    if role is None:
        return frozenset()
    if role.name == "Super Admin":
        return frozenset(PERMISSION_KEYS)
    return frozenset(
        str(key)
        for key in db.scalars(
            select(AdminRolePermission.permission_key).where(
                AdminRolePermission.role_id == role.id,
                AdminRolePermission.is_allowed.is_(True),
            )
        )
    )


def _admin_identity(db: Session, user: AdminUser, session: AdminSession | None = None) -> AdminContext:
    assignment, role = db.execute(
        select(AdminRoleAssignment, AdminRole)
        .join(AdminRole, AdminRole.id == AdminRoleAssignment.role_id)
        .where(AdminRoleAssignment.admin_user_id == user.id)
    ).first() or (None, None)
    if assignment is None or role is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account does not have admin console access.",
        )
    return AdminContext(
        user=user,
        session=session,
        role=role,
        permissions=_role_permissions(db, role),
    )


def get_admin_context(
    request: Request,
    authorization: str | None = Header(default=None),
    x_admin_key: str | None = Header(default=None, alias="X-Admin-Key"),
    db: Session = Depends(get_db),
) -> AdminContext:
    supplied = None
    if authorization:
        scheme, _, value = authorization.partition(" ")
        if scheme.lower() == "bearer":
            supplied = value.strip()
    supplied = supplied or x_admin_key

    if not supplied:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Admin sign-in required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Break-glass access for internal scripts. Browser sessions never use this.
    if x_admin_key and not authorization:
        if not _is_internal_ip(_client_ip(request)):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="The admin API key is only accepted from an internal address.",
            )
        if not settings.admin_break_glass_enabled:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="The admin API key is disabled until a strong ADMIN_API_KEY is configured.",
            )
        if secrets.compare_digest(
            x_admin_key.encode("utf-8"), settings.admin_api_key.encode("utf-8")
        ):
            return AdminContext(
                user=None,
                session=None,
                role=None,
                permissions=frozenset(PERMISSION_KEYS),
                via_api_key=True,
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid admin key.",
        )

    payload = decode_access_token(supplied)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your admin session has expired. Sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    session_row = db.scalar(
        select(AdminSession).where(
            AdminSession.id == int(payload.get("sid", 0)),
            AdminSession.session_token_hash == hash_token(supplied),
        )
    )
    if (
        session_row is None
        or session_row.revoked_at is not None
        or (session_row.expires_at and session_row.expires_at < utcnow())
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This admin session is no longer valid. Sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = db.scalar(
        select(AdminUser).where(
            AdminUser.id == int(payload["sub"]),
            AdminUser.deleted_at.is_(None),
        )
    )
    if user is None or user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This administrator account is not active.",
        )

    session_row.last_seen_at = utcnow()
    db.commit()
    return _admin_identity(db, user, session_row)


def require_permission(permission: str | tuple[str, ...]):
    required = (permission,) if isinstance(permission, str) else permission

    def dependency(context: AdminContext = Depends(get_admin_context)) -> AdminContext:
        if not any(key in context.permissions for key in required):
            label = " or ".join(f"'{key}'" for key in required)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Your role does not include the {label} permission.",
            )
        return context

    return dependency


def _profile(db: Session, context: AdminContext) -> AdminProfileOut:
    role = context.role
    user = context.user
    return AdminProfileOut(
        id=int(user.id) if user else 0,
        name=user.name if user else "Internal automation",
        email=user.email if user else "api-key",
        role=AdminRoleOut(
            id=int(role.id) if role else 0,
            name=role.name if role else "Super Admin",
        ),
        permissions=sorted(context.permissions),
        is_super_admin=context.via_api_key or (role is not None and role.name == "Super Admin"),
    )


@router.post("/login", response_model=AdminLoginOut)
def login(
    payload: AdminLoginIn,
    request: Request,
    db: Session = Depends(get_db),
) -> AdminLoginOut:
    email = payload.email.strip().lower()
    if not hit_all(
        [
            (f"admin-login:ip:{_client_ip(request)}", 20, 600),
            (f"admin-login:email:{email}", 10, 600),
        ]
    ):
        _audit(db, "admin.login", "denied", None, request=request)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many sign-in attempts. Try again in a few minutes.",
            headers={"Retry-After": "600"},
        )
    if _login_locked(db, email):
        _audit(db, "admin.login", "denied", None, request=request)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed sign-in attempts. Try again later.",
        )
    user = db.scalar(
        select(AdminUser).where(
            AdminUser.email == email,
            AdminUser.deleted_at.is_(None),
        )
    )
    if (
        user is None
        or user.status != "active"
        or not verify_password(payload.password, user.password_hash)
    ):
        db.add(
            LoginAttempt(
                email=email,
                ip_address=_client_ip(request),
                succeeded=False,
                attempted_at=utcnow(),
            )
        )
        _audit(db, "admin.login", "failed", int(user.id) if user else None, request=request)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid administrator email or password.",
        )

    try:
        context = _admin_identity(db, user)
    except HTTPException:
        _audit(db, "admin.login", "denied", int(user.id), request=request)
        db.commit()
        raise

    if context.permissions.isdisjoint(PERMISSION_KEYS):
        _audit(db, "admin.login", "denied", int(user.id), request=request)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This role has no admin console permissions.",
        )

    now = utcnow()
    token = create_access_token(int(user.id), 0)
    # create_access_token needs a real session id in its payload, so create the
    # row first with a unique placeholder hash and then replace the token/hash.
    session_row = AdminSession(
        admin_user_id=int(user.id),
        session_token_hash=hash_token(f"{token}:{secrets.token_hex(8)}"),
        device_name="Admin console",
        browser=request.headers.get("user-agent", "")[:100] or None,
        platform="web",
        ip_address=_client_ip(request),
        expires_at=session_expiry(),
        created_at=now,
        last_seen_at=now,
    )
    db.add(session_row)
    db.flush()
    token = create_access_token(int(user.id), int(session_row.id))
    session_row.session_token_hash = hash_token(token)

    user.last_login_at = now
    user.last_login_ip = _client_ip(request)
    user.updated_at = now
    db.execute(
        delete(LoginAttempt).where(
            LoginAttempt.email == email, LoginAttempt.succeeded.is_(False)
        )
    )
    db.add(
        LoginAttempt(
            email=email,
            ip_address=_client_ip(request),
            succeeded=True,
            attempted_at=now,
        )
    )
    _audit(db, "admin.login", "success", int(user.id), request=request)
    db.commit()
    db.refresh(session_row)

    return AdminLoginOut(
        access_token=token,
        expires_at=session_row.expires_at,
        admin=_profile(db, context),
    )


@router.post("/accept-invite")
def accept_invite(
    payload: AdminAcceptInviteIn,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Set the first password for an invited administrator and activate it."""

    problems = password_policy_errors(payload.password)
    if problems:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=" ".join(problems)
        )

    invalid = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="This invitation link is invalid or has expired. Ask an administrator for a new invite.",
    )
    record = db.scalar(
        select(AdminPasswordResetToken).where(
            AdminPasswordResetToken.token_hash == hash_token(payload.token)
        )
    )
    if record is None or record.used_at is not None or record.expires_at < utcnow():
        raise invalid

    user = db.scalar(
        select(AdminUser).where(
            AdminUser.id == record.admin_user_id, AdminUser.deleted_at.is_(None)
        )
    )
    if user is None or user.status != "pending":
        raise invalid

    now = utcnow()
    user.password_hash = hash_password(payload.password)
    user.password_changed_at = now
    user.status = "active"
    user.email_verified_at = user.email_verified_at or now
    user.updated_at = now
    record.used_at = now
    _audit(
        db,
        "admin.invite_accepted",
        "success",
        int(user.id),
        request=request,
        target_type="admin_user",
        target_id=str(user.public_id) if user.public_id else int(user.id),
        target_label=user.name,
    )
    db.commit()
    return {"ok": True}


@router.get("/me", response_model=AdminProfileOut)
def me(context: AdminContext = Depends(get_admin_context), db: Session = Depends(get_db)) -> AdminProfileOut:
    return _profile(db, context)


@router.post("/logout")
def logout(
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    if context.session is not None:
        context.session.revoked_at = utcnow()
        _audit(db, "admin.logout", "success", int(context.user.id) if context.user else None, request=request)
        db.commit()
    return {"ok": True}


@router.post("/password")
def change_password(
    payload: AdminPasswordChangeIn,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    if context.user is None:
        raise HTTPException(status_code=400, detail="API-key sessions cannot change a password.")
    if not verify_password(payload.current_password, context.user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    errors = password_policy_errors(payload.new_password)
    if errors:
        raise HTTPException(status_code=422, detail=" ".join(errors))
    context.user.password_hash = hash_password(payload.new_password)
    context.user.password_changed_at = utcnow()
    context.user.updated_at = utcnow()
    _audit(db, "admin.password_changed", "success", int(context.user.id), request=request)
    db.commit()
    return {"ok": True}
