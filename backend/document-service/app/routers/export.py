"""Streaming ZIP export of a user's documents."""

from __future__ import annotations

import csv
import io
import os
import tempfile
import zipfile

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from shared.audit import EXPORT_MAX_DOCUMENTS, client_ip, log_audit, user_agent
from shared.database import get_db
from shared.models import Document, DocumentCategory, DocumentFile, User
from shared.ratelimit import hit
from shared.security import get_current_user, utcnow

from .. import storage
from ..schemas import DocumentExportIn

router = APIRouter(prefix="/api/documents", tags=["export"])


def _safe_name(name: str) -> str:
    name = (name or "file").replace("\\", "/").split("/")[-1]
    name = name.replace("..", "")
    name = "".join(ch for ch in name if ch.isprintable() and ch not in '<>:"|?*')
    return name.strip() or "file"


def _unique_path(used: set[str], folder: str, name: str) -> str:
    base = f"{folder}/{name}" if folder else name
    if base not in used:
        used.add(base)
        return base
    stem, suffix = os.path.splitext(name)
    counter = 1
    while True:
        candidate = f"{stem} ({counter}){suffix}"
        full = f"{folder}/{candidate}" if folder else candidate
        if full not in used:
            used.add(full)
            return full
        counter += 1


def _csv_cell(value) -> str:
    text = "" if value is None else str(value)
    if text.lstrip()[:1] in ("=", "+", "-", "@"):
        return "'" + text
    return text


@router.post("/export")
def export_documents(
    payload: DocumentExportIn,
    request: Request,
    background: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    if not hit(f"export:user:{int(user.id)}", limit=5, window_seconds=600):
        raise HTTPException(status_code=429, detail="Too many exports. Try again in a few minutes.")

    if payload.all:
        docs = list(
            db.scalars(
                select(Document).where(
                    Document.owner_id == int(user.id),
                    Document.is_deleted.is_(False),
                )
            )
        )
    else:
        ids = payload.ids or []
        if not ids:
            raise HTTPException(status_code=400, detail="Select at least one document.")
        docs = []
        for public_id in ids:
            doc = db.scalar(
                select(Document).where(
                    Document.public_id == public_id,
                    Document.owner_id == int(user.id),
                    Document.is_deleted.is_(False),
                )
            )
            if doc is None:
                raise HTTPException(status_code=403, detail="One or more documents could not be exported.")
            docs.append(doc)

    if len(docs) > EXPORT_MAX_DOCUMENTS:
        raise HTTPException(
            status_code=400,
            detail=f"You can export at most {EXPORT_MAX_DOCUMENTS} documents at once. Select fewer files.",
        )

    category_map = {}
    for doc in docs:
        if doc.category_id:
            cat = db.get(DocumentCategory, int(doc.category_id))
            category_map[int(doc.id)] = cat.name if cat else None

    temp = tempfile.NamedTemporaryFile(delete=False, suffix=".zip")
    temp.close()
    used_paths: set[str] = set()
    unavailable: list[str] = []

    try:
        with zipfile.ZipFile(temp.name, "w", zipfile.ZIP_DEFLATED) as archive:
            for doc in docs:
                folder = ""
                category_name = category_map.get(int(doc.id))
                if category_name:
                    folder = _safe_name(category_name)
                original = doc.original_filename or f"{doc.name}.{doc.file_type or 'bin'}"
                entry_name = _unique_path(used_paths, folder, _safe_name(original))

                stored = db.scalar(
                    select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
                )
                try:
                    if stored is None:
                        raise FileNotFoundError("missing")
                    ciphertext = storage.get_object(stored.object_key)
                    plaintext = storage.open_sealed(user.public_id, doc.public_id, ciphertext, stored.iv)
                    archive.writestr(entry_name, plaintext)
                except Exception:
                    unavailable.append(doc.name)
                    manifest_name = f"{_safe_name(doc.name)}.unavailable.txt"
                    full = _unique_path(used_paths, folder, manifest_name)
                    archive.writestr(full, "File unavailable in storage.")

            # manifest.csv
            manifest = io.StringIO()
            writer = csv.writer(manifest)
            writer.writerow(["Name", "Category", "Size", "Upload date", "Expiry date"])
            for doc in docs:
                writer.writerow(
                    [
                        _csv_cell(doc.name),
                        _csv_cell(category_map.get(int(doc.id))),
                        _csv_cell(doc.file_size_bytes),
                        _csv_cell(doc.created_at.isoformat() if doc.created_at else ""),
                        _csv_cell(doc.expiry_date.isoformat() if doc.expiry_date else ""),
                    ]
                )
            if unavailable:
                writer.writerow([])
                writer.writerow(["Unavailable files"])
                for name in unavailable:
                    writer.writerow([_csv_cell(name)])
            archive.writestr("manifest.csv", "\ufeff" + manifest.getvalue())
    except Exception:
        try:
            os.unlink(temp.name)
        except OSError:
            pass
        raise

    log_audit(
        db,
        actor_id=int(user.id),
        action="document.export",
        ip=client_ip(request),
        ua=user_agent(request),
        target_type="document",
        metadata={"count": len(docs), "unavailable": len(unavailable)},
        commit=True,
    )

    def cleanup(path: str) -> None:
        try:
            os.unlink(path)
        except OSError:
            pass

    background.add_task(cleanup, temp.name)
    today = utcnow().date().isoformat()
    return FileResponse(
        temp.name,
        media_type="application/zip",
        filename=f"documents-export-{today}.zip",
    )
