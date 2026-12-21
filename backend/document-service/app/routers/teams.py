"""Team workspaces with explicit, per-document permissions.

A team never sees its owner's vault implicitly. Every shared document is added
to the team through `team_documents` with one of three grants:

* view    - open/download the document and comment
* edit    - also edit its content
* manage  - also change its team permission or remove it from the team

The member's team role caps each grant, so an editor can never manage and a
viewer can never edit. A user can belong to any number of teams; memberships
and role checks are always scoped to the team in the URL.
"""

from __future__ import annotations

import secrets
from collections import defaultdict
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from shared.audit import client_ip, log_audit, user_agent
from shared.database import get_db
from shared.models import (
    Document,
    DocumentCategory,
    DocumentComment,
    DocumentFile,
    Notification,
    Team,
    TeamDocument,
    TeamDocumentShare,
    TeamMember,
    User,
)
from shared.security import get_current_user, utcnow

from .. import extract, filetypes, storage
from ..limits import enforce_limit
from .editing import EditorSaveIn, _editor_state, _save_content
from ..schemas import (
    InviteIn,
    MemberUpdate,
    PermissionRow,
    TeamCreate,
    TeamDetailOut,
    TeamDocumentIn,
    TeamDocumentMemberOut,
    TeamDocumentOut,
    TeamDocumentUpdate,
    TeamDocumentsBulkIn,
    TeamInviteOut,
    TeamMemberOut,
    TeamSummary,
    TeamUpdate,
)

router = APIRouter(prefix="/api/teams", tags=["teams"])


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

_ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
_ROLE_LEVEL = {"viewer": 1, "editor": 2, "admin": 3, "owner": 4}
_ROLE_LABEL = {"owner": "Owner", "admin": "Admin", "editor": "Editor", "viewer": "Viewer"}

# How a document grant and the member's role combine. The grant is the ceiling,
# the role caps it, so a viewer can never edit even when a document grants edit.
_PERMISSION_LEVEL = {"view": 1, "edit": 2, "manage": 3}
_ROLE_CAP = {"viewer": 1, "editor": 2, "admin": 3, "owner": 3}

# The single source of truth for both enforcement and the matrix shown in the UI.
_CAPABILITIES: list[tuple[str, str, int]] = [
    ("view_documents", "View shared documents", 1),
    # View-only grants stream the file for previews but never offer the original.
    ("download_documents", "Download shared documents", 2),
    ("comment", "Comment and @mention", 1),
    ("upload", "Upload documents into the team", 2),
    ("edit_documents", "Edit document content", 2),
    ("share_documents", "Share own documents into the team", 2),
    ("manage_documents", "Change or remove team document access", 3),
    ("invite_members", "Invite members", 3),
    ("manage_roles", "Change member roles", 3),
    ("remove_members", "Remove members", 3),
    ("manage_team", "Rename or delete the team", 4),
]


def _new_team_id(db: Session) -> str:
    for _ in range(8):
        candidate = "".join(secrets.choice(_ID_ALPHABET) for _ in range(26))
        if not db.scalar(select(Team.id).where(Team.public_id == candidate)):
            return candidate
    raise HTTPException(status_code=500, detail="Could not allocate a team id.")


def _role_level(role: str | None) -> int:
    return _ROLE_LEVEL.get((role or "").lower(), 0)


def _permission_level(permission: str | None) -> int:
    return _PERMISSION_LEVEL.get((permission or "").lower(), 1)


def _effective_permission(permission: str | None, role: str | None) -> str:
    value = min(_permission_level(permission), _ROLE_CAP.get((role or "").lower(), 1))
    return "manage" if value >= 3 else "edit" if value == 2 else "view"


def _capabilities(role: str | None) -> dict[str, bool]:
    level = _role_level(role)
    if not level:
        return {key: False for key, _, _ in _CAPABILITIES}
    return {key: level >= required for key, _, required in _CAPABILITIES}


def _matrix() -> list[PermissionRow]:
    return [
        PermissionRow(
            key=key,
            action=action,
            owner=True,
            admin=3 >= required,
            editor=2 >= required,
            viewer=1 >= required,
        )
        for key, action, required in _CAPABILITIES
    ]


def _notify(
    db: Session,
    user_id: int,
    *,
    kind: str,
    title: str,
    body: str,
    link_url: str = "/app/team",
) -> None:
    """Queue one in-app notification; the caller commits."""

    db.add(
        Notification(
            user_id=int(user_id),
            kind=kind,
            title=title,
            body=body,
            link_url=link_url,
            is_read=False,
            created_at=utcnow(),
        )
    )


def _invite_notification(
    db: Session, row: TeamMember, team: Team | None, inviter: User | None
) -> None:
    """Tell an account holder that an invitation is waiting for a decision."""

    if not row.user_id:
        return
    _notify(
        db,
        int(row.user_id),
        kind="team_invite",
        title=f"Invitation to join {team.name if team else 'a team'}",
        body=(
            f"{_display_name(inviter)} invited you as "
            f"{_ROLE_LABEL.get(row.role, row.role)}. "
            "Accept or decline before you join the team."
        ),
        link_url=f"/app/team?invite={int(row.id)}",
    )


def _link_pending_invites(db: Session, user: User) -> None:
    """Attach this account to invitations for its email; never auto-join."""

    email = (user.email or "").strip().lower()
    if not email:
        return
    rows = db.scalars(
        select(TeamMember).where(
            func.lower(TeamMember.email) == email,
            TeamMember.status == "pending",
            TeamMember.user_id.is_(None),
        )
    ).all()
    if not rows:
        return
    teams = {
        int(team.id): team
        for team in db.scalars(
            select(Team).where(Team.id.in_({int(row.team_id) for row in rows}))
        )
    }
    inviter_ids = {int(row.invited_by) for row in rows if row.invited_by}
    inviters = {
        int(account.id): account
        for account in db.scalars(select(User).where(User.id.in_(inviter_ids)))
    } if inviter_ids else {}
    for row in rows:
        row.user_id = int(user.id)
        row.name = row.name or user.display_name or user.name
        _invite_notification(
            db,
            row,
            teams.get(int(row.team_id)),
            inviters.get(int(row.invited_by)) if row.invited_by else None,
        )
    db.commit()


def _membership(db: Session, team_id: int, user: User) -> TeamMember | None:
    return db.scalar(
        select(TeamMember).where(
            TeamMember.team_id == team_id,
            TeamMember.user_id == int(user.id),
            TeamMember.status == "active",
        )
    )


def _team_access(
    db: Session, user: User, team_public_id: str, minimum: int = 1
) -> tuple[Team, TeamMember]:
    team = db.scalar(select(Team).where(Team.public_id == team_public_id))
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found.")
    member = _membership(db, int(team.id), user)
    if member is None:
        raise HTTPException(status_code=404, detail="Team not found.")
    if _role_level(member.role) < minimum:
        raise HTTPException(
            status_code=403,
            detail="Your team role does not allow that action.",
        )
    return team, member


def _display_name(user: User | None) -> str:
    if user is None:
        return "Unknown member"
    return user.display_name or user.name or user.email


def _summary(db: Session, team: Team, role: str) -> TeamSummary:
    owner = db.get(User, int(team.owner_id))
    member_count = int(
        db.scalar(
            select(func.count(TeamMember.id)).where(
                TeamMember.team_id == int(team.id),
                TeamMember.status == "active",
            )
        )
        or 0
    )
    document_count = int(
        db.scalar(
            select(func.count(TeamDocument.id)).where(
                TeamDocument.team_id == int(team.id)
            )
        )
        or 0
    )
    storage_used = int(
        db.scalar(
            select(func.coalesce(func.sum(Document.file_size_bytes), 0))
            .select_from(TeamDocument)
            .join(Document, Document.id == TeamDocument.document_id)
            .where(
                TeamDocument.team_id == int(team.id),
                Document.is_deleted.is_(False),
            )
        )
        or 0
    )
    return TeamSummary(
        public_id=team.public_id,
        name=team.name,
        owner_name=_display_name(owner),
        my_role=role,
        member_count=member_count,
        document_count=document_count,
        storage_used_bytes=storage_used,
        created_at=team.created_at,
    )


def _member_out(row: TeamMember, user: User) -> TeamMemberOut:
    account = None
    if row.user_id:
        account = user if int(row.user_id) == int(user.id) else None
    return TeamMemberOut(
        id=int(row.id),
        user_public_id=account.public_id if account else None,
        name=row.name or (account.display_name or account.name if account else row.email),
        email=row.email,
        role=row.role,
        status=row.status,
        is_me=bool(row.user_id) and int(row.user_id) == int(user.id),
        joined_at=row.joined_at,
    )


def _invite_out(row: TeamMember, team: Team, inviter: User | None) -> TeamInviteOut:
    return TeamInviteOut(
        id=int(row.id),
        team_public_id=team.public_id,
        team_name=team.name,
        inviter_name=_display_name(inviter),
        role=row.role,
        status=row.status,
        created_at=row.created_at,
    )


def _find_invitation(
    db: Session, user: User, invitation_id: int
) -> tuple[TeamMember, Team]:
    """The pending invitation for this exact account email, or a 404."""

    email = (user.email or "").strip().lower()
    row = db.scalar(
        select(TeamMember).where(
            TeamMember.id == invitation_id,
            func.lower(TeamMember.email) == email,
            TeamMember.status == "pending",
        )
    ) if email else None
    if row is None:
        raise HTTPException(
            status_code=404, detail="Invitation not found or already handled."
        )
    team = db.get(Team, int(row.team_id))
    if team is None:
        raise HTTPException(status_code=404, detail="That team no longer exists.")
    return row, team


def _share_rows(
    db: Session, team_document_ids: list[int]
) -> dict[int, list[tuple[TeamDocumentShare, TeamMember]]]:
    """Member grants keyed by the team_documents row they belong to."""

    if not team_document_ids:
        return {}
    rows = db.execute(
        select(TeamDocumentShare, TeamMember)
        .join(TeamMember, TeamMember.id == TeamDocumentShare.member_id)
        .where(TeamDocumentShare.team_document_id.in_(team_document_ids))
        .order_by(TeamMember.name, TeamMember.email)
    ).all()
    grouped: dict[int, list[tuple[TeamDocumentShare, TeamMember]]] = defaultdict(list)
    for share, member in rows:
        grouped[int(share.team_document_id)].append((share, member))
    return grouped


def _member_label(row: TeamMember) -> str:
    return row.name or row.email


def _document_rows(
    db: Session, team_id: int, viewer: TeamMember | None = None
) -> list[TeamDocumentOut]:
    comments = {
        int(document_id): int(count)
        for document_id, count in db.execute(
            select(DocumentComment.document_id, func.count(DocumentComment.id))
            .where(DocumentComment.document_id.in_(select(TeamDocument.document_id).where(TeamDocument.team_id == team_id)))
            .group_by(DocumentComment.document_id)
        ).all()
    }
    categories = {
        int(row.id): row.name for row in db.scalars(select(DocumentCategory))
    }
    rows = db.execute(
        select(TeamDocument, Document, User)
        .join(Document, Document.id == TeamDocument.document_id)
        .join(User, User.id == Document.owner_id)
        .where(
            TeamDocument.team_id == team_id,
            Document.is_deleted.is_(False),
        )
        .order_by(TeamDocument.created_at.desc(), TeamDocument.id.desc())
    ).all()
    shares = _share_rows(db, [int(shared.id) for shared, _, _ in rows])
    adder_ids = {int(shared.added_by) for shared, _, _ in rows if shared.added_by}
    adders = {
        int(account.id): account
        for account in db.scalars(select(User).where(User.id.in_(adder_ids)))
    } if adder_ids else {}
    viewer_level = _role_level(viewer.role) if viewer else 4
    viewer_member_id = int(viewer.id) if viewer else None
    viewer_user_id = int(viewer.user_id) if viewer and viewer.user_id else None

    out: list[TeamDocumentOut] = []
    for shared, doc, owner in rows:
        grants = shares.get(int(shared.id), [])
        is_doc_owner = bool(viewer_user_id) and int(doc.owner_id) == viewer_user_id
        my_grant = next(
            (grant for grant in grants if int(grant[0].member_id) == viewer_member_id),
            None,
        )
        # A member-specific share is invisible to everyone left out of it, and
        # their own grant is the permission the UI should show and enforce.
        if grants and viewer is not None and viewer_level < 3:
            if my_grant is None:
                continue
            permission = _effective_permission(my_grant[0].permission, viewer.role)
        else:
            permission = _effective_permission(
                shared.permission, viewer.role if viewer else "owner"
            )
        visible_grants = grants
        if viewer is not None and viewer_level < 3 and not is_doc_owner:
            # A member-specific share is private: a plain member only learns
            # about their own grant, never who else can open the document.
            visible_grants = [
                grant for grant in grants
                if int(grant[0].member_id) == viewer_member_id
            ]
        adder = adders.get(int(shared.added_by)) if shared.added_by else None
        out.append(
            TeamDocumentOut(
                document_public_id=doc.public_id,
                name=doc.name,
                file_type=doc.file_type,
                mime_type=doc.mime_type,
                file_size_bytes=int(doc.file_size_bytes or 0),
                category=categories.get(int(doc.category_id)) if doc.category_id else None,
                owner_name=_display_name(owner),
                shared_by_name=_display_name(adder) if adder else _display_name(owner),
                is_owner=is_doc_owner,
                permission=permission,
                shared_with_everyone=not grants,
                shared_with=[
                    TeamDocumentMemberOut(
                        member_id=int(member.id),
                        name=_member_label(member),
                        email=member.email,
                        role=member.role,
                        permission=grant.permission,
                    )
                    for grant, member in visible_grants
                ],
                comment_count=comments.get(int(doc.id), 0),
                added_at=shared.created_at,
            )
        )
    return out


# ---------------------------------------------------------------------------
# List / create / detail
# ---------------------------------------------------------------------------


@router.get("", response_model=list[TeamSummary])
def list_teams(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[TeamSummary]:
    _link_pending_invites(db, user)
    rows = db.execute(
        select(Team, TeamMember.role)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .where(
            TeamMember.user_id == int(user.id),
            TeamMember.status == "active",
        )
        .order_by(Team.name)
    ).all()
    return [_summary(db, team, role) for team, role in rows]


@router.post("", response_model=TeamSummary, status_code=status.HTTP_201_CREATED)
def create_team(
    payload: TeamCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamSummary:
    now = utcnow()
    team = Team(
        public_id=_new_team_id(db),
        name=payload.name,
        owner_id=int(user.id),
        created_at=now,
        updated_at=now,
    )
    db.add(team)
    db.flush()
    db.add(
        TeamMember(
            team_id=int(team.id),
            user_id=int(user.id),
            email=(user.email or "").lower(),
            name=user.display_name or user.name,
            role="owner",
            status="active",
            created_at=now,
            joined_at=now,
        )
    )
    db.commit()
    _audit(
        db,
        int(user.id),
        "team.created",
        request=request,
        target_type="team",
        target_id=team.public_id,
        target_label=team.name,
    )
    db.commit()
    db.refresh(team)
    return _summary(db, team, "owner")


@router.get("/invitations", response_model=list[TeamInviteOut])
def list_invitations(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[TeamInviteOut]:
    """Invitations waiting for this account's decision."""

    _link_pending_invites(db, user)
    email = (user.email or "").strip().lower()
    if not email:
        return []
    rows = db.scalars(
        select(TeamMember)
        .where(
            func.lower(TeamMember.email) == email,
            TeamMember.status == "pending",
        )
        .order_by(TeamMember.created_at.desc(), TeamMember.id.desc())
    ).all()
    if not rows:
        return []
    teams = {
        int(team.id): team
        for team in db.scalars(
            select(Team).where(Team.id.in_({int(row.team_id) for row in rows}))
        )
    }
    inviter_ids = {int(row.invited_by) for row in rows if row.invited_by}
    inviters = {
        int(account.id): account
        for account in db.scalars(select(User).where(User.id.in_(inviter_ids)))
    } if inviter_ids else {}
    return [
        _invite_out(
            row,
            teams[int(row.team_id)],
            inviters.get(int(row.invited_by)) if row.invited_by else None,
        )
        for row in rows
        if int(row.team_id) in teams
    ]


@router.post("/invitations/{invitation_id}/accept", response_model=TeamInviteOut)
def accept_invitation(
    invitation_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamInviteOut:
    """Accept an invitation; only now does the membership become active."""

    row, team = _find_invitation(db, user, invitation_id)
    inviter = db.get(User, int(row.invited_by)) if row.invited_by else None
    now = utcnow()
    row.user_id = int(user.id)
    row.status = "active"
    row.name = user.display_name or user.name
    row.joined_at = now
    _notify(
        db,
        int(user.id),
        kind="team_invite",
        title=f"You joined {team.name}",
        body=(
            f"You accepted the invitation as {_ROLE_LABEL.get(row.role, row.role)}. "
            "Open Team to see the documents shared with you."
        ),
    )
    if inviter is not None:
        _notify(
            db,
            int(inviter.id),
            kind="team_invite",
            title=f"{_display_name(user)} accepted your invitation",
            body=(
                f"Your invitation to join {team.name} was accepted. "
                f"They are now {_ROLE_LABEL.get(row.role, row.role)}."
            ),
        )
    _audit(
        db,
        int(user.id),
        "team.member_joined",
        request=request,
        target_type="team",
        target_id=team.public_id,
        target_label=team.name,
        metadata={"role": row.role},
    )
    db.commit()
    db.refresh(row)
    return _invite_out(row, team, inviter)


@router.post("/invitations/{invitation_id}/decline")
def decline_invitation(
    invitation_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Decline an invitation and tell the person who sent it."""

    row, team = _find_invitation(db, user, invitation_id)
    inviter = db.get(User, int(row.invited_by)) if row.invited_by else None
    role = row.role
    member_name = _display_name(user)
    db.delete(row)
    if inviter is not None:
        _notify(
            db,
            int(inviter.id),
            kind="team_invite",
            title=f"{member_name} declined your invitation",
            body=(
                f"{member_name} declined to join {team.name} as "
                f"{_ROLE_LABEL.get(role, role)}."
            ),
        )
    _audit(
        db,
        int(user.id),
        "team.member_invite_declined",
        request=request,
        target_type="team",
        target_id=team.public_id,
        target_label=team.name,
        metadata={"role": role},
    )
    db.commit()
    return {"message": "Invitation declined."}


@router.get("/{team_public_id}", response_model=TeamDetailOut)
def get_team(
    team_public_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamDetailOut:
    _link_pending_invites(db, user)
    team, member = _team_access(db, user, team_public_id)
    members = db.scalars(
        select(TeamMember)
        .where(TeamMember.team_id == int(team.id))
        .order_by(TeamMember.role, TeamMember.name, TeamMember.email)
    ).all()
    # Resolve account names for pending rows that already have an account.
    account_ids = [int(row.user_id) for row in members if row.user_id]
    accounts = {
        int(account.id): account
        for account in db.scalars(select(User).where(User.id.in_(account_ids)))
    }
    member_out: list[TeamMemberOut] = []
    for row in members:
        account = accounts.get(int(row.user_id)) if row.user_id else None
        member_out.append(
            TeamMemberOut(
                id=int(row.id),
                user_public_id=account.public_id if account else None,
                name=row.name or (account.display_name or account.name if account else row.email),
                email=row.email,
                role=row.role,
                status=row.status,
                is_me=bool(row.user_id) and int(row.user_id) == int(user.id),
                joined_at=row.joined_at,
            )
        )
    return TeamDetailOut(
        team=_summary(db, team, member.role),
        members=member_out,
        documents=_document_rows(db, int(team.id), member),
        capabilities=_capabilities(member.role),
        permission_matrix=_matrix(),
    )


@router.patch("/{team_public_id}", response_model=TeamSummary)
def rename_team(
    team_public_id: str,
    payload: TeamUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamSummary:
    team, member = _team_access(db, user, team_public_id, minimum=4)
    team.name = " ".join(payload.name.split())
    team.updated_at = utcnow()
    _audit(
        db,
        int(user.id),
        "team.updated",
        request=request,
        target_type="team",
        target_id=team.public_id,
        target_label=team.name,
    )
    db.commit()
    db.refresh(team)
    return _summary(db, team, member.role)


@router.delete("/{team_public_id}")
def delete_team(
    team_public_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    team, _ = _team_access(db, user, team_public_id, minimum=4)
    db.query(TeamDocument).filter(TeamDocument.team_id == int(team.id)).delete(
        synchronize_session=False
    )
    db.query(TeamMember).filter(TeamMember.team_id == int(team.id)).delete(
        synchronize_session=False
    )
    db.query(DocumentComment).filter(DocumentComment.team_id == int(team.id)).update(
        {DocumentComment.team_id: None}, synchronize_session=False
    )
    team_name = team.name
    team_id = team.public_id
    _audit(
        db,
        int(user.id),
        "team.deleted",
        request=request,
        target_type="team",
        target_id=team_id,
        target_label=team_name,
    )
    db.delete(team)
    db.commit()
    return {"message": "Team deleted. Shared documents stay in their owners' vaults."}


# ---------------------------------------------------------------------------
# Members
# ---------------------------------------------------------------------------


@router.post(
    "/{team_public_id}/members",
    response_model=TeamMemberOut,
    status_code=status.HTTP_201_CREATED,
)
def invite_member(
    team_public_id: str,
    payload: InviteIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamMemberOut:
    team, _ = _team_access(db, user, team_public_id, minimum=3)
    if payload.role == "owner":
        raise HTTPException(status_code=422, detail="A team has exactly one owner.")
    existing = db.scalar(
        select(TeamMember).where(
            TeamMember.team_id == int(team.id),
            func.lower(TeamMember.email) == payload.email,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=409, detail="That email is already invited to this team."
        )
    account = db.scalar(
        select(User).where(func.lower(User.email) == payload.email)
    )
    now = utcnow()
    row = TeamMember(
        team_id=int(team.id),
        user_id=int(account.id) if account else None,
        email=payload.email,
        name=(account.display_name or account.name) if account else None,
        role=payload.role,
        status="pending",
        invited_by=int(user.id),
        created_at=now,
        joined_at=None,
    )
    db.add(row)
    db.flush()
    _invite_notification(db, row, team, user)
    db.commit()
    _audit(
        db,
        int(user.id),
        "team.member_invited",
        request=request,
        target_type="team",
        target_id=team.public_id,
        target_label=team.name,
        metadata={"role": payload.role, "email_domain": payload.email.rsplit("@", 1)[-1]},
    )
    db.commit()
    db.refresh(row)

    return TeamMemberOut(
        id=int(row.id),
        user_public_id=account.public_id if account else None,
        name=row.name or payload.email,
        email=row.email,
        role=row.role,
        status=row.status,
        is_me=bool(account) and int(account.id) == int(user.id),
        joined_at=row.joined_at,
    )


@router.patch("/{team_public_id}/members/{member_id}", response_model=TeamMemberOut)
def update_member(
    team_public_id: str,
    member_id: int,
    payload: MemberUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamMemberOut:
    team, me = _team_access(db, user, team_public_id, minimum=3)
    row = db.scalar(
        select(TeamMember).where(
            TeamMember.id == member_id, TeamMember.team_id == int(team.id)
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Member not found.")
    if row.role == "owner" or payload.role == "owner":
        raise HTTPException(status_code=403, detail="The team owner's role is fixed.")
    if payload.role == "admin" and me.role != "owner":
        raise HTTPException(
            status_code=403, detail="Only the owner can make someone an admin."
        )
    if row.role == "admin" and me.role != "owner":
        raise HTTPException(
            status_code=403, detail="Only the owner can change an admin's role."
        )
    row.role = payload.role
    _audit(
        db,
        int(user.id),
        "team.member_role_changed",
        request=request,
        target_type="team",
        target_id=team.public_id,
        target_label=team.name,
        metadata={"member_id": member_id, "role": payload.role},
    )
    db.commit()
    db.refresh(row)
    account = db.get(User, int(row.user_id)) if row.user_id else None
    return TeamMemberOut(
        id=int(row.id),
        user_public_id=account.public_id if account else None,
        name=row.name or (account.display_name or account.name if account else row.email),
        email=row.email,
        role=row.role,
        status=row.status,
        is_me=bool(row.user_id) and int(row.user_id) == int(user.id),
        joined_at=row.joined_at,
    )


@router.delete("/{team_public_id}/members/{member_id}")
def remove_member(
    team_public_id: str,
    member_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    team, me = _team_access(db, user, team_public_id, minimum=3)
    row = db.scalar(
        select(TeamMember).where(
            TeamMember.id == member_id, TeamMember.team_id == int(team.id)
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Member not found.")
    if row.role == "owner":
        raise HTTPException(status_code=403, detail="The team owner cannot be removed.")
    if bool(row.user_id) and int(row.user_id) == int(user.id):
        raise HTTPException(status_code=422, detail="You cannot remove yourself.")
    if row.role == "admin" and me.role != "owner":
        raise HTTPException(
            status_code=403, detail="Only the owner can remove an admin."
        )
    member_email = row.email
    _audit(
        db,
        int(user.id),
        "team.member_removed",
        request=request,
        target_type="team",
        target_id=team.public_id,
        target_label=team.name,
        metadata={"member_email_domain": member_email.rsplit("@", 1)[-1]},
    )
    db.delete(row)
    db.commit()
    return {"message": "Member removed."}


# ---------------------------------------------------------------------------
# Team documents
# ---------------------------------------------------------------------------


def _grant_members(
    db: Session, team: Team, entries
) -> list[tuple[TeamMember, str]]:
    """Validate that every requested member actually belongs to the team."""

    member_ids = {int(entry.member_id) for entry in entries}
    rows = db.scalars(
        select(TeamMember).where(
            TeamMember.team_id == int(team.id), TeamMember.id.in_(member_ids)
        )
    ).all()
    by_id = {int(row.id): row for row in rows}
    if len(by_id) != len(member_ids):
        raise HTTPException(
            status_code=404, detail="Choose members of this team only."
        )
    return [(by_id[int(entry.member_id)], entry.permission) for entry in entries]


def _replace_grants(
    db: Session,
    shared: TeamDocument,
    grants: list[tuple[TeamMember, str]],
    granter_level: int,
) -> None:
    """Replace a document's member grants; an empty list makes it team-wide."""

    db.query(TeamDocumentShare).filter(
        TeamDocumentShare.team_document_id == int(shared.id)
    ).delete(synchronize_session=False)
    seen: set[int] = set()
    now = utcnow()
    for member, permission in grants:
        if int(member.id) in seen:
            continue
        seen.add(int(member.id))
        if permission == "manage" and granter_level < 3:
            raise HTTPException(
                status_code=403,
                detail="Only team admins can grant manage permission.",
            )
        db.add(
            TeamDocumentShare(
                team_document_id=int(shared.id),
                member_id=int(member.id),
                permission=permission,
                created_at=now,
            )
        )


def _owned_document(db: Session, user: User, public_id: str) -> Document:
    doc = db.scalar(
        select(Document).where(
            Document.public_id == public_id,
            Document.owner_id == int(user.id),
            Document.is_deleted.is_(False),
        )
    )
    if doc is None:
        raise HTTPException(
            status_code=404,
            detail="Only documents in your own vault can be shared here.",
        )
    return doc


@router.post(
    "/{team_public_id}/documents",
    response_model=TeamDocumentOut,
    status_code=status.HTTP_201_CREATED,
)
def share_document(
    team_public_id: str,
    payload: TeamDocumentIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamDocumentOut:
    team, member = _team_access(db, user, team_public_id, minimum=2)
    if payload.permission == "manage" and _role_level(member.role) < 3:
        raise HTTPException(
            status_code=403,
            detail="Only team admins can grant manage permission.",
        )
    doc = _owned_document(db, user, payload.document_public_id)
    grants = _grant_members(db, team, payload.members) if payload.members else []
    shared = db.scalar(
        select(TeamDocument).where(
            TeamDocument.team_id == int(team.id),
            TeamDocument.document_id == int(doc.id),
        )
    )
    now = utcnow()
    if shared is None:
        shared = TeamDocument(
            team_id=int(team.id),
            document_id=int(doc.id),
            permission=payload.permission,
            added_by=int(user.id),
            created_at=now,
        )
        db.add(shared)
        db.flush()
    else:
        shared.permission = payload.permission
    _replace_grants(db, shared, grants, _role_level(member.role))
    db.commit()
    rows = _document_rows(db, int(team.id), member)
    for row in rows:
        if row.document_public_id == doc.public_id:
            return row
    raise HTTPException(status_code=500, detail="Could not share that document.")


@router.post(
    "/{team_public_id}/documents/bulk",
    response_model=list[TeamDocumentOut],
    status_code=status.HTTP_201_CREATED,
)
def share_documents(
    team_public_id: str,
    payload: TeamDocumentsBulkIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TeamDocumentOut]:
    """Share several documents with the same people and permissions."""

    team, member = _team_access(db, user, team_public_id, minimum=2)
    level = _role_level(member.role)
    if level < 3 and any(item.permission == "manage" for item in payload.documents):
        raise HTTPException(
            status_code=403,
            detail="Only team admins can grant manage permission.",
        )
    grants = _grant_members(db, team, payload.members) if payload.members else []
    now = utcnow()
    public_ids: list[str] = []
    seen: set[str] = set()
    for item in payload.documents:
        if item.document_public_id in seen:
            continue
        seen.add(item.document_public_id)
        doc = _owned_document(db, user, item.document_public_id)
        shared = db.scalar(
            select(TeamDocument).where(
                TeamDocument.team_id == int(team.id),
                TeamDocument.document_id == int(doc.id),
            )
        )
        if shared is None:
            shared = TeamDocument(
                team_id=int(team.id),
                document_id=int(doc.id),
                permission=item.permission,
                added_by=int(user.id),
                created_at=now,
            )
            db.add(shared)
            db.flush()
        else:
            shared.permission = item.permission
        _replace_grants(db, shared, grants, level)
        public_ids.append(doc.public_id)
    db.commit()
    by_id = {
        row.document_public_id: row
        for row in _document_rows(db, int(team.id), member)
    }
    missing = [public_id for public_id in public_ids if public_id not in by_id]
    if missing:
        raise HTTPException(
            status_code=500, detail="Some documents could not be shared."
        )
    return [by_id[public_id] for public_id in public_ids]


def _member_document_permission(
    db: Session, shared: TeamDocument, doc: Document, member: TeamMember
) -> str:
    """Effective grant for one member, before any action is attempted."""

    if member.user_id and int(doc.owner_id) == int(member.user_id):
        return "manage"
    grant = db.scalar(
        select(TeamDocumentShare.permission).where(
            TeamDocumentShare.team_document_id == int(shared.id),
            TeamDocumentShare.member_id == int(member.id),
        )
    )
    return _effective_permission(grant or shared.permission, member.role)


def _stored_file(db: Session, doc: Document) -> DocumentFile:
    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")
    return stored


def _team_document(
    db: Session, team: Team, user: User, document_public_id: str
) -> tuple[Document, TeamDocument, TeamMember]:
    member = _membership(db, int(team.id), user)
    if member is None:
        raise HTTPException(status_code=404, detail="Team not found.")
    row = db.execute(
        select(TeamDocument, Document)
        .join(Document, Document.id == TeamDocument.document_id)
        .where(
            TeamDocument.team_id == int(team.id),
            Document.public_id == document_public_id,
            Document.is_deleted.is_(False),
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=404, detail="That document is not shared with this team."
        )
    shared, doc = row
    if int(doc.owner_id) != int(user.id) and _role_level(member.role) < 3:
        granted = db.scalars(
            select(TeamDocumentShare.member_id).where(
                TeamDocumentShare.team_document_id == int(shared.id)
            )
        ).all()
        if granted and int(member.id) not in {int(value) for value in granted}:
            raise HTTPException(
                status_code=403,
                detail="This document was shared with specific team members only.",
            )
    return doc, shared, member


@router.patch(
    "/{team_public_id}/documents/{document_public_id}",
    response_model=TeamDocumentOut,
)
def update_team_document(
    team_public_id: str,
    document_public_id: str,
    payload: TeamDocumentUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamDocumentOut:
    team, member = _team_access(db, user, team_public_id)
    doc, shared, _ = _team_document(db, team, user, document_public_id)
    is_doc_owner = int(doc.owner_id) == int(user.id)
    if not is_doc_owner and _role_level(member.role) < 3:
        raise HTTPException(
            status_code=403,
            detail="Only the document owner or a team admin can change this.",
        )
    granter_level = _role_level(member.role)
    if payload.permission is not None:
        if payload.permission == "manage" and granter_level < 3:
            raise HTTPException(
                status_code=403,
                detail="Only team admins can grant manage permission.",
            )
        shared.permission = payload.permission
    if payload.members is not None:
        grants = _grant_members(db, team, payload.members)
        _replace_grants(db, shared, grants, granter_level)
    db.commit()
    rows = _document_rows(db, int(team.id), member)
    for row in rows:
        if row.document_public_id == document_public_id:
            return row
    raise HTTPException(status_code=500, detail="Could not update that document.")


@router.delete("/{team_public_id}/documents/{document_public_id}")
def unshare_document(
    team_public_id: str,
    document_public_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    team, member = _team_access(db, user, team_public_id)
    doc, shared, _ = _team_document(db, team, user, document_public_id)
    if int(doc.owner_id) != int(user.id) and _role_level(member.role) < 3:
        raise HTTPException(
            status_code=403,
            detail="Only the document owner or a team admin can remove this.",
        )
    db.delete(shared)
    db.commit()
    return {"message": "Document removed from the team."}


@router.get("/{team_public_id}/documents/{document_public_id}/file")
def team_document_file(
    team_public_id: str,
    document_public_id: str,
    download: bool = Query(default=False),
    inline: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    enforce_limit(
        "download",
        int(user.id),
        limit=300,
        window_seconds=600,
        message="Too many downloads. Please wait a moment and try again.",
    )
    team, _ = _team_access(db, user, team_public_id)
    doc, shared, member = _team_document(db, team, user, document_public_id)
    permission = _member_document_permission(db, shared, doc, member)
    # View-only means view-only: the browser may stream the file for a preview,
    # but the original is not offered as a download or attachment.
    if _permission_level(permission) < 2 and (download or not inline):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This document is shared with view-only access.",
        )
    owner = db.get(User, int(doc.owner_id))
    if owner is None:
        raise HTTPException(status_code=404, detail="The document owner no longer exists.")
    stored = db.scalar(
        select(DocumentFile).where(DocumentFile.document_id == int(doc.id))
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="The stored file is missing.")
    try:
        ciphertext = storage.get_object(stored.object_key)
        plaintext = storage.open_sealed(owner.public_id, doc.public_id, ciphertext, stored.iv)
    except storage.StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except storage.StorageUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    filename = doc.original_filename or f"{doc.name}.{doc.file_type or 'bin'}"
    ascii_name = "".join(
        ch if 32 <= ord(ch) < 127 and ch not in '"\\' else "_" for ch in filename
    )
    disposition = "inline" if inline and not download else "attachment"
    headers = {
        "Content-Disposition": (
            f"{disposition}; filename=\"{ascii_name}\"; "
            f"filename*=UTF-8''{quote(filename)}"
        ),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    }
    media_type = (
        (doc.mime_type or "application/octet-stream") if inline and not download
        else "application/octet-stream"
    )
    return Response(content=plaintext, media_type=media_type, headers=headers)


@router.get("/{team_public_id}/documents/{document_public_id}/text")
def team_document_text(
    team_public_id: str,
    document_public_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Extracted words for Office files opened through a team grant."""

    enforce_limit(
        "text-extract",
        int(user.id),
        limit=120,
        window_seconds=600,
        message="Too many text extractions. Please wait a moment and try again.",
    )
    team, _ = _team_access(db, user, team_public_id)
    doc, shared, member = _team_document(db, team, user, document_public_id)
    if _permission_level(_member_document_permission(db, shared, doc, member)) < 1:
        raise HTTPException(status_code=403, detail="You cannot open this document.")
    if filetypes.preview_kind(doc.file_type, doc.mime_type) != "office":
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Text extraction is only needed for Office documents.",
        )
    owner = db.get(User, int(doc.owner_id))
    if owner is None:
        raise HTTPException(status_code=404, detail="The document owner no longer exists.")
    stored = _stored_file(db, doc)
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
    return {
        "text": text,
        "truncated": truncated,
        "characters": len(text),
        "file_type": doc.file_type,
        "original_filename": doc.original_filename,
    }


@router.get("/{team_public_id}/documents/{document_public_id}/editor")
def team_document_editor(
    team_public_id: str,
    document_public_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Editable content for a member whose grant allows editing."""

    team, _ = _team_access(db, user, team_public_id)
    doc, shared, member = _team_document(db, team, user, document_public_id)
    if _permission_level(_member_document_permission(db, shared, doc, member)) < 2:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This document is shared with view-only access.",
        )
    owner = db.get(User, int(doc.owner_id))
    if owner is None:
        raise HTTPException(status_code=404, detail="The document owner no longer exists.")
    return _editor_state(owner, doc, _stored_file(db, doc))


@router.put("/{team_public_id}/documents/{document_public_id}/content")
def team_save_content(
    team_public_id: str,
    document_public_id: str,
    payload: EditorSaveIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Save a member's edit; a new version is written to the owner's vault."""

    team, _ = _team_access(db, user, team_public_id)
    doc, shared, member = _team_document(db, team, user, document_public_id)
    if _permission_level(_member_document_permission(db, shared, doc, member)) < 2:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This document is shared with view-only access.",
        )
    owner = db.get(User, int(doc.owner_id))
    if owner is None:
        raise HTTPException(status_code=404, detail="The document owner no longer exists.")
    return _save_content(
        db,
        owner,
        doc,
        _stored_file(db, doc),
        payload,
        note=f"Edited in the {team.name} team",
        editor_id=int(user.id),
    )
