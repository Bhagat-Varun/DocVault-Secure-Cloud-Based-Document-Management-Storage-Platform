"""Admin access API: platform administrator roles backed by MySQL."""

from __future__ import annotations

import csv
import io
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.audit import client_ip, log_audit, user_agent
from shared.database import get_db
from shared.models import (
    AdminRole,
    AdminRoleAssignment,
    AdminRolePermission,
    AdminUser,
)
from shared.schemas import (
    AccessAdminOut,
    AccessCandidateOut,
    AccessPermissionOut,
    AccessRoleOut,
    AccessSummaryOut,
    AdminAccessOut,
    AdminAssignIn,
    AdminRoleCreateIn,
    AdminRolePermissionIn,
    AdminRoleUpdateIn,
)
from ..auth import AdminContext, get_admin_context, require_permission
from ..permissions import PERMISSION_CATALOG, PERMISSION_KEYS

router = APIRouter(
    prefix="/api/admin/access",
    tags=["admin-access"],
    dependencies=[Depends(require_permission("access.manage"))],
)

SUPER_ROLE_NAME = "Super Admin"


def _audit(db: Session, action: str, context: AdminContext, request: Request | None = None) -> None:
    log_audit(
        db,
        actor_id=int(context.user.id) if context.user else None,
        action=action,
        ip=client_ip(request) if request is not None else None,
        ua=user_agent(request) if request is not None else None,
    )


def _active_user(db: Session, user_id: int) -> AdminUser:
    user = db.scalar(
        select(AdminUser).where(AdminUser.id == user_id, AdminUser.deleted_at.is_(None))
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Account {user_id} was not found.",
        )
    return user


def _role_or_404(db: Session, role_id: int) -> AdminRole:
    role = db.get(AdminRole, role_id)
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Role {role_id} was not found.",
        )
    return role


def _assignment_for(db: Session, user_id: int) -> AdminRoleAssignment | None:
    return db.scalar(
        select(AdminRoleAssignment).where(
            AdminRoleAssignment.admin_user_id == user_id
        )
    )


def _super_role_id(db: Session) -> int | None:
    return db.scalar(select(AdminRole.id).where(AdminRole.name == SUPER_ROLE_NAME))


def _guard_last_super_admin(db: Session, user_id: int) -> None:
    """Refuse changes that would leave the platform without a Super Admin."""

    super_role_id = _super_role_id(db)
    if super_role_id is None:
        return
    current_role_id = db.scalar(
        select(AdminRoleAssignment.role_id).where(
            AdminRoleAssignment.admin_user_id == user_id
        )
    )
    if current_role_id != super_role_id:
        return
    remaining = int(
        db.scalar(
            select(func.count())
            .select_from(AdminRoleAssignment)
            .where(
                AdminRoleAssignment.role_id == super_role_id,
                AdminRoleAssignment.admin_user_id != user_id,
            )
        )
        or 0
    )
    if remaining == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="At least one Super Admin must keep full access.",
        )


def _access_payload(db: Session) -> AdminAccessOut:
    rows = db.execute(
        select(AdminUser, AdminRole)
        .join(AdminRoleAssignment, AdminRoleAssignment.admin_user_id == AdminUser.id)
        .join(AdminRole, AdminRole.id == AdminRoleAssignment.role_id)
        .where(AdminUser.deleted_at.is_(None))
        .order_by(AdminRole.id.asc(), AdminUser.name.asc(), AdminUser.id.asc())
    ).all()

    admins = [
        AccessAdminOut(
            id=int(user.id),
            name=user.name,
            email=user.email,
            status=user.status,
            role_id=int(role.id),
            role_name=role.name,
            two_factor_enabled=bool(user.two_factor_enabled),
            last_login_at=user.last_login_at,
            created_at=user.created_at,
        )
        for user, role in rows
    ]

    role_counts = {
        int(role_id): int(count)
        for role_id, count in db.execute(
            select(AdminRoleAssignment.role_id, func.count()).group_by(
                AdminRoleAssignment.role_id
            )
        ).all()
    }
    permissions: dict[int, list[str]] = {}
    for role_id, permission_key in db.execute(
        select(AdminRolePermission.role_id, AdminRolePermission.permission_key)
        .where(AdminRolePermission.is_allowed.is_(True))
        .order_by(AdminRolePermission.permission_key.asc())
    ).all():
        permissions.setdefault(int(role_id), []).append(str(permission_key))

    roles = [
        AccessRoleOut(
            id=int(role.id),
            name=role.name,
            description=role.description,
            is_system=bool(role.is_system),
            admin_count=role_counts.get(int(role.id), 0),
            permissions=permissions.get(int(role.id), []),
        )
        for role in db.scalars(select(AdminRole).order_by(AdminRole.id.asc()))
    ]
    super_role = next((role for role in roles if role.name == SUPER_ROLE_NAME), None)

    candidates = [
        AccessCandidateOut(
            id=int(user.id),
            name=user.name,
            email=user.email,
            status=user.status,
        )
        for user in db.scalars(
            select(AdminUser)
            .where(
                AdminUser.deleted_at.is_(None),
                AdminUser.status.in_(("active", "pending")),
                AdminUser.id.not_in(select(AdminRoleAssignment.admin_user_id)),
            )
            .order_by(AdminUser.name.asc(), AdminUser.id.asc())
            .limit(100)
        )
    ]

    super_count = super_role.admin_count if super_role else 0
    mfa_enabled = sum(1 for admin in admins if admin.two_factor_enabled)
    mfa_coverage = round(mfa_enabled / len(admins) * 100, 1) if admins else 0.0

    return AdminAccessOut(
        admins=admins,
        roles=roles,
        permissions=[
            AccessPermissionOut(key=key, label=label, description=description)
            for key, label, description in PERMISSION_CATALOG
        ],
        candidates=candidates,
        summary=AccessSummaryOut(
            administrators=len(admins),
            super_admins=super_count,
            mfa_coverage=mfa_coverage,
            roles=len(roles),
        ),
    )


@router.get("", response_model=AdminAccessOut)
def list_access(db: Session = Depends(get_db)) -> AdminAccessOut:
    return _access_payload(db)


@router.get("/export")
def export_access(db: Session = Depends(get_db)) -> Response:
    payload = _access_payload(db)
    labels = {item.key: item.label for item in payload.permissions}

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "Name",
            "Email",
            "Role",
            "Permissions",
            "MFA",
            "Status",
            "Last login",
            "Added",
        ]
    )
    for admin in payload.admins:
        role = next((item for item in payload.roles if item.id == admin.role_id), None)
        writer.writerow(
            [
                admin.name,
                admin.email,
                admin.role_name or "",
                "; ".join(labels.get(key, key) for key in (role.permissions if role else [])),
                "enabled" if admin.two_factor_enabled else "off",
                admin.status,
                admin.last_login_at.isoformat() if admin.last_login_at else "",
                admin.created_at.isoformat() if admin.created_at else "",
            ]
        )

    filename = f"docvault-access-{datetime.utcnow().strftime('%Y%m%d-%H%M')}.csv"
    return Response(
        content=buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/roles", response_model=AdminAccessOut, status_code=status.HTTP_201_CREATED)
def create_role(
    payload: AdminRoleCreateIn,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> AdminAccessOut:
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="A role name is required.")
    unknown = sorted(set(payload.permissions) - set(PERMISSION_KEYS))
    if unknown:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown permission keys: {', '.join(unknown)}.",
        )
    role = AdminRole(
        name=name,
        description=(payload.description or "").strip() or None,
        is_system=False,
    )
    db.add(role)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="A role with that name already exists.") from exc
    for permission in dict.fromkeys(payload.permissions):
        db.add(
            AdminRolePermission(
                role_id=role.id, permission_key=permission, is_allowed=True
            )
        )
    _audit(db, "admin.role_created", context, request=request)
    db.commit()
    return _access_payload(db)


@router.put("/roles/{role_id}/permissions", response_model=AdminAccessOut)
def update_role_permissions(
    role_id: int,
    payload: AdminRolePermissionIn,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> AdminAccessOut:
    role = _role_or_404(db, role_id)
    if role.name == SUPER_ROLE_NAME:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The Super Admin role always keeps every permission.",
        )
    unknown = sorted(set(payload.permissions) - set(PERMISSION_KEYS))
    if unknown:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown permission keys: {', '.join(unknown)}.",
        )
    db.execute(
        delete(AdminRolePermission).where(AdminRolePermission.role_id == role.id)
    )
    for permission in dict.fromkeys(payload.permissions):
        db.add(
            AdminRolePermission(
                role_id=role.id, permission_key=permission, is_allowed=True
            )
        )
    _audit(db, "admin.role_permissions_updated", context, request=request)
    db.commit()
    return _access_payload(db)


@router.post("", response_model=AdminAccessOut, status_code=status.HTTP_201_CREATED)
def assign_admin(
    payload: AdminAssignIn,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> AdminAccessOut:
    user = _active_user(db, payload.user_id)
    role = _role_or_404(db, payload.role_id)
    if user.status == "suspended":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Suspended accounts cannot be made administrators.",
        )
    if _assignment_for(db, payload.user_id) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{user.email} is already an administrator.",
        )

    db.add(AdminRoleAssignment(admin_user_id=int(user.id), role_id=int(role.id)))
    _audit(db, "admin.access_assigned", context, request=request)
    db.commit()
    return _access_payload(db)


@router.patch("/{user_id}", response_model=AdminAccessOut)
def update_admin_role(
    user_id: int,
    payload: AdminRoleUpdateIn,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> AdminAccessOut:
    _active_user(db, user_id)
    assignment = _assignment_for(db, user_id)
    if assignment is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Only platform administrators can have their role updated. "
                "Add this account as an administrator first."
            ),
        )
    role = _role_or_404(db, payload.role_id)
    if int(assignment.role_id) == int(role.id):
        return _access_payload(db)

    _guard_last_super_admin(db, user_id)
    assignment.role_id = int(role.id)
    _audit(db, "admin.access_role_updated", context, request=request)
    db.commit()
    return _access_payload(db)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_admin(
    user_id: int,
    request: Request,
    context: AdminContext = Depends(get_admin_context),
    db: Session = Depends(get_db),
) -> Response:
    user = _active_user(db, user_id)
    assignments = list(
        db.scalars(
            select(AdminRoleAssignment).where(
                AdminRoleAssignment.admin_user_id == user_id
            )
        )
    )
    if not assignments:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{user.email} is not a platform administrator.",
        )

    _guard_last_super_admin(db, user_id)
    for assignment in assignments:
        db.delete(assignment)
    if not user.email.endswith(".local"):
        # Administrator accounts are separate from clients, so removing console
        # access removes the administrator account (its sessions cascade).
        db.flush()
        db.delete(user)
    _audit(db, "admin.access_removed", context, request=request)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
