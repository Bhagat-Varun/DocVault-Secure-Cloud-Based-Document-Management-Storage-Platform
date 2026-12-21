"""Public Contact Us endpoint.

Anyone can write in, signed in or not. The message is stored in MySQL so the
admin console can triage it, and the sender immediately receives a confirmation
email that promises a reply. Only the user service owns `contact_messages`.

Each sender address may submit **3 messages per hour**. The counter is read
from `contact_messages`, so the limit survives restarts and is shared by every
worker instead of living in one process's memory.
"""

from __future__ import annotations

import math
import re
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.mailer import contact_received_email, send_email
from shared.models import ContactMessage
from shared.netutil import client_ip
from shared.security import utcnow

from ..ratelimit import hit

router = APIRouter(prefix="/api/contact", tags=["contact"])

CONTACT_EMAIL_LIMIT = 3
CONTACT_EMAIL_WINDOW = timedelta(hours=1)

TOPIC_LABELS = {
    "general": "General question",
    "account": "Account and sign-in",
    "sharing": "Sharing and security",
    "billing": "Plans and billing",
}

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")


class ContactMessageIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    email: str = Field(min_length=5, max_length=190)
    topic: str = Field(default="general", max_length=40)
    message: str = Field(min_length=10, max_length=5000)

    @field_validator("name", "message")
    @classmethod
    def _trim(cls, value: str) -> str:
        return value.strip()

    @field_validator("email")
    @classmethod
    def _valid_email(cls, value: str) -> str:
        address = value.strip().lower()
        if not _EMAIL_RE.match(address):
            raise ValueError("Enter a valid email address.")
        return address

    @field_validator("topic")
    @classmethod
    def _known_topic(cls, value: str) -> str:
        return value if value in TOPIC_LABELS else "general"


def _client_ip(request: Request) -> str:
    return client_ip(request)


def _retry_after(recent_created_at: list) -> int:
    """Seconds until the oldest message drops out of the one-hour window."""

    timestamps = [value for value in recent_created_at if value is not None]
    if not timestamps:
        return int(CONTACT_EMAIL_WINDOW.total_seconds())
    release = min(timestamps) + CONTACT_EMAIL_WINDOW
    return max(1, math.ceil((release - utcnow()).total_seconds()))


def _email_limit_exceeded(retry_after: int) -> HTTPException:
    minutes = max(1, math.ceil(retry_after / 60))
    unit = "minute" if minutes == 1 else "minutes"
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail={
            "code": "contact_rate_limited",
            "message": (
                f"This email has already sent {CONTACT_EMAIL_LIMIT} messages in the last hour. "
                f"You can send another one in {minutes} {unit}."
            ),
            "retry_after_seconds": retry_after,
            "limit": CONTACT_EMAIL_LIMIT,
            "window_seconds": int(CONTACT_EMAIL_WINDOW.total_seconds()),
        },
        headers={"Retry-After": str(retry_after)},
    )


@router.post("", status_code=status.HTTP_201_CREATED)
def submit_contact_message(
    payload: ContactMessageIn,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Store one Contact Us message and email the sender a confirmation."""

    # Per-sender limit first: it is the one the visitor is told about, and a
    # blocked address should not consume the shared per-IP budget.
    now = utcnow()
    recent = db.scalars(
        select(ContactMessage.created_at)
        .where(
            ContactMessage.email == payload.email,
            ContactMessage.created_at >= now - CONTACT_EMAIL_WINDOW,
        )
        .order_by(ContactMessage.created_at)
    ).all()
    if len(recent) >= CONTACT_EMAIL_LIMIT:
        raise _email_limit_exceeded(_retry_after(list(recent)))

    if not hit(f"contact:ip:{_client_ip(request)}", limit=10, window_seconds=3600):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                "Too many messages from this network in the last hour. "
                "Please try again later."
            ),
            headers={"Retry-After": "600"},
        )

    row = ContactMessage(
        name=payload.name,
        email=payload.email,
        topic=payload.topic,
        message=payload.message,
        status="new",
        created_at=now,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    label = TOPIC_LABELS.get(payload.topic, "General question")
    subject, text, html_body = contact_received_email(
        name=payload.name,
        topic=label,
        message=payload.message,
    )
    # Delivery failures are logged by the mailer and never lose the message.
    send_email(to=payload.email, subject=subject, text=text, html=html_body)

    return {
        "ok": True,
        "id": row.id,
        "message": (
            "Thanks — we received your message and emailed a confirmation. "
            "Our team will contact you back within one business day."
        ),
    }
