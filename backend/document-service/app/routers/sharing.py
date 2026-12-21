"""Share links: owner management plus anonymous, permission-scoped access.

Owner endpoints are scoped to the signed-in account. A link can be view-only,
downloadable or editable, optionally password protected, time limited and view
limited. It can be deactivated and later reactivated; revoking is final.

Public endpoints never take a session. They expose one document at a time, and
only when the link is active, unexpired, not exhausted and (if a password was
set) unlocked with a short-lived signed access token.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import tempfile
import time
from datetime import timedelta, timezone
from urllib.parse import quote

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from shared.audit import client_ip, log_audit, user_agent
from shared.config import settings
from shared.database import get_db
from shared.models import AuditEvent, Document, DocumentCategory, DocumentFile, SharedLink, User
from shared.ratelimit import clear as clear_rate_limit
from shared.ratelimit import count as rate_limit_count
from shared.ratelimit import hit as rate_limit_hit
from shared.security import get_current_user, hash_password, utcnow, verify_password

from .. import extract, filetypes, storage, watermark
from ..schemas import (
    PublicShareOut,
    ShareCreate,
    ShareListOut,
    ShareOut,
    ShareSummary,
    ShareUpdate,
    UnlockIn,
    UnlockOut,
)

owner_router = APIRouter(prefix="/api/shares", tags=["shares"])
public_router = APIRouter(prefix="/api/public/shares", tags=["public-shares"])

_STATUSES = {"active", "inactive", "expired", "revoked", "exhausted"}
_SORT_FIELDS = {
    "created_at": "created",
    "expires_at": "expires",
    "view_count": "views",
    "download_count": "downloads",
    "document_name": "document",
}
_PUBLIC_RATE_LIMIT = int(os.getenv("SHARE_PUBLIC_RATE_LIMIT", "60"))
_PUBLIC_RATE_WINDOW = 600
_NO_STORE_HEADERS = {
    "Cache-Control": "private, no-store, max-age=0",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
}


def _audit(
    db: Session,
    user_id: int,
    action: str,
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
        ip=client_ip(request) if request is not None else None,
        ua=user_agent(request) if request is not None else None,
        target_type=target_type,
        target_id=target_id,
        target_label=target_label,
        metadata=metadata,
    )


def _unlock_keys(token: str, ip: str) -> tuple[str, str]:
    """Two independent limits: one per IP on this link, one per link overall,
    so guesses cannot be spread across browsers or addresses."""

    return f"share-unlock:{ip}:{token}", f"share-unlock-link:{token}"


def _throttle_unlock(token: str, ip: str) -> tuple[str, ...]:
    """Record this guess. Returns the keys so a success can clear them."""

    keys = _unlock_keys(token, ip)
    allowed = [
        rate_limit_hit(
            key,
            limit=settings.share_unlock_limit,
            window_seconds=settings.share_unlock_window_seconds,
        )
        for key in keys
    ]
    if not all(allowed):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please try again later.",
        )
    return keys


def _unlock_attempts(keys: tuple[str, ...]) -> int:
    return max(
        rate_limit_count(key, window_seconds=settings.share_unlock_window_seconds)
        for key in keys
    )


def _unlock_delay(attempts: int) -> None:
    """Each successive wrong guess waits a little longer than the last one."""

    if attempts > 1:
        time.sleep(min(0.25 * (attempts - 1), 1.0))


def _throttle_public(token: str, request: Request) -> None:
    ip = client_ip(request) or "unknown"
    if not rate_limit_hit(
        f"share-access:{ip}:{token}",
        limit=_PUBLIC_RATE_LIMIT,
        window_seconds=_PUBLIC_RATE_WINDOW,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Try again in a few minutes.",
        )


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _new_share_id(db: Session) -> str:
    """A 256-bit urlsafe token — never a sequential or guessable id."""
    for _ in range(8):
        candidate = secrets.token_urlsafe(32)
        if not db.scalar(select(SharedLink.id).where(SharedLink.public_id == candidate)):
            return candidate
    raise HTTPException(status_code=500, detail="Could not allocate a share id.")


def _share_status(share: SharedLink, now) -> str:
    if share.revoked_at is not None:
        return "revoked"
    if not share.is_active:
        return "inactive"
    if share.expires_at is not None and share.expires_at <= now:
        return "expired"
    if share.max_views is not None and int(share.view_count or 0) >= int(share.max_views):
        return "exhausted"
    if share.max_downloads is not None and int(share.download_count or 0) >= int(
        share.max_downloads
    ):
        return "exhausted"
    return "active"


def _share_url(share: SharedLink) -> str:
    base = settings.frontend_base_url.rstrip("/")
    return f"{base}/s/{share.public_id}"


def _download_allowed(share: SharedLink) -> bool:
    return (
        bool(getattr(share, "can_download", False) or share.allow_download)
        or share.access_type in {"download", "edit"}
    )


def _normalize_share_password(value: str | None) -> str:
    """Space-ignoring form used on both sides of the check.

    Case is preserved so the derived password stays case sensitive (all
    uppercase, as generated from the surname + birth year). Only whitespace
    is stripped.
    """

    return "".join(ch for ch in (value or "") if not ch.isspace())


def derive_share_password(surname: str, birth_year: int) -> str:
    """First four Unicode letters of the surname (uppercased) + the year.

    A surname shorter than four letters contributes every letter it has, so
    "Ram" + 1990 becomes RAM1990. Hindi and Gujarati letters have no case, so
    ``upper()`` leaves them exactly as typed.
    """

    letters = [ch for ch in surname if ch.isalpha()]
    head = "".join(letters[:4]).upper()
    return f"{head}{int(birth_year)}"


def _share_password_hash(surname: str, birth_year: int) -> str:
    # Only the salted hash reaches the database — never the derived password,
    # the surname or the birth year.
    return hash_password(
        _normalize_share_password(derive_share_password(surname, birth_year))
    )


def _verify_share_password(share: SharedLink, candidate: str) -> bool:
    """Check of a guess against the stored hash.

    Passwords are case sensitive and stored in their normalised (whitespace
    stripped) form. Legacy links stored a case-folded hash, so the guess is
    also tested case-folded to keep older links working. Both candidates are
    always computed so the comparison never short-circuits on the first one.
    """

    stored = share.password_hash
    if not stored:
        return True
    raw = candidate or ""
    normalized = _normalize_share_password(raw)
    folded = normalized.casefold()
    matched = verify_password(normalized, stored)
    if folded != normalized:
        matched |= verify_password(folded, stored)
    return bool(matched)


def _safe_unlink(path: str) -> None:
    try:
        os.unlink(path)
    except OSError:
        pass


def _active_share_count(db: Session, user: User) -> int:
    """The same active-link definition used by the dashboard and Billing page."""

    now = utcnow()
    return int(
        db.scalar(
            select(func.count())
            .select_from(SharedLink)
            .where(
                SharedLink.created_by == int(user.id),
                SharedLink.is_active.is_(True),
                SharedLink.revoked_at.is_(None),
                or_(
                    SharedLink.expires_at.is_(None),
                    SharedLink.expires_at > now,
                ),
            )
        )
        or 0
    )


def _watermark_settings(share: SharedLink) -> dict[str, object]:
    return {
        "watermark_enabled": bool(share.watermark_enabled),
        "watermark_text": share.watermark_text or "DocVault",
        "watermark_style": share.watermark_style or "tile",
        "watermark_opacity": int(share.watermark_opacity or 25),
        "watermark_size": share.watermark_size or "medium",
    }


def _out(share: SharedLink, doc: Document) -> ShareOut:
    return ShareOut(
        public_id=share.public_id,
        document_public_id=doc.public_id,
        document_name=doc.name,
        document_file_type=doc.file_type,
        access_type=share.access_type,
        allow_download=_download_allowed(share),
        allow_print=bool(share.allow_print or getattr(share, "can_print", False)),
        can_download=_download_allowed(share),
        can_print=bool(getattr(share, "can_print", share.allow_print)),
        can_edit=bool(
            getattr(share, "can_edit", share.access_type == "edit")
        ),
        has_password=bool(share.password_hash),
        status=_share_status(share, utcnow()),
        is_active=bool(share.is_active),
        revoked_at=share.revoked_at,
        expires_at=share.expires_at,
        max_views=share.max_views,
        max_downloads=share.max_downloads,
        view_count=int(share.view_count or 0),
        download_count=int(share.download_count or 0),
        print_count=int(getattr(share, "print_count", 0) or 0),
        edit_count=int(getattr(share, "edit_count", 0) or 0),
        watermark_supported=watermark.is_watermark_supported(
            doc.file_type, doc.mime_type
        ),
        **_watermark_settings(share),
        last_accessed_at=share.last_accessed_at,
        created_at=share.created_at,
        share_url=_share_url(share),
    )


def _owned_share(db: Session, user: User, public_id: str) -> tuple[SharedLink, Document]:
    row = db.execute(
        select(SharedLink, Document)
        .join(Document, Document.id == SharedLink.document_id)
        .where(
            SharedLink.public_id == public_id,
            SharedLink.created_by == int(user.id),
            Document.owner_id == int(user.id),
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Share link not found.")
    share, doc = row
    return share, doc


def _owned_document(db: Session, user: User, public_id: str) -> Document:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    return doc


def _as_utc_naive(value):
    if value is None:
        return None
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _apply_settings(
    share: SharedLink,
    *,
    access_type: str | None,
    allow_download: bool | None,
    allow_print: bool | None,
    can_download: bool | None,
    can_print: bool | None,
    can_edit: bool | None,
    password: str | None,
    recipient_surname: str | None,
    recipient_birth_year: int | None,
    clear_password: bool,
    expires_in_hours: int | None,
    expires_at,
    never_expires: bool,
    max_views: int | None,
    max_views_set: bool,
    max_downloads: int | None,
    max_downloads_set: bool,
    watermark_set: bool,
    watermark_enabled: bool | None = None,
    watermark_text: str | None = None,
    watermark_style: str | None = None,
    watermark_opacity: int | None = None,
    watermark_size: str | None = None,
) -> None:
    if access_type is not None:
        share.access_type = access_type
        if access_type in {"download", "edit"} and can_download is None:
            share.can_download = True
            share.allow_download = True
    if can_download is not None:
        share.can_download = bool(can_download)
        share.allow_download = bool(can_download)
    elif allow_download is not None:
        share.can_download = bool(allow_download)
        share.allow_download = bool(allow_download)
    if can_print is not None:
        share.can_print = bool(can_print)
        share.allow_print = bool(can_print)
    elif allow_print is not None:
        share.can_print = bool(allow_print)
        share.allow_print = bool(allow_print)
    if can_edit is not None:
        share.can_edit = bool(can_edit)
        if can_edit:
            share.access_type = "edit"
            share.can_download = True
            share.allow_download = True
        elif share.access_type == "edit":
            share.access_type = "download" if share.can_download else "view"
    if recipient_surname and recipient_birth_year:
        # Replacing the password replaces the hash, which also invalidates
        # every unlock token already issued for this link.
        share.password_hash = _share_password_hash(recipient_surname, recipient_birth_year)
    elif clear_password:
        share.password_hash = None
    elif password:
        share.password_hash = hash_password(password)
    # Custom date wins over a preset; "never" clears any expiry.
    if never_expires:
        share.expires_at = None
    elif expires_at is not None:
        share.expires_at = _as_utc_naive(expires_at)
    elif expires_in_hours is not None:
        share.expires_at = utcnow() + timedelta(hours=expires_in_hours)
    if max_views_set:
        share.max_views = max_views
    if max_downloads_set:
        share.max_downloads = max_downloads
    if watermark_set:
        if watermark_enabled is not None:
            share.watermark_enabled = bool(watermark_enabled)
        if watermark_text is not None:
            share.watermark_text = (watermark_text or "DocVault")[:40]
        if watermark_style is not None:
            share.watermark_style = watermark_style
        if watermark_opacity is not None:
            share.watermark_opacity = int(watermark_opacity)
        if watermark_size is not None:
            share.watermark_size = watermark_size
    share.updated_at = utcnow()


# ---------------------------------------------------------------------------
# Owner endpoints
# ---------------------------------------------------------------------------


@owner_router.get("", response_model=ShareListOut)
def list_shares(
    q: str | None = Query(default=None, max_length=120),
    share_status: str | None = Query(default=None, alias="status"),
    access_type: str | None = Query(default=None, max_length=20),
    password_filter: bool | None = Query(default=None, alias="password"),
    sort: str = Query(default="created_at", max_length=30),
    order: str = Query(default="desc", pattern="^(asc|desc)$"),
    page: int = Query(default=1, ge=1, le=10000),
    page_size: int = Query(default=10, ge=1, le=100),
    document: str | None = Query(default=None, max_length=64),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareListOut:
    conditions = [SharedLink.created_by == int(user.id)]
    if document:
        conditions.append(
            SharedLink.document_id
            == select(Document.id)
            .where(
                Document.public_id == document,
                Document.owner_id == int(user.id),
            )
            .scalar_subquery()
        )
    rows = db.execute(
        select(SharedLink, Document)
        .join(Document, Document.id == SharedLink.document_id)
        .where(*conditions)
    ).all()
    items = [_out(share, doc) for share, doc in rows]

    if share_status in _STATUSES:
        # A limit-reached link is still a live link, just used up.
        wanted = (
            {"active", "exhausted"}
            if share_status == "active"
            else {share_status}
        )
        items = [item for item in items if item.status in wanted]
    if access_type and access_type in {"view", "download", "edit"}:
        items = [item for item in items if item.access_type == access_type]
    if password_filter is not None:
        items = [item for item in items if item.has_password is password_filter]
    term = (q or "").strip().lower()
    if term:
        items = [
            item
            for item in items
            if term in (item.document_name or "").lower()
            or term in item.public_id.lower()
        ]

    field = _SORT_FIELDS.get(sort, "created")

    def sort_key(item: ShareOut):
        if field == "document":
            return (item.document_name or "").lower()
        if field == "views":
            return item.view_count
        if field == "downloads":
            return item.download_count
        if field == "expires":
            return (item.expires_at is None, item.expires_at or utcnow())
        return item.created_at or utcnow()

    items.sort(key=sort_key, reverse=order == "desc")
    total = len(items)
    start = (page - 1) * page_size
    return ShareListOut(
        items=items[start : start + page_size],
        total=total,
        page=page,
        page_size=page_size,
    )


@owner_router.get("/summary", response_model=ShareSummary)
def share_summary(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareSummary:
    rows = db.execute(
        select(SharedLink, Document)
        .join(Document, Document.id == SharedLink.document_id)
        .where(SharedLink.created_by == int(user.id))
    ).all()
    now = utcnow()
    items = [_out(share, doc) for share, doc in rows]
    # Same definition as the Billing & Plan usage number: never count expired
    # or revoked links as active.
    active_count = _active_share_count(db, user)
    active = [item for item in items if item.status == "active"]
    return ShareSummary(
        total=len(items),
        active=active_count,
        inactive=len([item for item in items if item.status == "inactive"]),
        expired=len([item for item in items if item.status == "expired"]),
        revoked=len([item for item in items if item.status == "revoked"]),
        password_protected=len([item for item in items if item.has_password]),
        views=sum(item.view_count for item in items),
        downloads=sum(item.download_count for item in items),
        prints=sum(item.print_count for item in items),
        edits=sum(item.edit_count for item in items),
        expiring_24h=len(
            [
                item
                for item in active
                if item.expires_at is not None
                and item.expires_at <= now + timedelta(hours=24)
            ]
        ),
        watermarked=len([item for item in items if item.watermark_enabled]),
    )


@owner_router.post("", response_model=ShareOut, status_code=status.HTTP_201_CREATED)
def create_share(
    payload: ShareCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareOut:
    doc = _owned_document(db, user, payload.document_public_id)
    if _active_share_count(db, user) >= settings.max_active_share_links:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Your plan allows {settings.max_active_share_links} active share links. Revoke or delete one first.",
        )
    if payload.watermark_enabled and not watermark.is_watermark_supported(
        doc.file_type, doc.mime_type
    ):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Watermarks are available for PDF, JPG, PNG and WEBP documents only.",
        )
    custom_expiry = _as_utc_naive(payload.expires_at)
    if custom_expiry is not None and custom_expiry <= utcnow():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Choose an expiry date in the future.",
        )
    share = SharedLink(
        public_id=_new_share_id(db),
        document_id=int(doc.id),
        created_by=int(user.id),
        access_type=(
            "edit"
            if payload.can_edit
            else "download"
            if payload.can_download or payload.allow_download
            else "view"
        ),
        allow_download=bool(payload.allow_download or payload.can_download),
        can_download=bool(payload.can_download or payload.allow_download),
        can_print=bool(payload.can_print or payload.allow_print),
        can_edit=bool(payload.can_edit),
        allow_print=bool(payload.allow_print),
        is_active=True,
        created_at=utcnow(),
        updated_at=utcnow(),
    )
    _apply_settings(
        share,
        access_type=None,
        allow_download=None,
        allow_print=None,
        can_download=None,
        can_print=None,
        can_edit=None,
        password=payload.password,
        recipient_surname=payload.recipient_surname,
        recipient_birth_year=payload.recipient_birth_year,
        clear_password=False,
        expires_in_hours=payload.expires_in_hours,
        expires_at=custom_expiry,
        never_expires=payload.never_expires
        or (payload.expires_at is None and payload.expires_in_hours is None),
        max_views=payload.max_views,
        max_views_set=True,
        max_downloads=payload.max_downloads,
        max_downloads_set=True,
        watermark_set=True,
        watermark_enabled=payload.watermark_enabled,
        watermark_text=payload.watermark_text,
        watermark_style=payload.watermark_style,
        watermark_opacity=payload.watermark_opacity,
        watermark_size=payload.watermark_size,
    )
    db.add(share)
    _audit(
        db,
        int(user.id),
        "share.create",
        request=request,
        target_type="share",
        target_id=share.public_id,
        target_label=doc.name,
        metadata={
            "permission": share.access_type,
            "password": bool(share.password_hash),
            "watermark": bool(share.watermark_enabled),
        },
    )
    db.commit()
    db.refresh(share)
    return _out(share, doc)


@owner_router.patch("/{public_id}", response_model=ShareOut)
def update_share(
    public_id: str,
    payload: ShareUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareOut:
    share, doc = _owned_share(db, user, public_id)
    if share.revoked_at is not None:
        raise HTTPException(
            status_code=409, detail="A revoked link cannot be edited. Create a new one."
        )
    provided = payload.model_fields_set
    custom_expiry = _as_utc_naive(payload.expires_at)
    if custom_expiry is not None and custom_expiry <= utcnow():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Choose an expiry date in the future.",
        )
    _watermark_keys = (
        "watermark_enabled",
        "watermark_text",
        "watermark_style",
        "watermark_opacity",
        "watermark_size",
    )
    watermark_provided = any(key in provided for key in _watermark_keys)
    if "watermark_enabled" in provided and payload.watermark_enabled and not watermark.is_watermark_supported(
        doc.file_type, doc.mime_type
    ):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Watermarks are available for PDF, JPG, PNG and WEBP documents only.",
        )
    _apply_settings(
        share,
        access_type=payload.access_type if "access_type" in provided else None,
        allow_download=payload.allow_download if "allow_download" in provided else None,
        allow_print=payload.allow_print if "allow_print" in provided else None,
        can_download=payload.can_download if "can_download" in provided else None,
        can_print=payload.can_print if "can_print" in provided else None,
        can_edit=payload.can_edit if "can_edit" in provided else None,
        password=payload.password,
        recipient_surname=payload.recipient_surname,
        recipient_birth_year=payload.recipient_birth_year,
        clear_password=payload.clear_password,
        expires_in_hours=payload.expires_in_hours,
        expires_at=custom_expiry,
        never_expires=payload.never_expires,
        max_views=payload.max_views,
        max_views_set="max_views" in provided,
        max_downloads=payload.max_downloads,
        max_downloads_set="max_downloads" in provided,
        watermark_set=watermark_provided,
        watermark_enabled=(
            payload.watermark_enabled
            if "watermark_enabled" in provided
            else share.watermark_enabled
        ),
        watermark_text=payload.watermark_text,
        watermark_style=payload.watermark_style,
        watermark_opacity=payload.watermark_opacity,
        watermark_size=payload.watermark_size,
    )
    _audit(
        db,
        int(user.id),
        "share.update",
        request=request,
        target_type="share",
        target_id=public_id,
        target_label=doc.name,
    )
    db.commit()
    db.refresh(share)
    return _out(share, doc)


@owner_router.post("/{public_id}/deactivate", response_model=ShareOut)
def deactivate_share(
    public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareOut:
    share, doc = _owned_share(db, user, public_id)
    if share.revoked_at is not None:
        raise HTTPException(status_code=409, detail="This link is already revoked.")
    share.is_active = False
    share.updated_at = utcnow()
    _audit(
        db,
        int(user.id),
        "share.deactivate",
        request=request,
        target_type="share",
        target_id=public_id,
        target_label=doc.name,
    )
    db.commit()
    db.refresh(share)
    return _out(share, doc)


@owner_router.post("/{public_id}/activate", response_model=ShareOut)
def activate_share(
    public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareOut:
    share, doc = _owned_share(db, user, public_id)
    if share.revoked_at is not None:
        raise HTTPException(
            status_code=409,
            detail="A revoked link cannot be reactivated. Create a new link instead.",
        )
    current = _share_status(share, utcnow())
    if current == "expired":
        raise HTTPException(
            status_code=409,
            detail="This link has expired. Extend its expiry before activating it.",
        )
    if current == "exhausted":
        raise HTTPException(
            status_code=409,
            detail="This link reached its view or download limit. Raise the limit before activating it.",
        )
    share.is_active = True
    share.updated_at = utcnow()
    _audit(
        db,
        int(user.id),
        "share.activate",
        request=request,
        target_type="share",
        target_id=public_id,
        target_label=doc.name,
    )
    db.commit()
    db.refresh(share)
    return _out(share, doc)


@owner_router.post("/{public_id}/revoke", response_model=ShareOut)
def revoke_share(
    public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareOut:
    share, doc = _owned_share(db, user, public_id)
    share.is_active = False
    share.revoked_at = utcnow()
    share.updated_at = utcnow()
    _audit(
        db,
        int(user.id),
        "share.revoke",
        request=request,
        target_type="share",
        target_id=public_id,
        target_label=doc.name,
    )
    db.commit()
    db.refresh(share)
    return _out(share, doc)


@owner_router.delete("/{public_id}")
def delete_share(
    public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    share, doc = _owned_share(db, user, public_id)
    target_label = doc.name
    db.delete(share)
    _audit(
        db,
        int(user.id),
        "share.delete",
        request=request,
        target_type="share",
        target_id=public_id,
        target_label=target_label,
    )
    db.commit()
    return {"message": "Share link deleted."}


# ---------------------------------------------------------------------------
# Public endpoints
# ---------------------------------------------------------------------------


def _access_signature(share: SharedLink, expires: int) -> str:
    # The password hash is part of the message: changing or removing the
    # password invalidates every unlock already issued for this link.
    message = (
        f"share:{share.public_id}:{share.password_hash or ''}:{expires}").encode("utf-8")
    return hmac.new(
        settings.jwt_secret.encode("utf-8"), message, hashlib.sha256
    ).hexdigest()


def _issue_access_token(share: SharedLink) -> str:
    expires = int(time.time()) + settings.share_access_token_minutes * 60
    return f"{expires}.{_access_signature(share, expires)}"


def _check_access_token(share: SharedLink, token: str | None) -> bool:
    if not token or "." not in token:
        return False
    expires_text, _, signature = token.partition(".")
    try:
        expires = int(expires_text)
    except ValueError:
        return False
    if expires < int(time.time()):
        return False
    return hmac.compare_digest(signature, _access_signature(share, expires))


def _cookie_name(token: str) -> str:
    # One cookie per link, scoped to that link's API path, so a browser with
    # two links open never mixes their unlocks.
    return f"dv_share_{token}"


def _effective_access(
    request: Request | None, header_token: str | None, token: str | None
) -> str | None:
    """Unlock token from the X-Share-Access header, else the link cookie."""

    if header_token:
        return header_token
    if request is None or not token:
        return None
    return request.cookies.get(_cookie_name(token))


def _resolve_public(db: Session, token: str) -> tuple[SharedLink, Document, User]:
    row = db.execute(
        select(SharedLink, Document, User)
        .join(Document, Document.id == SharedLink.document_id)
        .join(User, User.id == Document.owner_id)
        .where(SharedLink.public_id == token)
    ).first()
    if row is None:
        # Same generic answer for an unknown token and a deleted document.
        raise HTTPException(
            status_code=404, detail="This link is no longer available."
        )
    share, doc, owner = row
    if doc.is_deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This link is no longer available.",
        )
    if _share_status(share, utcnow()) == "expired":
        already = db.scalar(
            select(func.count())
            .select_from(AuditEvent)
            .where(
                AuditEvent.action == "share.expired",
                AuditEvent.target_id == share.public_id,
                AuditEvent.occurred_at >= utcnow() - timedelta(hours=1),
            )
        )
        if not already:
            _audit(
                db,
                int(owner.id),
                "share.expired",
                target_type="share",
                target_id=share.public_id,
                target_label=doc.name,
            )
            db.commit()
    return share, doc, owner


def _require_access(
    share: SharedLink,
    access_token: str | None,
    *,
    download: bool,
    request: Request | None = None,
    token: str | None = None,
) -> None:
    state = _share_status(share, utcnow())
    if state == "revoked":
        raise HTTPException(status_code=410, detail="This share link was revoked.")
    if state == "inactive":
        raise HTTPException(
            status_code=403, detail="This share link is temporarily deactivated."
        )
    if state == "expired":
        raise HTTPException(status_code=410, detail="This share link has expired.")
    if state == "exhausted":
        raise HTTPException(
            status_code=410, detail="This link is no longer available."
        )
    if share.password_hash and not _check_access_token(
        share, _effective_access(request, access_token, token or share.public_id)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Enter the share password to continue.",
        )
    if download and not _download_allowed(share):
        raise HTTPException(
            status_code=403, detail="The owner has disabled downloads for this link."
        )


@public_router.get("/{token}", response_model=PublicShareOut)
def public_share_meta(
    token: str,
    request: Request,
    response: Response,
    x_share_access: str | None = Header(default=None, alias="X-Share-Access"),
    db: Session = Depends(get_db),
) -> PublicShareOut:
    _throttle_public(token, request)
    for name, value in _NO_STORE_HEADERS.items():
        response.headers[name] = value
    share, doc, owner = _resolve_public(db, token)
    state = _share_status(share, utcnow())
    if state in {"revoked", "expired", "inactive", "exhausted"}:
        # Never reveal the document name or owner for a dead link, and never
        # ask for a password on a link that could not be opened anyway.
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This link is no longer available.",
        )
    requires_password = bool(share.password_hash)
    unlocked = not requires_password or _check_access_token(
        share, _effective_access(request, x_share_access, token)
    )
    if requires_password and not unlocked:
        # Password screen only: no document name, owner, size, preview or
        # permission details leave the server before the recipient unlocks.
        return PublicShareOut(
            token=share.public_id,
            status=state,
            access_type="view",
            allow_download=False,
            allow_print=False,
            can_download=False,
            can_print=False,
            can_edit=False,
            requires_password=True,
            unlocked=False,
            expires_at=None,
            view_count=0,
            max_views=None,
            max_downloads=None,
            download_count=0,
            print_count=0,
            edit_count=0,
            created_at=None,
            document_name="",
            document_file_type=None,
            document_mime_type=None,
            original_filename=None,
            document_size=0,
            document_category=None,
            owner_name="",
            watermark_enabled=False,
        )
    category = (
        db.get(DocumentCategory, int(doc.category_id)) if doc.category_id else None
    )
    return PublicShareOut(
        token=share.public_id,
        status=state,
        access_type=share.access_type,
        allow_download=_download_allowed(share),
        allow_print=bool(share.allow_print or getattr(share, "can_print", False)),
        can_download=_download_allowed(share),
        can_print=bool(getattr(share, "can_print", share.allow_print)),
        can_edit=bool(getattr(share, "can_edit", share.access_type == "edit")),
        requires_password=requires_password,
        unlocked=True,
        expires_at=share.expires_at,
        view_count=int(share.view_count or 0),
        max_views=share.max_views,
        max_downloads=share.max_downloads,
        download_count=int(share.download_count or 0),
        print_count=int(getattr(share, "print_count", 0) or 0),
        edit_count=int(getattr(share, "edit_count", 0) or 0),
        created_at=share.created_at,
        document_name=doc.name,
        document_file_type=doc.file_type,
        document_mime_type=doc.mime_type,
        original_filename=doc.original_filename,
        document_size=int(doc.file_size_bytes or 0),
        document_category=category.name if category else None,
        owner_name=owner.display_name or owner.name,
        **_watermark_settings(share),
    )


@public_router.post("/{token}/unlock", response_model=UnlockOut)
def unlock_share(
    token: str,
    payload: UnlockIn,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UnlockOut:
    share, doc, owner = _resolve_public(db, token)
    state = _share_status(share, utcnow())
    if state in {"revoked", "expired", "inactive", "exhausted"}:
        # Availability is settled before any password is asked for.
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This link is no longer available.",
        )
    for name, value in _NO_STORE_HEADERS.items():
        response.headers[name] = value
    keys = _throttle_unlock(token, client_ip(request) or "unknown")
    if share.password_hash and not _verify_share_password(share, payload.password):
        attempts = _unlock_attempts(keys)
        _unlock_delay(attempts)
        _audit(
            db,
            int(owner.id),
            "share.unlock",
            request=request,
            target_type="share",
            target_id=token,
            target_label=doc.name,
            # The typed password is never recorded — only the outcome.
            metadata={"result": "failed", "attempts": attempts},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect password. Please try again.",
        )
    for key in keys:
        clear_rate_limit(key)
    access_token = _issue_access_token(share)
    _audit(
        db,
        int(owner.id),
        "share.unlock",
        request=request,
        target_type="share",
        target_id=token,
        target_label=doc.name,
        metadata={"result": "success"},
    )
    db.commit()
    # HttpOnly, link-scoped and Secure only when the request arrived over
    # HTTPS, so a script on the page can never read the unlock.
    response.set_cookie(
        _cookie_name(token),
        access_token,
        max_age=settings.share_access_token_minutes * 60,
        httponly=True,
        secure=request.url.scheme == "https",
        samesite="lax",
        path=f"/api/public/shares/{token}",
    )
    return UnlockOut(
        access_token=access_token,
        expires_in=settings.share_access_token_minutes * 60,
    )


@public_router.get("/{token}/file")
def public_share_file(
    token: str,
    request: Request,
    background: BackgroundTasks,
    download: bool = Query(default=False),
    x_share_access: str | None = Header(default=None, alias="X-Share-Access"),
    db: Session = Depends(get_db),
) -> FileResponse:
    _throttle_public(token, request)
    share, doc, owner = _resolve_public(db, token)
    _require_access(share, x_share_access, download=download, request=request, token=token)

    settings_map = _watermark_settings(share)
    stamped = bool(settings_map["watermark_enabled"])
    if stamped and not watermark.is_watermark_supported(doc.file_type, doc.mime_type):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="This file type cannot be watermarked. Ask the owner to turn the watermark off.",
        )

    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="This link is no longer available.")

    # Decrypt straight into a temporary file instead of buffering the whole
    # document in memory, then either stream that file or stamp a second copy.
    filename = doc.original_filename or f"{doc.name}.{doc.file_type or 'bin'}"
    suffix = os.path.splitext(filename)[1][:10] or ".bin"
    plain_temp = tempfile.NamedTemporaryFile(delete=False, suffix=".tmp")
    plain_temp.close()
    final_path = plain_temp.name
    try:
        with storage.object_stream(stored.object_key) as source:
            with open(plain_temp.name, "wb") as target:
                storage.decrypt_to_file(
                    owner.public_id, doc.public_id, stored.iv, source, target
                )
        if stamped:
            stamped_temp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
            stamped_temp.close()
            try:
                watermark.apply_watermark_file(
                    plain_temp.name,
                    stamped_temp.name,
                    file_type=doc.file_type,
                    mime_type=doc.mime_type,
                    text=str(settings_map["watermark_text"]),
                    style=str(settings_map["watermark_style"]),
                    opacity=int(settings_map["watermark_opacity"]),
                    size=str(settings_map["watermark_size"]),
                )
            except Exception:
                _safe_unlink(stamped_temp.name)
                raise
            os.unlink(plain_temp.name)
            final_path = stamped_temp.name
    except storage.StorageNotConfigured as exc:
        _safe_unlink(final_path)
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        _safe_unlink(final_path)
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except watermark.WatermarkUnsupported as exc:
        _safe_unlink(final_path)
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail=str(exc)
        ) from exc
    except Exception:
        _safe_unlink(final_path)
        raise

    now = utcnow()
    share.last_accessed_at = now
    if download:
        share.download_count = int(share.download_count or 0) + 1
        _audit(
            db,
            int(owner.id),
            "document.download",
            request=request,
            target_type="share",
            target_id=token,
            target_label=doc.name,
            metadata={"watermarked": stamped},
        )
    else:
        share.view_count = int(share.view_count or 0) + 1
        _audit(
            db,
            int(owner.id),
            "share.view",
            request=request,
            target_type="share",
            target_id=token,
            target_label=doc.name,
            metadata={"watermarked": stamped},
        )
    db.commit()

    ascii_name = "".join(
        ch if 32 <= ord(ch) < 127 and ch not in '"\\' else "_" for ch in filename
    )
    disposition = "attachment" if download else "inline"
    headers = dict(_NO_STORE_HEADERS)
    headers["Content-Disposition"] = (
        f"{disposition}; filename=\"{ascii_name}\"; "
        f"filename*=UTF-8''{quote(filename)}"
    )

    # FileResponse streams from disk; the temporary copy is removed after the
    # response has been sent.
    background.add_task(_safe_unlink, final_path)
    return FileResponse(
        final_path,
        media_type=(doc.mime_type or "application/octet-stream"),
        headers=headers,
    )


@public_router.post("/{token}/print")
def public_share_print(
    token: str,
    request: Request,
    x_share_access: str | None = Header(default=None, alias="X-Share-Access"),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Record a permitted print. The browser still renders the real document."""

    _throttle_public(token, request)
    # Printing counts against its own tighter bucket: it is the action an
    # attacker repeats when trying to exfiltrate a protected document.
    if not rate_limit_hit(
        f"share-print:{client_ip(request) or 'unknown'}:{token}",
        limit=10,
        window_seconds=600,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many print requests. Please try again later.",
            headers={"Retry-After": "600"},
        )
    share, doc, owner = _resolve_public(db, token)
    _require_access(
        share, x_share_access, download=False, request=request, token=token
    )
    if not bool(getattr(share, "can_print", share.allow_print)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Printing is disabled for this link.",
        )
    share.print_count = int(getattr(share, "print_count", 0) or 0) + 1
    share.last_accessed_at = utcnow()
    _audit(
        db,
        int(owner.id),
        "share.print",
        request=request,
        target_type="share",
        target_id=token,
        target_label=doc.name,
    )
    db.commit()
    return {"printed": True, "print_count": int(share.print_count)}


@public_router.get("/{token}/text")
def public_share_text(
    token: str,
    request: Request,
    x_share_access: str | None = Header(default=None, alias="X-Share-Access"),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Extracted text for Office files, which no browser can render natively."""

    _throttle_public(token, request)
    share, doc, owner = _resolve_public(db, token)
    _require_access(
        share, x_share_access, download=False, request=request, token=token
    )

    if share.watermark_enabled:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Text preview is unavailable for watermarked links. Download the watermarked file instead.",
        )

    if filetypes.preview_kind(doc.file_type, doc.mime_type) != "office":
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Text extraction is only available for Office documents.",
        )

    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")

    try:
        ciphertext = storage.get_object(stored.object_key)
        plaintext = storage.open_sealed(
            owner.public_id, doc.public_id, ciphertext, stored.iv
        )
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    try:
        text, truncated = extract.extract_office_text(plaintext, doc.file_type)
    except extract.ExtractionError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc

    share.last_accessed_at = utcnow()
    share.view_count = int(share.view_count or 0) + 1
    db.commit()

    return {
        "text": text,
        "truncated": truncated,
        "characters": len(text),
        "file_type": doc.file_type,
        "original_filename": doc.original_filename,
    }


router = owner_router
