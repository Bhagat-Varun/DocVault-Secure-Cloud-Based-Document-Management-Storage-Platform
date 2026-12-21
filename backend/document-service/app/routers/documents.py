"""Owner-scoped document endpoints backed by encrypted S3 objects."""

from __future__ import annotations

import hashlib
import re
import secrets
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import quote

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from shared.audit import client_ip, log_audit, user_agent
from shared.config import settings
from shared.database import get_db
from shared.models import (
    Document,
    DocumentCategory,
    DocumentFile,
    DocumentReminder,
    DocumentVersion,
    SharedLink,
    User,
    UserSecuritySettings,
    UserStorage,
)
from shared.security import get_current_user, utcnow

from .. import extract, filetypes, storage
from ..limits import enforce_limit
from ..schemas import (
    CategoryIn,
    CategoryOut,
    CategoryUpdate,
    DocumentListOut,
    DocumentOut,
    DocumentUpdate,
)

router = APIRouter(prefix="/api/documents", tags=["documents"])

DEFAULT_STORAGE_LIMIT = 30 * 1024 * 1024 * 1024
EXPIRING_WINDOW_DAYS = 30
TRASH_RETENTION_DAYS = 30
_ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

# Only media may be streamed inline. Everything else is fetched and decrypted
# by the viewer, so an HTML or SVG upload can never execute on our origin.
_INLINE_PREFIXES = ("image/", "audio/", "video/")
# SVG is allowed: it only ever renders inside <img>, and the sandbox CSP below
# blocks script execution if someone opens the URL directly.
_INLINE_EXCLUDED = {"text/html", "application/xhtml+xml"}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def effective_status(expiry: date | None, stored: str | None) -> str:
    if expiry is None:
        return stored if stored in {"valid", "expiring", "expired"} else "valid"
    today = utcnow().date()
    if expiry < today:
        return "expired"
    if expiry <= today + timedelta(days=EXPIRING_WINDOW_DAYS):
        return "expiring"
    return "valid"


def days_until(expiry: date | None) -> int | None:
    if expiry is None:
        return None
    return (expiry - utcnow().date()).days


def _new_public_id(db: Session) -> str:
    for _ in range(8):
        candidate = "".join(secrets.choice(_ID_ALPHABET) for _ in range(26))
        exists = db.scalar(select(Document.id).where(Document.public_id == candidate))
        if not exists:
            return candidate
    raise HTTPException(status_code=500, detail="Could not allocate a document id.")


def _purge_document(db: Session, doc: Document) -> None:
    """Delete the ciphertext, every stored version and every attached row.

    Trashing a document only flips `is_deleted`, so the S3 object and all of
    its version history stay intact for a restore. This function is only
    reached from an explicit permanent delete, and removes every S3 object
    version rather than leaving a recoverable delete marker behind.
    """

    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    object_key = stored.object_key if stored is not None else None

    versions = list(
        db.scalars(
            select(DocumentVersion).where(
                DocumentVersion.document_id == int(doc.id)
            )
        )
    )
    for version in versions:
        db.delete(version)
    if stored is not None:
        db.delete(stored)

    if object_key:
        storage.delete_object_versions(object_key)

    db.query(SharedLink).filter(SharedLink.document_id == int(doc.id)).delete(
        synchronize_session=False
    )
    db.query(DocumentReminder).filter(
        DocumentReminder.document_id == int(doc.id)
    ).delete(synchronize_session=False)
    db.delete(doc)


def _trash_retention_days(db: Session, user_id: int) -> int:
    """Use the account's retention preference, falling back to 30 days."""

    try:
        value = db.scalar(
            select(UserSecuritySettings.trash_retention_days).where(
                UserSecuritySettings.user_id == user_id
            )
        )
    except Exception:
        db.rollback()
        return TRASH_RETENTION_DAYS
    return max(1, min(365, int(value or TRASH_RETENTION_DAYS)))


def _purge_expired_trash(db: Session, user_id: int) -> int:
    """Permanently remove documents past the account's recovery window."""

    cutoff = utcnow() - timedelta(days=_trash_retention_days(db, user_id))
    rows = db.scalars(
        select(Document).where(
            Document.owner_id == user_id,
            Document.is_deleted.is_(True),
            Document.deleted_at.is_not(None),
            Document.deleted_at < cutoff,
        )
    ).all()
    for doc in rows:
        _purge_document(db, doc)
    if rows:
        db.commit()
    return len(rows)


def _clean_filename(raw: str | None) -> str:
    name = Path((raw or "").replace("\\", "/")).name
    name = "".join(ch for ch in name if ch.isprintable()).strip()
    return name[:255] or "document"


def _clean_text(value: str | None, limit: int) -> str | None:
    if value is None:
        return None
    text = value.strip()
    return text[:limit] if text else None


def _visible_categories(user_id: int):
    """Built-in categories plus the ones this account created."""

    return or_(
        DocumentCategory.user_id.is_(None),
        DocumentCategory.user_id == user_id,
    )


def _category(db: Session, slug: str | None, user_id: int) -> DocumentCategory | None:
    if not slug:
        return None
    row = db.scalar(
        select(DocumentCategory).where(
            DocumentCategory.slug == slug,
            _visible_categories(user_id),
            DocumentCategory.is_active.is_(True),
        )
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Choose a category from the list.",
        )
    return row


def _category_out(row: DocumentCategory, document_count: int = 0) -> CategoryOut:
    return CategoryOut(
        id=int(row.id),
        name=row.name,
        slug=row.slug,
        is_custom=row.user_id is not None,
        document_count=document_count,
    )


def _category_counts(db: Session, user_id: int) -> dict[int, int]:
    rows = db.execute(
        select(Document.category_id, func.count(Document.id))
        .where(
            Document.owner_id == user_id,
            Document.is_deleted.is_(False),
            Document.category_id.is_not(None),
        )
        .group_by(Document.category_id)
    ).all()
    return {int(category_id): int(count) for category_id, count in rows}


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    if not slug:
        # Non-Latin names still need a stable, unique slug.
        slug = f"category-{hashlib.sha256(name.encode('utf-8')).hexdigest()[:8]}"
    return slug[:96]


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


def _refresh_storage(db: Session, user_id: int) -> None:
    used, count = db.execute(
        select(
            func.coalesce(func.sum(Document.file_size_bytes), 0),
            func.count(Document.id),
        ).where(Document.owner_id == user_id, Document.is_deleted.is_(False))
    ).one()
    row = db.get(UserStorage, user_id)
    if row is None:
        row = UserStorage(
            user_id=user_id,
            storage_used_bytes=0,
            storage_limit_bytes=DEFAULT_STORAGE_LIMIT,
            document_count=0,
        )
        db.add(row)
    row.storage_used_bytes = int(used or 0)
    row.document_count = int(count or 0)
    row.updated_at = utcnow()


def _out(
    doc: Document,
    category_name: str | None,
    reminders_sent: list[str] | None = None,
    retention_days: int = TRASH_RETENTION_DAYS,
) -> DocumentOut:
    purge_at = (
        (doc.deleted_at + timedelta(days=retention_days)).date()
        if doc.deleted_at
        else None
    )
    return DocumentOut(
        public_id=doc.public_id,
        name=doc.name,
        category=category_name,
        issue_date=doc.issue_date,
        expiry_date=doc.expiry_date,
        status=effective_status(doc.expiry_date, doc.status),
        days_until_expiry=days_until(doc.expiry_date),
        original_filename=doc.original_filename,
        file_type=doc.file_type,
        mime_type=doc.mime_type,
        file_size_bytes=int(doc.file_size_bytes or 0),
        checksum_sha256=doc.checksum_sha256,
        description=doc.description,
        created_at=doc.created_at,
        deleted_at=doc.deleted_at,
        purge_at=purge_at,
        download_url=f"/api/documents/{doc.public_id}/download",
        reminders_sent=reminders_sent or [],
    )


def _category_map(db: Session, user_id: int) -> dict[int, str]:
    return {
        int(row.id): row.name
        for row in db.scalars(
            select(DocumentCategory).where(_visible_categories(user_id))
        )
    }


def _duplicate_matches(
    db: Session, user_id: int, filename: str, digest: str | None
) -> list[dict[str, object]]:
    """Existing documents that match this upload by content hash or filename."""

    checks = [Document.original_filename == filename]
    if digest:
        checks.append(Document.checksum_sha256 == digest)
    matches = list(
        db.scalars(
            select(Document)
            .where(
                Document.owner_id == user_id,
                Document.is_deleted.is_(False),
                or_(*checks),
            )
            .order_by(Document.updated_at.desc())
            .limit(5)
        )
    )
    out: list[dict[str, object]] = []
    for match in matches:
        out.append(
            {
                "public_id": match.public_id,
                "name": match.name,
                "original_filename": match.original_filename,
                "file_type": match.file_type,
                "file_size_bytes": int(match.file_size_bytes or 0),
                "checksum_match": bool(digest) and match.checksum_sha256 == digest,
                "filename_match": match.original_filename == filename,
                "version_count": int(
                    db.scalar(
                        select(func.count(DocumentVersion.id)).where(
                            DocumentVersion.document_id == int(match.id)
                        )
                    )
                    or 1
                ),
            }
        )
    return out


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.get("/categories", response_model=list[CategoryOut])
def list_categories(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CategoryOut]:
    rows = db.scalars(
        select(DocumentCategory)
        .where(
            _visible_categories(int(user.id)),
            DocumentCategory.is_active.is_(True),
        )
        .order_by(DocumentCategory.sort_order, DocumentCategory.id)
    )
    counts = _category_counts(db, int(user.id))
    return [_category_out(row, counts.get(int(row.id), 0)) for row in rows]


@router.post(
    "/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED
)
def create_category(
    payload: CategoryIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CategoryOut:
    uid = int(user.id)
    slug = _slugify(payload.name)
    existing = db.scalar(
        select(DocumentCategory).where(
            DocumentCategory.slug == slug,
            _visible_categories(uid),
            DocumentCategory.is_active.is_(True),
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already have a category with that name.",
        )
    last_sort = db.scalar(select(func.max(DocumentCategory.sort_order))) or 0
    row = DocumentCategory(
        user_id=uid,
        name=payload.name,
        slug=slug,
        icon="folder",
        sort_order=int(last_sort) + 1,
        is_active=True,
    )
    db.add(row)
    _audit(
        db,
        uid,
        "category.created",
        request=request,
        target_type="category",
        target_id=str(row.id),
        target_label=row.name,
    )
    db.commit()
    db.refresh(row)
    return _category_out(row)


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def update_category(
    category_id: int,
    payload: CategoryUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CategoryOut:
    """Rename a category this account created."""

    uid = int(user.id)
    row = db.scalar(
        select(DocumentCategory).where(
            DocumentCategory.id == category_id,
            DocumentCategory.user_id == uid,
        )
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Only categories you created can be renamed.",
        )

    slug = _slugify(payload.name)
    conflict = db.scalar(
        select(DocumentCategory).where(
            DocumentCategory.slug == slug,
            _visible_categories(uid),
            DocumentCategory.is_active.is_(True),
            DocumentCategory.id != category_id,
        )
    )
    if conflict is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already have a category with that name.",
        )

    row.name = payload.name
    row.slug = slug
    _audit(
        db,
        uid,
        "category.updated",
        request=request,
        target_type="category",
        target_id=str(row.id),
        target_label=row.name,
    )
    db.commit()
    db.refresh(row)
    count = _category_counts(db, uid).get(category_id, 0)
    return _category_out(row, count)


@router.delete("/categories/{category_id}")
def delete_category(
    category_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    uid = int(user.id)
    row = db.scalar(
        select(DocumentCategory).where(
            DocumentCategory.id == category_id,
            DocumentCategory.user_id == uid,
        )
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Only categories you created can be deleted.",
        )
    # Documents keep existing; they simply become uncategorised.
    db.execute(
        update(Document)
        .where(Document.owner_id == uid, Document.category_id == category_id)
        .values(category_id=None)
    )
    _audit(
        db,
        uid,
        "category.deleted",
        request=request,
        target_type="category",
        target_id=str(row.id),
        target_label=row.name,
    )
    db.delete(row)
    db.commit()
    return {"message": "Category deleted."}


@router.get("/duplicates")
def lookup_duplicates(
    filename: str = Query(min_length=1, max_length=255),
    checksum: str | None = Query(default=None, min_length=64, max_length=64),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Pre-flight check used by the upload screen before a file is sent."""

    clean = _clean_filename(filename)
    matches = _duplicate_matches(db, int(user.id), clean, checksum)
    return {"matches": matches, "has_duplicate": bool(matches)}


@router.get("/formats")
def list_formats() -> dict[str, object]:
    """Machine-readable capability list used by the upload screen."""

    return {
        "extensions": filetypes.supported_extensions(),
        "max_upload_bytes": settings.max_upload_bytes,
        "preview": ["pdf", "office", "image", "spreadsheet", "text", "audio", "video"],
    }


@router.get("", response_model=DocumentListOut)
def list_documents(
    q: str | None = Query(default=None, max_length=120),
    category: str | None = Query(default=None, max_length=60),
    doc_status: str | None = Query(default=None, alias="status", pattern="^(valid|expiring|expired)$"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentListOut:
    today = utcnow().date()
    conditions = [Document.owner_id == int(user.id), Document.is_deleted.is_(False)]
    if q:
        term = f"%{q.strip()}%"
        conditions.append(
            or_(
                Document.name.like(term),
                Document.original_filename.like(term),
                Document.description.like(term),
            )
        )
    if category:
        conditions.append(
            Document.category_id
            == select(DocumentCategory.id)
            .where(
                DocumentCategory.slug == category,
                _visible_categories(int(user.id)),
            )
            .scalar_subquery()
        )
    if doc_status == "valid":
        conditions.append(or_(Document.expiry_date.is_(None), Document.expiry_date > today + timedelta(days=EXPIRING_WINDOW_DAYS)))
    elif doc_status == "expiring":
        conditions.append(
            Document.expiry_date.is_not(None),
            Document.expiry_date >= today,
            Document.expiry_date <= today + timedelta(days=EXPIRING_WINDOW_DAYS),
        )
    elif doc_status == "expired":
        conditions.append(or_(Document.status == "expired", Document.expiry_date < today))

    total = int(
        db.scalar(select(func.count()).select_from(Document).where(*conditions)) or 0
    )
    rows = db.scalars(
        select(Document)
        .where(*conditions)
        .order_by(Document.created_at.desc(), Document.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    categories = _category_map(db, int(user.id))
    return DocumentListOut(
        documents=[_out(doc, categories.get(int(doc.category_id)) if doc.category_id else None) for doc in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/trash", response_model=list[DocumentOut])
def list_trash(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocumentOut]:
    """Soft-deleted documents, after purging anything past the retention window."""

    retention_days = _trash_retention_days(db, int(user.id))
    _purge_expired_trash(db, int(user.id))
    rows = db.scalars(
        select(Document)
        .where(Document.owner_id == int(user.id), Document.is_deleted.is_(True))
        .order_by(Document.deleted_at.desc(), Document.id.desc())
    ).all()
    categories = _category_map(db, int(user.id))
    return [
        _out(
            doc,
            categories.get(int(doc.category_id)) if doc.category_id else None,
            retention_days=retention_days,
        )
        for doc in rows
    ]


@router.delete("/trash")
def empty_trash(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    rows = db.scalars(
        select(Document).where(
            Document.owner_id == int(user.id), Document.is_deleted.is_(True)
        )
    ).all()
    for doc in rows:
        _purge_document(db, doc)
    if rows:
        _audit(db, int(user.id), "document.trash_empty")
    _refresh_storage(db, int(user.id))
    db.commit()
    return {"purged": len(rows)}


@router.post("", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
def upload_document(
    request: Request,
    file: UploadFile = File(...),
    name: str = Form(default=""),
    category: str = Form(default=""),
    issue_date: date | None = Form(default=None),
    expiry_date: date | None = Form(default=None),
    description: str = Form(default=""),
    allow_duplicate: bool = Form(default=False),
    as_version_of: str = Form(default=""),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    enforce_limit(
        "upload",
        int(user.id),
        limit=60,
        window_seconds=3600,
        message="You have uploaded a lot in the last hour. Please try again later.",
    )
    if not storage.storage_ready():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Document storage is not configured yet. Add S3_BUCKET and the AWS keys to the environment.",
        )

    if expiry_date is None and not as_version_of:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="An expiry date is required so DocVault can alert you before this document lapses.",
        )
    if issue_date and issue_date > expiry_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The issue date cannot be after the expiry date.",
        )

    category_row = _category(db, _clean_text(category, 60), int(user.id))
    filename = _clean_filename(file.filename)
    if not filename or filename == "document":
        raise HTTPException(status_code=422, detail="The uploaded file needs a name.")

    payload = file.file.read(settings.max_upload_bytes + 1)
    if not payload:
        raise HTTPException(status_code=422, detail="The uploaded file is empty.")
    if len(payload) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Files must be {settings.max_upload_bytes // (1024 * 1024)} MB or smaller.",
        )

    file_type, mime_type = filetypes.detect(payload, filename)
    digest = hashlib.sha256(payload).hexdigest()

    # Uploading a document that already exists is not silently duplicated. The
    # client is offered the choice to append it as a new version of the existing
    # document or to keep it as a separate file.
    if as_version_of:
        target = db.scalar(
            select(Document).where(
                Document.public_id == as_version_of,
                Document.owner_id == int(user.id),
                Document.is_deleted.is_(False),
            )
        )
        if target is None:
            raise HTTPException(
                status_code=404, detail="The document to version was not found."
            )
        stored = db.scalar(
            select(DocumentFile).where(DocumentFile.document_id == int(target.id))
        )
        if stored is None:
            raise HTTPException(status_code=404, detail="The stored file is missing.")

        category_row = _category(
            db, _clean_text(category, 60), int(user.id)
        )
        clean_name = _clean_text(name, 200)
        if clean_name:
            target.name = clean_name
        if category:
            target.category_id = int(category_row.id) if category_row else None
        if issue_date is not None:
            target.issue_date = issue_date
        if expiry_date is not None:
            target.expiry_date = expiry_date
        if description:
            target.description = _clean_text(description, 2000)
        if target.issue_date and target.expiry_date and target.issue_date > target.expiry_date:
            raise HTTPException(
                status_code=422,
                detail="The issue date cannot be after the expiry date.",
            )

        try:
            ciphertext, iv = storage.seal(user.public_id, target.public_id, payload)
            version_id = storage.put_object(stored.object_key, ciphertext)
        except storage.StorageNotConfigured as exc:
            db.rollback()
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except storage.StorageUnavailable as exc:
            db.rollback()
            raise HTTPException(status_code=502, detail=str(exc)) from exc

        for existing in db.scalars(
            select(DocumentVersion).where(
                DocumentVersion.document_id == int(target.id)
            )
        ):
            existing.is_current = False
        highest = db.scalar(
            select(func.max(DocumentVersion.version_number)).where(
                DocumentVersion.document_id == int(target.id)
            )
        )
        db.add(
            DocumentVersion(
                document_id=int(target.id),
                version_number=int(highest or 0) + 1,
                object_key=stored.object_key,
                storage_version_id=version_id,
                backend=settings.storage_backend,
                algorithm="aes-256-gcm",
                iv=iv,
                content_length=len(ciphertext),
                checksum_sha256=digest,
                original_filename=filename,
                file_type=file_type,
                mime_type=mime_type,
                note="Uploaded as a new version",
                created_by=int(user.id),
                is_current=True,
                created_at=utcnow(),
            )
        )
        stored.iv = iv
        stored.content_length = len(ciphertext)
        target.file_size_bytes = len(payload)
        target.checksum_sha256 = digest
        target.file_type = file_type
        target.mime_type = mime_type
        target.original_filename = filename
        target.status = effective_status(target.expiry_date, target.status)
        target.updated_at = utcnow()
        _refresh_storage(db, int(user.id))
        db.commit()
        db.refresh(target)
        return _out(target, category_row.name if category_row else None)

    if not allow_duplicate:
        matches = _duplicate_matches(db, int(user.id), filename, digest)
        if matches:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "duplicate_document",
                    "message": (
                        "This file already exists in your vault. Add it as a new "
                        "version of that document, or upload it as a separate file."
                    ),
                    "matches": matches,
                },
            )

    used = int(
        db.scalar(
            select(func.coalesce(func.sum(Document.file_size_bytes), 0)).where(
                Document.owner_id == int(user.id), Document.is_deleted.is_(False)
            )
        )
        or 0
    )
    storage_row = db.get(UserStorage, int(user.id))
    limit_bytes = (
        int(storage_row.storage_limit_bytes)
        if storage_row is not None and storage_row.storage_limit_bytes
        else DEFAULT_STORAGE_LIMIT
    )
    if used + len(payload) > limit_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="This upload would exceed your storage limit. Delete a document or upgrade your plan.",
        )

    display_name = _clean_text(name, 200) or Path(filename).stem[:200] or filename
    public_id = _new_public_id(db)
    key = storage.object_key(user.public_id, public_id)

    doc = Document(
        public_id=public_id,
        owner_id=int(user.id),
        category_id=int(category_row.id) if category_row else None,
        name=display_name,
        original_filename=filename,
        file_type=file_type,
        mime_type=mime_type,
        file_size_bytes=len(payload),
        storage_key=key,
        checksum_sha256=hashlib.sha256(payload).hexdigest(),
        issue_date=issue_date,
        expiry_date=expiry_date,
        status=effective_status(expiry_date, None),
        ocr_status="not_requested",
        description=_clean_text(description, 2000),
        is_deleted=False,
        created_at=utcnow(),
        updated_at=utcnow(),
    )
    db.add(doc)
    db.flush()

    try:
        ciphertext, iv = storage.seal(user.public_id, public_id, payload)
        version_id = storage.put_object(key, ciphertext)
    except storage.StorageNotConfigured as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    db.add(
        DocumentFile(
            document_id=int(doc.id),
            backend=settings.storage_backend,
            bucket=settings.s3_bucket if settings.storage_backend == "s3" else "local",
            object_key=key,
            algorithm="aes-256-gcm",
            iv=iv,
            content_length=len(ciphertext),
        )
    )
    db.add(
        DocumentVersion(
            document_id=int(doc.id),
            version_number=1,
            object_key=key,
            storage_version_id=version_id,
            backend=settings.storage_backend,
            algorithm="aes-256-gcm",
            iv=iv,
            content_length=len(ciphertext),
            checksum_sha256=doc.checksum_sha256,
            original_filename=filename,
            file_type=file_type,
            mime_type=mime_type,
            note="Original upload",
            created_by=int(user.id),
            is_current=True,
            created_at=utcnow(),
        )
    )
    _audit(
        db,
        int(user.id),
        "document.upload",
        request=request,
        target_type="document",
        target_id=doc.public_id,
        target_label=doc.name,
        metadata={"bytes": int(doc.file_size_bytes or 0)},
    )
    _refresh_storage(db, int(user.id))
    try:
        db.commit()
    except Exception:
        db.rollback()
        storage.delete_object(key)
        raise
    db.refresh(doc)
    return _out(doc, category_row.name if category_row else None)


@router.get("/{public_id}", response_model=DocumentOut)
def get_document(
    public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    category = db.get(DocumentCategory, int(doc.category_id)) if doc.category_id else None
    sent = list(
        db.scalars(
            select(DocumentReminder.kind).where(DocumentReminder.document_id == int(doc.id))
        )
    )
    _audit(
        db,
        user_id=int(user.id),
        action="document.view",
        request=request,
        target_type="document",
        target_id=public_id,
        target_label=doc.name,
    )
    db.commit()
    return _out(doc, category.name if category else None, sent)


@router.get("/{public_id}/download")
def download_document(
    public_id: str,
    request: Request,
    version: int | None = Query(default=None, ge=1),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    # Every download variant shares one bucket, so switching endpoints cannot
    # multiply a user's allowance.
    enforce_limit(
        "download",
        int(user.id),
        limit=300,
        window_seconds=600,
        message="Too many downloads. Please wait a moment and try again.",
    )
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    stored = db.scalar(select(DocumentFile).where(DocumentFile.document_id == int(doc.id)))
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")

    object_key, storage_version_id, iv, filename, _, _ = _version_source(
        db, doc, stored, version
    )
    try:
        ciphertext = storage.get_object(object_key, storage_version_id)
        plaintext = storage.open_sealed(user.public_id, doc.public_id, ciphertext, iv)
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    _audit(
        db,
        int(user.id),
        "document.download",
        request=request,
        target_type="document",
        target_id=public_id,
        target_label=doc.name,
        metadata={"version": version} if version else None,
    )
    db.commit()

    filename = filename or f"{doc.name}.{doc.file_type or 'bin'}"
    ascii_name = "".join(ch if 32 <= ord(ch) < 127 and ch not in '"\\' else "_" for ch in filename)
    headers = {
        "Content-Disposition": f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    }
    return Response(content=plaintext, media_type="application/octet-stream", headers=headers)


def _version_source(
    db: Session,
    doc: Document,
    stored: DocumentFile,
    version_number: int | None,
) -> tuple[str, str | None, bytes, str | None, str | None, str | None]:
    """Resolve the stored object for the current or a requested version.

    Returns (object_key, storage_version_id, iv, filename, file_type, mime_type).
    Without a version number the live current file is used.
    """

    if version_number is None:
        return (
            stored.object_key,
            None,
            stored.iv,
            doc.original_filename,
            doc.file_type,
            doc.mime_type,
        )
    version = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == int(doc.id),
            DocumentVersion.version_number == int(version_number),
        )
    )
    if version is None:
        raise HTTPException(status_code=404, detail="That version does not exist.")
    return (
        version.object_key,
        version.storage_version_id,
        version.iv,
        version.original_filename,
        version.file_type,
        version.mime_type,
    )


def _range_for(header: str | None, size: int) -> tuple[int, int] | None:
    """Parse one HTTP Range header into inclusive byte offsets."""

    if not header or not header.lower().startswith("bytes="):
        return None
    spec = header[6:].split(",")[0].strip()
    start_text, _, end_text = spec.partition("-")
    try:
        if not start_text:
            length = int(end_text)
            if length <= 0:
                return None
            return max(0, size - length), size - 1
        start = int(start_text)
        end = int(end_text) if end_text else size - 1
    except ValueError:
        return None
    if start < 0 or start >= size:
        raise HTTPException(
            status_code=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE,
            detail="The requested range is outside this file.",
            headers={"Content-Range": f"bytes */{size}"},
        )
    return start, min(end, size - 1)


@router.get("/{public_id}/inline")
def inline_document(
    public_id: str,
    request: Request,
    version: int | None = Query(default=None, ge=1),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Stream images and media inline with byte-range support.

    Text, PDF and Office files are decrypted in the viewer instead; limiting
    this endpoint to media keeps active content (HTML/SVG) off our origin.
    """

    enforce_limit(
        "inline",
        int(user.id),
        limit=600,
        window_seconds=600,
        message="Too many preview requests. Please wait a moment and try again.",
    )
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")

    stored = db.scalar(select(DocumentFile).where(DocumentFile.document_id == int(doc.id)))
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")

    object_key, storage_version_id, iv, filename, _, version_mime = _version_source(
        db, doc, stored, version
    )
    mime_type = (version_mime or "application/octet-stream").lower()
    if not mime_type.startswith(_INLINE_PREFIXES) or mime_type in _INLINE_EXCLUDED:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="This file must be opened in the document viewer.",
        )

    try:
        ciphertext = storage.get_object(object_key, storage_version_id)
        plaintext = storage.open_sealed(user.public_id, doc.public_id, ciphertext, iv)
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    size = len(plaintext)
    filename = filename or f"{doc.name}.{doc.file_type or 'bin'}"
    ascii_name = "".join(
        ch if 32 <= ord(ch) < 127 and ch not in '"\\' else "_" for ch in filename
    )
    headers = {
        "Content-Disposition": f"inline; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Accept-Ranges": "bytes",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    }

    requested = _range_for(request.headers.get("range"), size)
    if requested is None:
        headers["Content-Length"] = str(size)
        return Response(content=plaintext, media_type=mime_type, headers=headers)

    start, end = requested
    if end < start:
        raise HTTPException(
            status_code=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE,
            detail="The requested range is outside this file.",
            headers={"Content-Range": f"bytes */{size}"},
        )
    headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    headers["Content-Length"] = str(end - start + 1)
    return Response(
        content=plaintext[start : end + 1],
        status_code=status.HTTP_206_PARTIAL_CONTENT,
        media_type=mime_type,
        headers=headers,
    )


@router.get("/{public_id}/text")
def document_text(
    public_id: str,
    version: int | None = Query(default=None, ge=1),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Extracted words for Office files, which browsers cannot render."""

    enforce_limit(
        "text-extract",
        int(user.id),
        limit=120,
        window_seconds=600,
        message="Too many text extractions. Please wait a moment and try again.",
    )
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")

    stored = db.scalar(select(DocumentFile).where(DocumentFile.document_id == int(doc.id)))
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")

    object_key, storage_version_id, iv, filename, file_type, version_mime = _version_source(
        db, doc, stored, version
    )
    kind = filetypes.preview_kind(file_type, version_mime)
    if kind != "office":
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Text extraction is only needed for Office documents.",
        )

    try:
        ciphertext = storage.get_object(object_key, storage_version_id)
        plaintext = storage.open_sealed(user.public_id, doc.public_id, ciphertext, iv)
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    try:
        text, truncated = extract.extract_office_text(plaintext, file_type)
    except extract.ExtractionError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc

    return {
        "text": text,
        "truncated": truncated,
        "characters": len(text),
        "file_type": file_type,
        "original_filename": filename,
    }


@router.post("/{public_id}/restore", response_model=DocumentOut)
def restore_document(
    public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(True),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="That document is not in the trash.")
    doc.is_deleted = False
    doc.deleted_at = None
    doc.updated_at = utcnow()
    _audit(
        db,
        int(user.id),
        "document.restore",
        request=request,
        target_type="document",
        target_id=public_id,
        target_label=doc.name,
    )
    _refresh_storage(db, int(user.id))
    db.commit()
    db.refresh(doc)
    category = db.get(DocumentCategory, int(doc.category_id)) if doc.category_id else None
    return _out(doc, category.name if category else None)


@router.delete("/{public_id}/purge")
def purge_document(
    public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(True),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="That document is not in the trash.")
    purged_name = doc.name
    _purge_document(db, doc)
    _audit(
        db,
        int(user.id),
        "document.purge",
        request=request,
        target_type="document",
        target_id=public_id,
        target_label=purged_name,
    )
    _refresh_storage(db, int(user.id))
    db.commit()
    return {"message": "Document deleted permanently."}


@router.patch("/{public_id}", response_model=DocumentOut)
def update_document(
    public_id: str,
    payload: DocumentUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")

    provided = payload.model_fields_set
    if "name" in provided:
        if not payload.name or not payload.name.strip():
            raise HTTPException(status_code=422, detail="The document name cannot be empty.")
        doc.name = _clean_text(payload.name, 200) or doc.name
    if "description" in provided:
        doc.description = _clean_text(payload.description, 2000)
    if "category" in provided:
        category_row = _category(db, _clean_text(payload.category, 60), int(user.id))
        doc.category_id = int(category_row.id) if category_row else None
    if "issue_date" in provided:
        doc.issue_date = payload.issue_date
    if "expiry_date" in provided:
        if payload.expiry_date is None:
            raise HTTPException(
                status_code=422,
                detail="An expiry date is required for reminder tracking.",
            )
        doc.expiry_date = payload.expiry_date
    if doc.issue_date and doc.expiry_date and doc.issue_date > doc.expiry_date:
        raise HTTPException(status_code=422, detail="The issue date cannot be after the expiry date.")

    doc.status = effective_status(doc.expiry_date, doc.status)
    doc.updated_at = utcnow()
    # Metadata edits stay attached to the current version: the file is the same,
    # so no new version is created and no history entry is rewritten.
    current = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == int(doc.id),
            DocumentVersion.is_current.is_(True),
        )
    )
    if current is not None:
        current.original_filename = doc.original_filename
        current.file_type = doc.file_type
        current.mime_type = doc.mime_type
    actions = []
    if "name" in provided:
        actions.append("document.rename")
    if "category" in provided:
        actions.append("document.move")
    for audit_action in actions:
        _audit(
            db,
            user_id=int(user.id),
            action=audit_action,
            request=request,
            target_type="document",
            target_id=public_id,
            target_label=doc.name,
            metadata={"category": category_row.name if category_row else None} if audit_action == "document.move" else None,
        )
    db.commit()
    db.refresh(doc)
    category = db.get(DocumentCategory, int(doc.category_id)) if doc.category_id else None
    return _out(doc, category.name if category else None)


@router.delete("/{public_id}")
def delete_document(
    public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    doc.is_deleted = True
    doc.deleted_at = utcnow()
    doc.updated_at = utcnow()
    _audit(
        db,
        int(user.id),
        "document.delete",
        request=request,
        target_type="document",
        target_id=public_id,
        target_label=doc.name,
    )
    _refresh_storage(db, int(user.id))
    db.commit()
    return {"message": "Document moved to trash."}
