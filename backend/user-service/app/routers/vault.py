"""Vault configuration owned by the user service.

A vault is the per-user container the onboarding flow creates: display name,
use case, category list, reminder schedule and encryption/region defaults. Every
query is scoped to the authenticated owner, so one account can never read or
change another account's vault (broken access control).
"""

from __future__ import annotations

import json
import secrets

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth_schemas import VaultCreateIn, VaultOut, VaultUpdateIn
from shared.database import get_db
from shared.models import User, UserOnboarding, UserVault
from shared.security import get_current_user, utcnow

router = APIRouter(prefix="/api/vaults", tags=["vaults"])

MAX_SETTINGS_BYTES = 8192


def _clean_settings(settings: dict) -> dict:
    if len(settings) > 50:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Too many vault settings.",
        )
    if len(json.dumps(settings)) > MAX_SETTINGS_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vault settings are too large.",
        )
    return settings


def _owned_vault(db: Session, user: User, vault_id: int) -> UserVault:
    vault = db.scalar(
        select(UserVault).where(
            UserVault.id == vault_id,
            UserVault.owner_id == user.id,
            UserVault.status != "deleted",
        )
    )
    if vault is None:
        # 404 rather than 403 so vault ids cannot be probed.
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Vault not found."
        )
    return vault


@router.post("", response_model=VaultOut, status_code=status.HTTP_201_CREATED)
def create_vault(
    payload: VaultCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VaultOut:
    now = utcnow()
    vault = UserVault(
        public_id=secrets.token_hex(13).upper(),
        owner_id=int(user.id),
        name=payload.name,
        use_case=payload.use_case,
        region="ap-south-1",
        encryption_mode="AES-256-GCM",
        categories=payload.categories,
        reminder_days=payload.reminder_days or [30, 15, 7],
        settings=_clean_settings(payload.settings),
        status="active",
        created_at=now,
        updated_at=now,
    )
    db.add(vault)

    onboarding = db.get(UserOnboarding, int(user.id))
    if onboarding is None:
        onboarding = UserOnboarding(
            user_id=int(user.id),
            use_case=payload.use_case,
            current_step=1,
            is_completed=False,
            updated_at=now,
        )
        db.add(onboarding)
    onboarding.use_case = payload.use_case
    if payload.categories:
        onboarding.selected_category = payload.categories[0][:100]
    onboarding.updated_at = now

    db.commit()
    db.refresh(vault)
    return VaultOut.from_vault(vault)


@router.get("", response_model=list[VaultOut])
def list_vaults(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[VaultOut]:
    vaults = db.scalars(
        select(UserVault)
        .where(UserVault.owner_id == user.id, UserVault.status != "deleted")
        .order_by(UserVault.created_at.desc(), UserVault.id.desc())
    )
    return [VaultOut.from_vault(vault) for vault in vaults]


@router.get("/{vault_id}", response_model=VaultOut)
def get_vault(
    vault_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VaultOut:
    return VaultOut.from_vault(_owned_vault(db, user, vault_id))


@router.patch("/{vault_id}", response_model=VaultOut)
def update_vault(
    vault_id: int,
    payload: VaultUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VaultOut:
    vault = _owned_vault(db, user, vault_id)
    now = utcnow()

    if payload.name is not None:
        vault.name = " ".join(payload.name.split())[:150]
    if payload.categories is not None:
        cleaned: list[str] = []
        for item in payload.categories:
            label = " ".join(str(item).split())[:60]
            if label and label not in cleaned:
                cleaned.append(label)
        vault.categories = cleaned[:30]
    if payload.reminder_days is not None:
        vault.reminder_days = sorted(
            {day for day in payload.reminder_days if 0 <= day <= 365}, reverse=True
        )[:10]
    if payload.settings is not None:
        vault.settings = _clean_settings(payload.settings)

    vault.updated_at = now
    db.commit()
    db.refresh(vault)
    return VaultOut.from_vault(vault)


@router.delete("/{vault_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vault(
    vault_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    vault = _owned_vault(db, user, vault_id)
    vault.status = "deleted"
    vault.updated_at = utcnow()
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
