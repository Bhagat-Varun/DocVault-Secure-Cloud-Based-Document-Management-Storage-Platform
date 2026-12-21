"""In-app notifications.

Team invitations are delivered here instead of email: the invited person
signs in and reads them on the Notifications page. Rows are written by the
document service when a team invite is created or claimed.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import Notification, NotificationPreference, User
from shared.security import get_current_user, utcnow

router = APIRouter(prefix="/api/notifications", tags=["notifications"])

# email, push, in-app per notification type
DEFAULT_CHANNELS: dict[str, list[bool]] = {
    "expiry": [True, True, True],
    "team_invite": [False, False, True],
    "share": [False, True, True],
    "security": [False, False, False],
}


class NotificationOut(BaseModel):
    id: int
    kind: str
    title: str
    body: str | None = None
    link_url: str | None = None
    is_read: bool = False
    created_at: datetime | None = None


class NotificationListOut(BaseModel):
    items: list[NotificationOut]
    unread: int


class PreferenceOut(BaseModel):
    channels: dict[str, list[bool]]


class PreferenceIn(BaseModel):
    channels: dict[str, list[bool]]


def _out(row: Notification) -> NotificationOut:
    return NotificationOut(
        id=int(row.id),
        kind=row.kind,
        title=row.title,
        body=row.body,
        link_url=row.link_url,
        is_read=bool(row.is_read),
        created_at=row.created_at,
    )


@router.get("", response_model=NotificationListOut)
def list_notifications(
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationListOut:
    rows = db.scalars(
        select(Notification)
        .where(Notification.user_id == int(user.id))
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(limit)
    ).all()
    unread = int(
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.user_id == int(user.id),
                Notification.is_read.is_(False),
            )
        )
        or 0
    )
    return NotificationListOut(items=[_out(row) for row in rows], unread=unread)


@router.get("/preferences", response_model=PreferenceOut)
def get_preferences(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> PreferenceOut:
    row = db.get(NotificationPreference, int(user.id))
    stored = row.channels if row and isinstance(row.channels, dict) else {}
    channels: dict[str, list[bool]] = {}
    for key, defaults in DEFAULT_CHANNELS.items():
        values = stored.get(key)
        channels[key] = (
            [bool(value) for value in values]
            if isinstance(values, list) and len(values) == 3
            else list(defaults)
        )
    return PreferenceOut(channels=channels)


@router.put("/preferences", response_model=PreferenceOut)
def save_preferences(
    payload: PreferenceIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PreferenceOut:
    unknown = set(payload.channels) - set(DEFAULT_CHANNELS)
    if unknown:
        raise HTTPException(status_code=422, detail="Unknown notification type.")
    channels = {}
    for key, defaults in DEFAULT_CHANNELS.items():
        values = payload.channels.get(key, defaults)
        if len(values) != 3:
            raise HTTPException(
                status_code=422, detail="Each type needs email, push and in-app settings."
            )
        channels[key] = [bool(value) for value in values]
    row = db.get(NotificationPreference, int(user.id))
    if row is None:
        row = NotificationPreference(user_id=int(user.id), channels=channels, updated_at=utcnow())
        db.add(row)
    else:
        row.channels = channels
        row.updated_at = utcnow()
    db.commit()
    return PreferenceOut(channels=channels)


@router.post("/read-all")
def mark_all_read(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> dict[str, int]:
    result = db.execute(
        update(Notification)
        .where(
            Notification.user_id == int(user.id),
            Notification.is_read.is_(False),
        )
        .values(is_read=True)
    )
    db.commit()
    return {"updated": int(result.rowcount or 0)}


@router.patch("/{notification_id}/read", response_model=NotificationOut)
def mark_read(
    notification_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationOut:
    row = db.scalar(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == int(user.id),
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Notification not found.")
    row.is_read = True
    db.commit()
    db.refresh(row)
    return _out(row)
