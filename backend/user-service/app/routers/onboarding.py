"""Persisted onboarding progress for the signed-in user.

The four-step onboarding is stored per account so it survives refreshes, a
different device, or a later sign-in, and is scoped to the owner.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth_schemas import OnboardingIn, OnboardingOut
from shared.database import get_db
from shared.models import User, UserOnboarding
from shared.security import get_current_user, utcnow

router = APIRouter(prefix="/api/onboarding", tags=["onboarding"])


def _to_out(row: UserOnboarding | None) -> OnboardingOut:
    if row is None:
        return OnboardingOut()
    return OnboardingOut(
        use_case=row.use_case,
        selected_category=row.selected_category,
        custom_category=row.custom_category,
        current_step=row.current_step or 1,
        is_completed=bool(row.is_completed),
        completed_at=row.completed_at,
        updated_at=row.updated_at,
    )


@router.get("", response_model=OnboardingOut)
def get_onboarding(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OnboardingOut:
    return _to_out(db.get(UserOnboarding, int(user.id)))


@router.put("", response_model=OnboardingOut)
def save_onboarding(
    payload: OnboardingIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OnboardingOut:
    now = utcnow()
    row = db.get(UserOnboarding, int(user.id))
    if row is None:
        row = UserOnboarding(
            user_id=int(user.id),
            current_step=1,
            is_completed=False,
            updated_at=now,
        )
        db.add(row)

    for field in ("use_case", "selected_category", "custom_category", "current_step"):
        value = getattr(payload, field)
        if value is not None:
            setattr(row, field, value)

    if payload.is_completed is not None:
        row.is_completed = payload.is_completed
        if payload.is_completed and row.completed_at is None:
            row.completed_at = now
        if not payload.is_completed:
            row.completed_at = None

    row.updated_at = now
    db.commit()
    db.refresh(row)
    return _to_out(row)
