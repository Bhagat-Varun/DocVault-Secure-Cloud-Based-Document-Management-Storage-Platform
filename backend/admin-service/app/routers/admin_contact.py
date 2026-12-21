"""Admin console API for messages sent through the Contact Us form.

The user service writes `contact_messages`; this router only reads and triages
them, so support staff can mark a message as read and remove spam.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import ContactMessage
from shared.security import utcnow

from ..auth import require_permission

router = APIRouter(
    prefix="/api/admin/contact",
    tags=["admin-contact"],
    dependencies=[Depends(require_permission("contact.manage"))],
)

MessageStatus = Literal["new", "read"]


class ContactStatusIn(BaseModel):
    status: MessageStatus


def _serialize(row: ContactMessage) -> dict[str, object]:
    return {
        "id": row.id,
        "name": row.name,
        "email": row.email,
        "topic": row.topic,
        "message": row.message,
        "status": row.status,
        "created_at": row.created_at,
        "read_at": row.read_at,
    }


@router.get("")
def list_contact_messages(
    message_status: Literal["all", "new", "read"] = Query("all", alias="status"),
    q: str | None = Query(None, max_length=190),
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """List Contact Us messages with search, status filter and paging."""

    stmt = select(ContactMessage)
    if message_status in ("new", "read"):
        stmt = stmt.where(ContactMessage.status == message_status)
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                ContactMessage.name.ilike(pattern),
                ContactMessage.email.ilike(pattern),
                ContactMessage.message.ilike(pattern),
            )
        )

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = list(
        db.scalars(
            stmt.order_by(ContactMessage.created_at.desc(), ContactMessage.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )

    counts = dict(
        db.execute(
            select(ContactMessage.status, func.count()).group_by(ContactMessage.status)
        ).all()
    )
    new_count = int(counts.get("new", 0) or 0)
    read_count = int(counts.get("read", 0) or 0)

    return {
        "items": [_serialize(row) for row in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
        "counts": {"all": new_count + read_count, "new": new_count, "read": read_count},
    }


@router.patch("/{message_id}")
def update_contact_message(
    message_id: int,
    payload: ContactStatusIn,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    row = db.get(ContactMessage, message_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")

    row.status = payload.status
    row.read_at = utcnow() if payload.status == "read" else None
    db.commit()
    db.refresh(row)
    return _serialize(row)


@router.delete("/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact_message(
    message_id: int, db: Session = Depends(get_db)
) -> Response:
    row = db.get(ContactMessage, message_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")

    db.delete(row)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
