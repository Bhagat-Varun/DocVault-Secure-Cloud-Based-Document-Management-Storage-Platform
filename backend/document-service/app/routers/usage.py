"""Real storage totals for the current user's vault."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import Document, DocumentVersion, User
from shared.security import get_current_user

from ..schemas import StorageUsageOut

router = APIRouter(prefix="/api/documents", tags=["usage"])


@router.get("/storage-usage", response_model=StorageUsageOut)
def storage_usage(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StorageUsageOut:
    uid = int(user.id)
    docs = list(
        db.scalars(
            select(Document).where(
                Document.owner_id == uid, Document.is_deleted.is_(False)
            )
        )
    )
    doc_ids = [int(doc.id) for doc in docs]
    documents_bytes = sum(int(doc.file_size_bytes or 0) for doc in docs)

    versions = []
    if doc_ids:
        versions = list(
            db.scalars(
                select(DocumentVersion).where(
                    DocumentVersion.document_id.in_(doc_ids)
                )
            )
        )
    versions_bytes = sum(
        int(row.content_length or 0) for row in versions if not row.is_current
    )
    ocr_documents = sum(1 for doc in docs if doc.ocr_status == "completed")
    # Extracted OCR text is not persisted by this service, so there are no
    # derivative bytes to account for yet.
    ocr_bytes = 0

    return StorageUsageOut(
        documents_bytes=documents_bytes,
        versions_bytes=versions_bytes,
        ocr_bytes=ocr_bytes,
        total_bytes=documents_bytes + versions_bytes + ocr_bytes,
        document_count=len(docs),
        version_count=sum(1 for row in versions if not row.is_current),
        ocr_documents=ocr_documents,
    )
