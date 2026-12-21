"""Document version history backed by immutable S3 object versions.

Every upload, replacement and restore appends a `document_versions` row. The
current version is what normal document endpoints serve; older versions can be
downloaded, restored as a new version, or deleted individually.
"""

from __future__ import annotations

import hashlib
from pathlib import Path
from urllib.parse import quote

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Response,
    UploadFile,
)
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from shared.config import settings
from shared.database import get_db
from shared.models import Document, DocumentFile, DocumentVersion, User
from shared.security import get_current_user, utcnow

from .. import filetypes, storage
from ..limits import enforce_limit
from ..schemas import (
    DocumentVersionListOut,
    DocumentVersionOut,
    VersionOverviewItem,
)

router = APIRouter(prefix="/api/documents", tags=["versions"])


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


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


def _stored(db: Session, doc: Document) -> DocumentFile:
    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")
    return stored


def _version_out(version: DocumentVersion) -> DocumentVersionOut:
    return DocumentVersionOut(
        version_number=int(version.version_number),
        is_current=bool(version.is_current),
        content_length=int(version.content_length or 0),
        checksum_sha256=version.checksum_sha256,
        original_filename=version.original_filename,
        file_type=version.file_type,
        mime_type=version.mime_type,
        note=version.note,
        created_at=version.created_at,
    )


def _version_rows(db: Session, doc: Document, stored: DocumentFile) -> list[DocumentVersion]:
    """Return the version history, seeding version 1 for older documents."""

    rows = list(
        db.scalars(
            select(DocumentVersion)
            .where(DocumentVersion.document_id == int(doc.id))
            .order_by(DocumentVersion.version_number.desc())
        )
    )
    if not rows:
        seed = DocumentVersion(
            document_id=int(doc.id),
            version_number=1,
            object_key=stored.object_key,
            storage_version_id=None,
            backend=stored.backend,
            algorithm=stored.algorithm,
            iv=stored.iv,
            content_length=int(stored.content_length or 0),
            checksum_sha256=doc.checksum_sha256,
            original_filename=doc.original_filename,
            file_type=doc.file_type,
            mime_type=doc.mime_type,
            note="Original upload",
            created_by=int(doc.owner_id),
            is_current=True,
            created_at=doc.created_at or utcnow(),
        )
        db.add(seed)
        db.commit()
        db.refresh(seed)
        return [seed]
    if not any(row.is_current for row in rows):
        rows[0].is_current = True
        db.commit()
    return rows


def _next_version_number(db: Session, doc: Document) -> int:
    highest = db.scalar(
        select(func.max(DocumentVersion.version_number)).where(
            DocumentVersion.document_id == int(doc.id)
        )
    )
    return int(highest or 0) + 1


def _mark_current(db: Session, doc: Document, version: DocumentVersion) -> None:
    for row in db.scalars(
        select(DocumentVersion).where(DocumentVersion.document_id == int(doc.id))
    ):
        row.is_current = int(row.id) == int(version.id)
    db.flush()


def _clean_filename(raw: str | None) -> str:
    name = Path((raw or "").replace("\\", "/")).name
    name = "".join(ch for ch in name if ch.isprintable()).strip()
    return name[:255] or "document"


def _apply_current_file(
    doc: Document,
    stored: DocumentFile,
    *,
    plaintext: bytes,
    ciphertext: bytes,
    iv: bytes,
    filename: str,
    file_type: str | None,
    mime_type: str | None,
) -> None:
    stored.iv = iv
    stored.content_length = len(ciphertext)
    doc.file_size_bytes = len(plaintext)
    doc.checksum_sha256 = hashlib.sha256(plaintext).hexdigest()
    doc.original_filename = filename
    if file_type:
        doc.file_type = file_type
    if mime_type:
        doc.mime_type = mime_type
    doc.updated_at = utcnow()


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.get("/versions/status")
def versioning_status() -> dict[str, object]:
    return {
        "backend": storage.current_backend(),
        "versioning": storage.versioning_status(),
        "enabled_by_default": settings.document_versioning_enabled,
    }


@router.get("/versions/overview", response_model=list[VersionOverviewItem])
def versions_overview(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[VersionOverviewItem]:
    docs = list(
        db.scalars(
            select(Document)
            .where(Document.owner_id == int(user.id), Document.is_deleted.is_(False))
            .order_by(Document.updated_at.desc(), Document.id.desc())
            .limit(200)
        )
    )
    if not docs:
        return []
    grouped: dict[int, list[DocumentVersion]] = {}
    for row in db.scalars(
        select(DocumentVersion).where(
            DocumentVersion.document_id.in_([int(doc.id) for doc in docs])
        )
    ):
        grouped.setdefault(int(row.document_id), []).append(row)

    items: list[VersionOverviewItem] = []
    for doc in docs:
        rows = grouped.get(int(doc.id), [])
        current = max(rows, key=lambda row: row.version_number) if rows else None
        items.append(
            VersionOverviewItem(
                public_id=doc.public_id,
                name=doc.name,
                file_type=doc.file_type,
                version_count=max(1, len(rows)),
                current_version=int(current.version_number) if current else 1,
                current_size=int(current.content_length) if current else int(doc.file_size_bytes or 0),
                latest_at=(
                    max(row.created_at for row in rows if row.created_at)
                    if rows
                    else doc.updated_at
                ),
            )
        )
    return items


@router.get("/{public_id}/versions", response_model=DocumentVersionListOut)
def list_versions(
    public_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentVersionListOut:
    doc = _owned_document(db, user, public_id)
    stored = _stored(db, doc)
    rows = _version_rows(db, doc, stored)
    return DocumentVersionListOut(
        document_public_id=doc.public_id,
        document_name=doc.name,
        versioning=storage.versioning_status(),
        total=len(rows),
        versions=[_version_out(row) for row in rows],
    )


@router.post("/{public_id}/versions", response_model=DocumentVersionOut, status_code=201)
def upload_version(
    public_id: str,
    file: UploadFile = File(...),
    note: str = Form(default=""),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentVersionOut:
    if not storage.storage_ready():
        raise HTTPException(
            status_code=503,
            detail="Document storage is not configured yet. Add S3_BUCKET and the AWS keys.",
        )
    doc = _owned_document(db, user, public_id)
    stored = _stored(db, doc)
    _version_rows(db, doc, stored)

    filename = _clean_filename(file.filename)
    payload = file.file.read(settings.max_upload_bytes + 1)
    if not payload:
        raise HTTPException(status_code=422, detail="The uploaded file is empty.")
    if len(payload) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Files must be {settings.max_upload_bytes // (1024 * 1024)} MB or smaller.",
        )
    file_type, mime_type = filetypes.detect(payload, filename)

    try:
        ciphertext, iv = storage.seal(user.public_id, doc.public_id, payload)
        version_id = storage.put_object(stored.object_key, ciphertext)
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    version = DocumentVersion(
        document_id=int(doc.id),
        version_number=_next_version_number(db, doc),
        object_key=stored.object_key,
        storage_version_id=version_id,
        backend=stored.backend,
        algorithm="aes-256-gcm",
        iv=iv,
        content_length=len(ciphertext),
        checksum_sha256=hashlib.sha256(payload).hexdigest(),
        original_filename=filename,
        file_type=file_type,
        mime_type=mime_type,
        note=(note or "").strip()[:255] or "New version uploaded",
        created_by=int(user.id),
        is_current=True,
        created_at=utcnow(),
    )
    db.add(version)
    db.flush()
    _mark_current(db, doc, version)
    _apply_current_file(
        doc,
        stored,
        plaintext=payload,
        ciphertext=ciphertext,
        iv=iv,
        filename=filename,
        file_type=file_type,
        mime_type=mime_type,
    )
    db.commit()
    db.refresh(version)
    return _version_out(version)


@router.get("/{public_id}/versions/{version_number}/download")
def download_version(
    public_id: str,
    version_number: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    # Shared bucket with the current-version download endpoint.
    enforce_limit(
        "download",
        int(user.id),
        limit=300,
        window_seconds=600,
        message="Too many downloads. Please wait a moment and try again.",
    )
    doc = _owned_document(db, user, public_id)
    stored = _stored(db, doc)
    _version_rows(db, doc, stored)
    version = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == int(doc.id),
            DocumentVersion.version_number == version_number,
        )
    )
    if version is None:
        raise HTTPException(status_code=404, detail="That version does not exist.")
    try:
        ciphertext = storage.get_object(
            version.object_key, version.storage_version_id
        )
        plaintext = storage.open_sealed(
            user.public_id, doc.public_id, ciphertext, version.iv
        )
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    filename = version.original_filename or doc.original_filename or "document"
    named = f"v{version_number}-{filename}"
    ascii_name = "".join(
        ch if 32 <= ord(ch) < 127 and ch not in '"\\' else "_" for ch in named
    )
    return Response(
        content=plaintext,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": (
                f"attachment; filename=\"{ascii_name}\"; "
                f"filename*=UTF-8''{quote(named)}"
            ),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.post("/{public_id}/versions/{version_number}/restore", response_model=DocumentVersionOut)
def restore_version(
    public_id: str,
    version_number: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentVersionOut:
    doc = _owned_document(db, user, public_id)
    stored = _stored(db, doc)
    _version_rows(db, doc, stored)
    source = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == int(doc.id),
            DocumentVersion.version_number == version_number,
        )
    )
    if source is None:
        raise HTTPException(status_code=404, detail="That version does not exist.")
    if source.is_current:
        raise HTTPException(status_code=409, detail="That version is already current.")

    try:
        ciphertext = storage.get_object(source.object_key, source.storage_version_id)
        plaintext = storage.open_sealed(
            user.public_id, doc.public_id, ciphertext, source.iv
        )
        new_ciphertext, new_iv = storage.seal(user.public_id, doc.public_id, plaintext)
        new_version_id = storage.put_object(stored.object_key, new_ciphertext)
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    filename = source.original_filename or doc.original_filename or "document"
    version = DocumentVersion(
        document_id=int(doc.id),
        version_number=_next_version_number(db, doc),
        object_key=stored.object_key,
        storage_version_id=new_version_id,
        backend=stored.backend,
        algorithm="aes-256-gcm",
        iv=new_iv,
        content_length=len(new_ciphertext),
        checksum_sha256=hashlib.sha256(plaintext).hexdigest(),
        original_filename=filename,
        file_type=source.file_type or doc.file_type,
        mime_type=source.mime_type or doc.mime_type,
        note=f"Restored from version {version_number}",
        created_by=int(user.id),
        is_current=True,
        created_at=utcnow(),
    )
    db.add(version)
    db.flush()
    _mark_current(db, doc, version)
    _apply_current_file(
        doc,
        stored,
        plaintext=plaintext,
        ciphertext=new_ciphertext,
        iv=new_iv,
        filename=filename,
        file_type=source.file_type,
        mime_type=source.mime_type,
    )
    db.commit()
    db.refresh(version)
    return _version_out(version)


@router.delete("/{public_id}/versions/{version_number}")
def delete_version(
    public_id: str,
    version_number: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    doc = _owned_document(db, user, public_id)
    stored = _stored(db, doc)
    _version_rows(db, doc, stored)
    version = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == int(doc.id),
            DocumentVersion.version_number == version_number,
        )
    )
    if version is None:
        raise HTTPException(status_code=404, detail="That version does not exist.")
    if version.is_current:
        raise HTTPException(
            status_code=409,
            detail="The current version cannot be deleted. Restore an older one first.",
        )
    storage.delete_object_version(version.object_key, version.storage_version_id)
    db.delete(version)
    db.commit()
    return {"message": f"Version {version_number} deleted."}
