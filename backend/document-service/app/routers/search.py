"""Unified, permission-scoped search across the signed-in account's data.

Mounted on /api/documents before the dynamic /{public_id} route so the browser
reaches it through the existing gateway rule without changing routing. Every
query is scoped to the current user: owned categories/documents, teams they
are an active member of, documents explicitly shared with those teams, their
own share links, and published public pages.

Each hit also carries facet metadata (type, category, date, tag, expiry status,
owner) so the search palette's filter chips can narrow real results.
"""

from __future__ import annotations

import re
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import (
    Document,
    DocumentCategory,
    SharedLink,
    SitePage,
    Team,
    TeamDocument,
    TeamDocumentShare,
    TeamMember,
    User,
)
from shared.security import get_current_user, utcnow

from ..schemas import SearchGroupOut, SearchOut, SearchResultOut

router = APIRouter(prefix="/api/documents", tags=["search"])

_ROLE_LEVEL = {"viewer": 1, "editor": 2, "admin": 3, "owner": 4}
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _clean_term(raw: str) -> tuple[str, str]:
    """Sanitise input and build a literal (escaped) case-insensitive LIKE term."""
    clean = _CONTROL_CHARS.sub(" ", raw or "").strip()[:120]
    escaped = clean.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return clean, f"%{escaped.lower()}%"


def _like(column, pattern: str):
    # MySQL's default utf8mb4 collation is case-insensitive; lower-casing the
    # pattern keeps this correct on case-sensitive collations and SQLite too.
    return column.like(pattern, escape="\\")


def _date_text(value) -> str | None:
    if value is None:
        return None
    return value.date().isoformat() if hasattr(value, "date") else value.isoformat()


def _status(doc: Document) -> str:
    if doc.expiry_date is None:
        return doc.status if doc.status in {"valid", "expiring", "expired"} else "valid"
    today = utcnow().date()
    if doc.expiry_date < today:
        return "expired"
    if doc.expiry_date <= today + timedelta(days=30):
        return "expiring"
    return "valid"


def _document_item(
    doc: Document,
    *,
    owner: str,
    url: str,
    category_names: dict[int, str],
    subtitle: str | None = None,
    result_id: str | None = None,
) -> SearchResultOut:
    category = category_names.get(int(doc.category_id)) if doc.category_id else None
    status = _status(doc)
    tags = [
        tag
        for tag in (
            (doc.file_type or "").lower(),
            (category or "").lower(),
            status,
        )
        if tag
    ]
    return SearchResultOut(
        id=result_id or f"document:{doc.public_id}",
        type="document",
        title=doc.name,
        subtitle=subtitle or doc.original_filename or "Encrypted document",
        badge=(doc.file_type or "file").upper(),
        icon="file",
        url=url,
        file_type=doc.file_type,
        category=category,
        date=_date_text(doc.created_at),
        status=status,
        owner=owner,
        tags=tags,
    )


@router.get("/search", response_model=SearchOut)
def unified_search(
    q: str = Query(default="", max_length=200),
    limit: int = Query(default=8, ge=1, le=20),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SearchOut:
    clean, pattern = _clean_term(q)
    if not clean:
        return SearchOut(query="", groups=[], total=0)

    uid = int(user.id)
    category_names = {
        int(row.id): row.name
        for row in db.scalars(
            select(DocumentCategory).where(
                or_(
                    DocumentCategory.user_id.is_(None),
                    DocumentCategory.user_id == uid,
                )
            )
        )
    }

    name_match = or_(
        _like(Document.name, pattern),
        _like(Document.original_filename, pattern),
        _like(Document.description, pattern),
        _like(Document.file_type, pattern),
        _like(Document.mime_type, pattern),
    )

    # --- Categories ---------------------------------------------------------
    category_rows = list(
        db.scalars(
            select(DocumentCategory)
            .where(
                or_(
                    DocumentCategory.user_id.is_(None),
                    DocumentCategory.user_id == uid,
                ),
                DocumentCategory.is_active.is_(True),
                or_(
                    _like(DocumentCategory.name, pattern),
                    _like(DocumentCategory.slug, pattern),
                ),
            )
            .order_by(DocumentCategory.sort_order, DocumentCategory.id)
            .limit(limit)
        )
    )
    category_items = [
        SearchResultOut(
            id=f"category:{row.id}",
            type="category",
            title=row.name,
            subtitle="Category · open folder",
            icon="folder",
            url=f"/app/documents?category={row.slug}",
            category=row.name,
            owner="You" if row.user_id == uid else "Built-in",
            tags=[row.name.lower(), "category"],
        )
        for row in category_rows
    ]

    # --- Owned documents (plus documents inside a matching category) --------
    doc_conditions = [Document.owner_id == uid, Document.is_deleted.is_(False)]
    category_ids = [int(row.id) for row in category_rows]
    doc_conditions.append(
        or_(name_match, Document.category_id.in_(category_ids))
        if category_ids
        else name_match
    )
    owned_docs = list(
        db.scalars(
            select(Document)
            .where(*doc_conditions)
            .order_by(Document.created_at.desc(), Document.id.desc())
            .limit(limit)
        )
    )

    file_items: list[SearchResultOut] = [
        _document_item(
            doc,
            owner="You",
            url=f"/app/documents/{doc.public_id}",
            category_names=category_names,
        )
        for doc in owned_docs
    ]
    seen_documents = {int(doc.id) for doc in owned_docs}

    # --- Teams, their members and documents shared into them ---------------
    membership_rows = db.execute(
        select(TeamMember, Team)
        .join(Team, Team.id == TeamMember.team_id)
        .where(TeamMember.user_id == uid, TeamMember.status == "active")
    ).all()
    team_ids = [int(team.id) for _, team in membership_rows]
    membership_by_team = {int(team.id): member for member, team in membership_rows}

    team_owner_ids = {int(team.owner_id) for _, team in membership_rows}
    team_owner_names = {
        int(account.id): account.display_name or account.name
        for account in db.scalars(select(User).where(User.id.in_(team_owner_ids)))
    } if team_owner_ids else {}

    needle = clean.lower()
    team_items: list[SearchResultOut] = []
    for member, team in membership_rows:
        if needle in (team.name or "").lower():
            owner = (
                "You"
                if int(team.owner_id) == uid
                else team_owner_names.get(int(team.owner_id), "Team")
            )
            team_items.append(
                SearchResultOut(
                    id=f"team:{team.public_id}",
                    type="team",
                    title=team.name,
                    subtitle=f"Your team · {member.role}",
                    icon="team",
                    url="/app/team",
                    owner=owner,
                    tags=[team.name.lower(), "team"],
                )
            )

    if team_ids:
        member_rows = db.execute(
            select(TeamMember, Team)
            .join(Team, Team.id == TeamMember.team_id)
            .where(TeamMember.team_id.in_(team_ids))
            .order_by(TeamMember.name, TeamMember.email)
            .limit(limit)
        ).all()
        for member, team in member_rows:
            if needle in (member.name or "").lower() or needle in (member.email or "").lower():
                team_items.append(
                    SearchResultOut(
                        id=f"member:{member.id}",
                        type="member",
                        title=member.name or member.email,
                        subtitle=f"{team.name} · {member.role}",
                        icon="member",
                        url="/app/team",
                        owner="You" if int(member.user_id or 0) == uid else team.name,
                        tags=[member.role, team.name.lower(), "member"],
                    )
                )

        shared_rows = db.execute(
            select(TeamDocument, Document, Team)
            .join(Document, Document.id == TeamDocument.document_id)
            .join(Team, Team.id == TeamDocument.team_id)
            .where(
                TeamDocument.team_id.in_(team_ids),
                Document.is_deleted.is_(False),
                name_match,
            )
            .order_by(TeamDocument.created_at.desc(), TeamDocument.id.desc())
            .limit(limit)
        ).all()

        grants: dict[int, list[TeamDocumentShare]] = {}
        if shared_rows:
            shared_ids = [int(row.id) for row, _, _ in shared_rows]
            for grant in db.scalars(
                select(TeamDocumentShare).where(
                    TeamDocumentShare.team_document_id.in_(shared_ids)
                )
            ):
                grants.setdefault(int(grant.team_document_id), []).append(grant)

        doc_owner_ids = {int(doc.owner_id) for _, doc, _ in shared_rows} - {uid}
        doc_owner_names = {
            int(account.id): account.display_name or account.name
            for account in db.scalars(select(User).where(User.id.in_(doc_owner_ids)))
        } if doc_owner_ids else {}

        for shared, doc, team in shared_rows:
            viewer = membership_by_team.get(int(team.id))
            if viewer is None:
                continue
            level = _ROLE_LEVEL.get(viewer.role, 0)
            member_grants = grants.get(int(shared.id), [])
            is_doc_owner = int(doc.owner_id) == uid
            # A member-specific grant is invisible to people left out of it,
            # unless they own the document or can manage the whole team.
            if member_grants and level < 3 and not is_doc_owner:
                viewer_member_id = int(viewer.id)
                if not any(int(g.member_id) == viewer_member_id for g in member_grants):
                    continue
            if int(doc.id) in seen_documents:
                continue
            seen_documents.add(int(doc.id))
            file_items.append(
                _document_item(
                    doc,
                    owner=(
                        "You"
                        if is_doc_owner
                        else doc_owner_names.get(int(doc.owner_id), "Team member")
                    ),
                    url="/app/team",
                    category_names=category_names,
                    subtitle=f"Shared in {team.name}",
                    result_id=f"team-document:{shared.id}",
                )
            )

    # --- Others: own share links and published public pages -----------------
    link_rows = db.execute(
        select(SharedLink, Document)
        .join(Document, Document.id == SharedLink.document_id)
        .where(
            SharedLink.created_by == uid,
            SharedLink.revoked_at.is_(None),
            Document.owner_id == uid,
            Document.is_deleted.is_(False),
            or_(name_match, _like(SharedLink.public_id, pattern)),
        )
        .order_by(SharedLink.created_at.desc())
        .limit(limit)
    ).all()
    other_items = [
        SearchResultOut(
            id=f"shared:{link.public_id}",
            type="shared_link",
            title=doc.name,
            subtitle=f"Share link · {link.access_type}",
            badge="LINK",
            icon="link",
            url="/app/shared",
            file_type=doc.file_type,
            category=category_names.get(int(doc.category_id)) if doc.category_id else None,
            date=_date_text(link.created_at),
            status=_status(doc),
            owner="You",
            tags=[(doc.file_type or "").lower(), "share", "link"],
        )
        for link, doc in link_rows
    ]

    page_rows = list(
        db.scalars(
            select(SitePage)
            .where(
                SitePage.status == "published",
                or_(
                    _like(SitePage.title, pattern),
                    _like(SitePage.slug, pattern),
                    _like(SitePage.meta_description, pattern),
                ),
            )
            .order_by(SitePage.title)
            .limit(limit)
        )
    )
    other_items.extend(
        SearchResultOut(
            id=f"page:{row.id}",
            type="page",
            title=row.title,
            subtitle="Site page",
            badge="PAGE",
            icon="link",
            url=f"/pages/{row.slug}",
            owner="Site",
            tags=["page", "site"],
        )
        for row in page_rows
    )

    groups: list[SearchGroupOut] = []
    if category_items:
        groups.append(
            SearchGroupOut(key="categories", label="Categories", items=category_items[:limit])
        )
    if team_items:
        groups.append(
            SearchGroupOut(key="teams", label="Teams", items=team_items[:limit])
        )
    if file_items:
        groups.append(
            SearchGroupOut(key="files", label="Files / Documents", items=file_items[:limit])
        )
    if other_items:
        groups.append(
            SearchGroupOut(key="others", label="Others", items=other_items[:limit])
        )

    return SearchOut(
        query=clean,
        groups=groups,
        total=sum(len(group.items) for group in groups),
    )
