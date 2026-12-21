"""In-browser content editing for text, Word and Excel documents.

A save rebuilds the file from the submitted content and encrypts it. The caller
chooses how it is stored:

* ``mode="overwrite"`` replaces the current version's stored content and keeps
older versions restorable;
* ``mode="new_version"`` keeps the current version untouched and appends a new
``document_versions`` row.

Layout fidelity is intentionally best effort:

* plain text, Markdown, CSV and source files are edited as text;
* DOCX paragraphs can be rewritten (paragraph styles and tables are kept);
* XLSX cell values can be rewritten (untouched cells and formatting are kept).

PDF, PowerPoint, images and media are not editable here; the UI points the
owner at uploading a new version instead.
"""

from __future__ import annotations

import hashlib
import io
import json
import re
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from shared.config import settings
from shared.database import get_db
from shared.models import Document, DocumentFile, DocumentVersion, User
from shared.security import get_current_user, utcnow

from .. import filetypes, storage
from ..limits import enforce_limit
from .documents import _refresh_storage
from .sharing import _audit, _require_access, _resolve_public

router = APIRouter(prefix="/api/documents", tags=["editing"])
public_router = APIRouter(prefix="/api/public/shares", tags=["public-editing"])

TEXT_LIMIT = 2_000_000
MAX_PARAGRAPHS = 5_000
MAX_SHEETS = 20
MAX_ROWS = 500
MAX_COLUMNS = 60

_DOCX_TYPES = {"docx", "docm"}
_XLSX_TYPES = {"xlsx", "xlsm"}
_NUMBER_RE = re.compile(r"^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$")


class SheetIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    rows: list[list[str | int | float | None]] = Field(default_factory=list)


class EditorSaveIn(BaseModel):
    text: str | None = None
    paragraphs: list[str] | None = None
    sheets: list[SheetIn] | None = None
    # "overwrite" replaces the current file; "new_version" keeps it and
    # appends a version. New version is the safe default for API callers.
    mode: Literal["overwrite", "new_version"] = "new_version"


class ShareIdentityIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=200)


_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _identity(raw: str | None) -> ShareIdentityIn:
    """Anonymous editors must identify themselves before any edit request."""

    if not raw:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Enter your name and email before editing.",
        )
    try:
        identity = ShareIdentityIn.model_validate(json.loads(raw))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Enter your name and email before editing.",
        ) from exc
    if not _EMAIL_RE.match(identity.email.strip()):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Enter a valid email address.",
        )
    return ShareIdentityIn(name=identity.name.strip(), email=identity.email.strip())


def _kind(doc: Document) -> str:
    file_type = (doc.file_type or "").lower()
    if file_type in _DOCX_TYPES:
        return "docx"
    if file_type in _XLSX_TYPES:
        return "xlsx"
    if filetypes.preview_kind(doc.file_type, doc.mime_type) in {"text", "spreadsheet"}:
        return "text"
    return "unsupported"


def _load_plain(owner: User, doc: Document, stored: DocumentFile) -> bytes:
    try:
        ciphertext = storage.get_object(stored.object_key)
        return storage.open_sealed(
            owner.public_id, doc.public_id, ciphertext, stored.iv
        )
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


def _decode_text(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def _docx_state(data: bytes) -> dict[str, object]:
    try:
        from docx import Document as DocxDocument
    except ImportError as exc:  # pragma: no cover - dependency is pinned
        raise HTTPException(status_code=503, detail="The Word editor is unavailable.") from exc

    try:
        document = DocxDocument(io.BytesIO(data))
    except Exception as exc:
        raise HTTPException(
            status_code=422,
            detail="This Word file could not be opened for editing.",
        ) from exc

    paragraphs = [paragraph.text for paragraph in document.paragraphs][:MAX_PARAGRAPHS]
    return {
        "kind": "docx",
        "editable": True,
        "paragraphs": paragraphs,
        "truncated": len(document.paragraphs) > MAX_PARAGRAPHS,
        "file_type": "docx",
    }


def _xlsx_state(data: bytes) -> dict[str, object]:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:  # pragma: no cover - dependency is pinned
        raise HTTPException(status_code=503, detail="The Excel editor is unavailable.") from exc

    try:
        workbook = load_workbook(io.BytesIO(data), data_only=False)
    except Exception as exc:
        raise HTTPException(
            status_code=422,
            detail="This Excel file could not be opened for editing.",
        ) from exc

    sheets: list[dict[str, object]] = []
    for worksheet in workbook.worksheets[:MAX_SHEETS]:
        max_row = min(int(worksheet.max_row or 1), MAX_ROWS)
        max_column = min(int(worksheet.max_column or 1), MAX_COLUMNS)
        rows: list[list[str]] = []
        for row_index in range(1, max_row + 1):
            row: list[str] = []
            for column_index in range(1, max_column + 1):
                value = worksheet.cell(row=row_index, column=column_index).value
                row.append("" if value is None else str(value))
            rows.append(row)
        sheets.append({"name": worksheet.title, "rows": rows})

    return {
        "kind": "xlsx",
        "editable": True,
        "sheets": sheets,
        "truncated": len(workbook.worksheets) > MAX_SHEETS
        or any(int(ws.max_row or 1) > MAX_ROWS or int(ws.max_column or 1) > MAX_COLUMNS for ws in workbook.worksheets),
        "file_type": "xlsx",
    }


def _editor_state(owner: User, doc: Document, stored: DocumentFile) -> dict[str, object]:
    kind = _kind(doc)
    if kind == "unsupported":
        return {
            "kind": "unsupported",
            "editable": False,
            "file_type": doc.file_type,
            "message": (
                "This format cannot be edited in the browser. Upload a new "
                "version of the document instead."
            ),
        }

    data = _load_plain(owner, doc, stored)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="This document is too large to edit here.")

    if kind == "docx":
        return _docx_state(data)
    if kind == "xlsx":
        return _xlsx_state(data)
    return {
        "kind": "text",
        "editable": True,
        "text": _decode_text(data)[:TEXT_LIMIT],
        "truncated": len(data) > TEXT_LIMIT,
        "file_type": doc.file_type,
        "original_filename": doc.original_filename,
    }


def _docx_bytes(payload: EditorSaveIn, current: bytes) -> bytes:
    from docx import Document as DocxDocument

    document = DocxDocument(io.BytesIO(current))
    paragraphs = list(payload.paragraphs or [])
    if len(paragraphs) > MAX_PARAGRAPHS:
        raise HTTPException(status_code=422, detail="That is too many paragraphs to save.")

    existing = document.paragraphs
    for index, text in enumerate(paragraphs):
        value = str(text)[:20_000]
        if index < len(existing):
            existing[index].text = value
        else:
            document.add_paragraph(value)

    # Fewer paragraphs than before: drop the trailing ones the editor removed.
    if len(paragraphs) < len(existing):
        for paragraph in existing[len(paragraphs):]:
            element = paragraph._element
            element.getparent().remove(element)

    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _cell_value(value: str | int | float | None):
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return value
    text = str(value)
    if text == "":
        return None
    if text.startswith("="):
        return text
    stripped = text.strip()
    if _NUMBER_RE.match(stripped):
        try:
            number = float(stripped)
        except ValueError:
            return text
        return int(number) if number.is_integer() and "." not in stripped else number
    return text


def _xlsx_bytes(payload: EditorSaveIn, current: bytes) -> bytes:
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(current))
    sheets = list(payload.sheets or [])
    if not sheets:
        raise HTTPException(status_code=422, detail="Keep at least one sheet.")
    if len(sheets) > MAX_SHEETS:
        raise HTTPException(status_code=422, detail="That is too many sheets to save.")

    for sheet in sheets:
        if sheet.name in workbook.sheetnames:
            worksheet = workbook[sheet.name]
        else:
            worksheet = workbook.create_sheet(sheet.name)
        rows = sheet.rows[:MAX_ROWS]
        for row_index, row in enumerate(rows, start=1):
            for column_index, value in enumerate(row[:MAX_COLUMNS], start=1):
                worksheet.cell(row=row_index, column=column_index).value = _cell_value(value)

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _refresh_version(
    db: Session,
    owner: User,
    doc: Document,
    stored: DocumentFile,
    plaintext: bytes,
    note: str,
    editor_id: int | None,
) -> DocumentVersion:
    try:
        ciphertext, iv = storage.seal(owner.public_id, doc.public_id, plaintext)
        version_id = storage.put_object(stored.object_key, ciphertext)
    except storage.StorageNotConfigured as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        db.rollback()
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    for existing in db.scalars(
        select(DocumentVersion).where(DocumentVersion.document_id == int(doc.id))
    ):
        existing.is_current = False

    highest = db.scalar(
        select(func.max(DocumentVersion.version_number)).where(
            DocumentVersion.document_id == int(doc.id)
        )
    )
    digest = hashlib.sha256(plaintext).hexdigest()
    version = DocumentVersion(
        document_id=int(doc.id),
        version_number=int(highest or 0) + 1,
        object_key=stored.object_key,
        storage_version_id=version_id,
        backend=settings.storage_backend,
        algorithm="aes-256-gcm",
        iv=iv,
        content_length=len(ciphertext),
        checksum_sha256=digest,
        original_filename=doc.original_filename,
        file_type=doc.file_type,
        mime_type=doc.mime_type,
        note=note[:255],
        created_by=editor_id,
        is_current=True,
        created_at=utcnow(),
    )
    db.add(version)
    stored.iv = iv
    stored.content_length = len(ciphertext)
    doc.file_size_bytes = len(plaintext)
    doc.checksum_sha256 = digest
    doc.updated_at = utcnow()
    _refresh_storage(db, int(owner.id))
    db.commit()
    db.refresh(version)
    return version


def _overwrite_version(
    db: Session,
    owner: User,
    doc: Document,
    stored: DocumentFile,
    plaintext: bytes,
    note: str,
    editor_id: int | None,
) -> DocumentVersion:
    """Replace the content of the current version, keeping older rows intact."""

    current = db.scalar(
        select(DocumentVersion)
        .where(
            DocumentVersion.document_id == int(doc.id),
            DocumentVersion.is_current.is_(True),
        )
        .order_by(DocumentVersion.version_number.desc())
    )
    if current is None:
        # A document from before version tracking: create its first version row
        # instead of silently failing to overwrite anything.
        return _refresh_version(db, owner, doc, stored, plaintext, note, editor_id)

    try:
        ciphertext, iv = storage.seal(owner.public_id, doc.public_id, plaintext)
        version_id = storage.put_object(stored.object_key, ciphertext)
    except storage.StorageNotConfigured as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        db.rollback()
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    digest = hashlib.sha256(plaintext).hexdigest()
    # The row keeps its version number; only its stored content changes.
    current.storage_version_id = version_id
    current.iv = iv
    current.content_length = len(ciphertext)
    current.checksum_sha256 = digest
    current.note = note[:255]
    current.created_by = editor_id
    current.created_at = utcnow()
    stored.iv = iv
    stored.content_length = len(ciphertext)
    doc.file_size_bytes = len(plaintext)
    doc.checksum_sha256 = digest
    doc.updated_at = utcnow()
    _refresh_storage(db, int(owner.id))
    db.commit()
    db.refresh(current)
    return current


def _save_content(
    db: Session,
    owner: User,
    doc: Document,
    stored: DocumentFile,
    payload: EditorSaveIn,
    note: str,
    editor_id: int | None = None,
) -> dict[str, object]:
    kind = _kind(doc)
    if kind == "unsupported":
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="This format cannot be edited in the browser.",
        )

    current = _load_plain(owner, doc, stored)
    if kind == "docx":
        if payload.paragraphs is None:
            raise HTTPException(status_code=422, detail="Send the edited paragraphs.")
        updated = _docx_bytes(payload, current)
    elif kind == "xlsx":
        if payload.sheets is None:
            raise HTTPException(status_code=422, detail="Send the edited sheets.")
        updated = _xlsx_bytes(payload, current)
    else:
        if payload.text is None:
            raise HTTPException(status_code=422, detail="Send the edited text.")
        if len(payload.text) > TEXT_LIMIT:
            raise HTTPException(
                status_code=413, detail="That text is too large to save here."
            )
        updated = payload.text.encode("utf-8")

    if len(updated) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Edited files must be {settings.max_upload_bytes // (1024 * 1024)} MB or smaller.",
        )

    actor_id = int(owner.id) if editor_id is None else int(editor_id)
    if payload.mode == "overwrite":
        version = _overwrite_version(
            db, owner, doc, stored, updated, note, editor_id=actor_id
        )
        message = (
            "Saved changes to the existing file "
            f"(version {int(version.version_number)})."
        )
    else:
        version = _refresh_version(
            db, owner, doc, stored, updated, note, editor_id=actor_id
        )
        message = f"Saved as version {int(version.version_number)}."
    return {
        "saved": True,
        "mode": payload.mode,
        "version_number": int(version.version_number),
        "size_bytes": len(updated),
        "message": message,
    }


def _owned(db: Session, user: User, public_id: str) -> tuple[Document, DocumentFile]:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")
    return doc, stored


def _require_edit(
    share,
    access_token: str | None,
    *,
    request: Request | None = None,
    token: str | None = None,
) -> None:
    _require_access(share, access_token, download=False, request=request, token=token)
    if not bool(getattr(share, "can_edit", False)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This share link does not allow editing.",
        )


@router.get("/{public_id}/editor")
def get_editor(
    public_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    doc, stored = _owned(db, user, public_id)
    return _editor_state(user, doc, stored)


@router.put("/{public_id}/content")
def save_content(
    public_id: str,
    payload: EditorSaveIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    enforce_limit(
        "edit-save",
        int(user.id),
        limit=60,
        window_seconds=600,
        message="Too many saves. Please wait a moment and try again.",
    )
    doc, stored = _owned(db, user, public_id)
    return _save_content(
        db, user, doc, stored, payload, note="Edited in DocVault", editor_id=int(user.id)
    )


@public_router.get("/{token}/editor")
def public_editor(
    token: str,
    request: Request,
    x_share_access: str | None = Header(default=None, alias="X-Share-Access"),
    x_share_identity: str | None = Header(default=None, alias="X-Share-Identity"),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    share, doc, owner = _resolve_public(db, token)
    _require_edit(share, x_share_access, request=request, token=token)
    identity = _identity(x_share_identity)
    _audit(
        db,
        int(owner.id),
        "share.edit_open",
        request=request,
        target_type="share",
        target_id=token,
        target_label=doc.name,
        metadata={"name": identity.name, "email": identity.email},
    )
    db.commit()
    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")
    return _editor_state(owner, doc, stored)


@public_router.put("/{token}/content")
def public_save_content(
    token: str,
    payload: EditorSaveIn,
    request: Request,
    x_share_access: str | None = Header(default=None, alias="X-Share-Access"),
    x_share_identity: str | None = Header(default=None, alias="X-Share-Identity"),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    # Rebuilding a DOCX/XLSX on every anonymous request is expensive, and the
    # shared link is public, so cap saves per link token.
    enforce_limit(
        "edit-save-share",
        token[:32],
        limit=30,
        window_seconds=600,
        message="Too many saves on this link. Please wait a moment and try again.",
    )
    share, doc, owner = _resolve_public(db, token)
    _require_edit(share, x_share_access, request=request, token=token)
    identity = _identity(x_share_identity)
    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")

    result = _save_content(
        db,
        owner,
        doc,
        stored,
        payload,
        note=f"Edited via shared link by {identity.name} <{identity.email}>",
    )
    share.edit_count = int(getattr(share, "edit_count", 0) or 0) + 1
    share.last_accessed_at = utcnow()
    _audit(
        db,
        int(owner.id),
        "share.edit",
        request=request,
        target_type="share",
        target_id=token,
        target_label=doc.name,
        metadata={
            "name": identity.name,
            "email": identity.email,
            "version": result.get("version_number"),
        },
    )
    db.commit()
    return result


__all__ = ["router", "public_router"]
