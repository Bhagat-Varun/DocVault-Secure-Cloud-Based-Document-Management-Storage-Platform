"""Document comments shared by a document's owner and its team members.

A comment belongs to a document, never to a whole team, so access follows the
document's explicit team grants. Every comment records its author: they can
delete it themselves, the document owner can moderate it, and a team admin can
moderate comments on documents shared with their team.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import (
    Document,
    DocumentComment,
    TeamDocument,
    TeamDocumentShare,
    TeamMember,
    User,
)
from shared.security import get_current_user, utcnow

from ..schemas import CommentIn, CommentOut

router = APIRouter(prefix="/api/documents", tags=["comments"])

_ROLE_LEVEL = {"viewer": 1, "editor": 2, "admin": 3, "owner": 4}
_MODERATOR_LEVEL = 3


def _initials(name: str) -> str:
    parts = [part for part in (name or "").split() if part]
    if not parts:
        return "DV"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return (parts[0][0] + parts[-1][0]).upper()


def _document(db: Session, public_id: str) -> Document:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    return doc


def _access(
    db: Session, doc: Document, user: User
) -> tuple[bool, int | None, str | None]:
    """Check access through any team share, including member-only grants."""

    is_owner = int(doc.owner_id) == int(user.id)
    if is_owner:
        return True, None, "owner"
    rows = db.execute(
        select(TeamMember, TeamDocument)
        .join(TeamDocument, TeamDocument.team_id == TeamMember.team_id)
        .where(
            TeamDocument.document_id == int(doc.id),
            TeamMember.user_id == int(user.id),
            TeamMember.status == "active",
        )
    ).all()
    if not rows:
        raise HTTPException(status_code=404, detail="Document not found.")
    for member, shared in sorted(
        rows, key=lambda row: _ROLE_LEVEL.get(row[0].role, 0), reverse=True
    ):
        level = _ROLE_LEVEL.get(member.role, 0)
        if level >= _MODERATOR_LEVEL:
            return False, int(member.team_id), member.role
        granted = db.scalars(
            select(TeamDocumentShare.member_id).where(
                TeamDocumentShare.team_document_id == int(shared.id)
            )
        ).all()
        if not granted or int(member.id) in {int(value) for value in granted}:
            return False, int(member.team_id), member.role
    raise HTTPException(status_code=404, detail="Document not found.")


def _out(
    comment: DocumentComment, author: User | None, user: User, can_delete: bool
) -> CommentOut:
    name = (author.display_name or author.name) if author else "Deleted member"
    return CommentOut(
        id=int(comment.id),
        body=comment.body,
        author_name=name,
        author_initials=_initials(name),
        author_public_id=author.public_id if author else None,
        is_mine=bool(author) and int(author.id) == int(user.id),
        can_delete=can_delete,
        created_at=comment.created_at,
    )


def _can_delete(
    db: Session, comment: DocumentComment, doc: Document, user: User, role: str | None
) -> bool:
    if int(comment.author_id) == int(user.id):
        return True
    if int(doc.owner_id) == int(user.id):
        return True
    return _ROLE_LEVEL.get(role or "", 0) >= _MODERATOR_LEVEL


@router.get("/{public_id}/comments", response_model=list[CommentOut])
def list_comments(
    public_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CommentOut]:
    doc = _document(db, public_id)
    _, _, role = _access(db, doc, user)
    rows = db.scalars(
        select(DocumentComment)
        .where(DocumentComment.document_id == int(doc.id))
        .order_by(DocumentComment.created_at, DocumentComment.id)
    ).all()
    authors = {
        int(row.id): row
        for row in db.scalars(
            select(User).where(
                User.id.in_({int(comment.author_id) for comment in rows})
            )
        )
    } if rows else {}
    return [
        _out(row, authors.get(int(row.author_id)), user, _can_delete(db, row, doc, user, role))
        for row in rows
    ]


@router.post(
    "/{public_id}/comments",
    response_model=CommentOut,
    status_code=status.HTTP_201_CREATED,
)
def add_comment(
    public_id: str,
    payload: CommentIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CommentOut:
    doc = _document(db, public_id)
    _, team_id, role = _access(db, doc, user)
    now = utcnow()
    row = DocumentComment(
        document_id=int(doc.id),
        team_id=team_id,
        author_id=int(user.id),
        body=payload.body,
        created_at=now,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _out(row, user, user, True)


@router.delete("/{public_id}/comments/{comment_id}")
def delete_comment(
    public_id: str,
    comment_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    doc = _document(db, public_id)
    _, _, role = _access(db, doc, user)
    row = db.scalar(
        select(DocumentComment).where(
            DocumentComment.id == comment_id,
            DocumentComment.document_id == int(doc.id),
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Comment not found.")
    if not _can_delete(db, row, doc, user, role):
        raise HTTPException(
            status_code=403, detail="You can only delete your own comments."
        )
    db.delete(row)
    db.commit()
    return {"message": "Comment deleted."}
