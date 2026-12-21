"""Self-service account details and session management.

Every query is scoped to the authenticated user, so a session id from another
account can never be inspected or revoked (broken access control).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import avatar_store
from ..auth_schemas import AvatarOut, MessageOut, ProfileUpdateIn, UserOut, UserSessionOut
from shared.audit import client_ip, log_audit, user_agent
from shared.database import get_db
from shared.models import Session as UserSession, User
from shared.security import (
    AuthContext,
    get_auth_context,
    get_current_user,
    utcnow,
)

router = APIRouter(prefix="/api/auth", tags=["account"])


def _audit(
    db: Session,
    *,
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


@router.patch("/me", response_model=UserOut)
def update_me(
    payload: ProfileUpdateIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nothing to update.",
        )

    for field in ("name", "display_name", "phone", "company", "job_title"):
        if field in changes:
            setattr(user, field, changes[field])

    user.updated_at = utcnow()
    _audit(
        db,
        user_id=int(user.id),
        action="profile.updated",
        request=request,
        target_type="user",
        target_id=str(user.public_id),
        target_label=user.name,
        metadata={"fields": sorted(changes)},
    )
    db.commit()
    db.refresh(user)
    return UserOut.from_user(user)


@router.post("/me/avatar", response_model=AvatarOut)
async def upload_avatar(
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AvatarOut:
    """Validate, store and activate a cropped avatar for the signed-in user."""
    data, extension = avatar_store.validate_upload(file)
    filename, url = avatar_store.store(user.public_id, data, extension)
    previous = user.avatar_url
    user.avatar_url = url
    user.updated_at = utcnow()
    db.commit()
    db.refresh(user)
    if previous != url:
        avatar_store.remove(previous)
    _audit(
        db,
        user_id=int(user.id),
        action="profile.avatar_uploaded",
        request=request,
        target_type="user",
        target_id=str(user.public_id),
        target_label=user.name,
    )
    db.commit()
    return AvatarOut(avatar_url=user.avatar_url, message="Profile photo updated.")


@router.delete("/me/avatar", response_model=AvatarOut)
def delete_avatar(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AvatarOut:
    """Remove the current avatar and delete its stored file."""
    previous = user.avatar_url
    user.avatar_url = None
    user.updated_at = utcnow()
    db.commit()
    db.refresh(user)
    avatar_store.remove(previous)
    _audit(
        db,
        user_id=int(user.id),
        action="profile.avatar_removed",
        request=request,
        target_type="user",
        target_id=str(user.public_id),
        target_label=user.name,
    )
    db.commit()
    return AvatarOut(avatar_url=None, message="Profile photo removed.")


@router.get("/avatar/{filename}")
def get_avatar(
    filename: str,
    user: User = Depends(get_current_user),
) -> Response:
    """Serve a stored avatar to authenticated clients on the same origin."""
    if avatar_store.is_s3():
        stored = avatar_store.read(filename)
        if stored is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found.")
        data, media_type = stored
        return Response(content=data, media_type=media_type)
    path = avatar_store.path_for(filename)
    if path is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found.")
    media = (
        "image/jpeg" if path.suffix == ".jpg" else "image/webp" if path.suffix == ".webp" else "image/png"
    )
    return FileResponse(path, media_type=media)


@router.get("/sessions", response_model=list[UserSessionOut])
def list_sessions(
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[UserSessionOut]:
    rows = db.scalars(
        select(UserSession)
        .where(
            UserSession.user_id == context.user.id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > utcnow(),
        )
        .order_by(UserSession.last_seen_at.desc(), UserSession.id.desc())
    )
    current_id = int(context.session.id) if context.session is not None else None
    return [UserSessionOut.from_row(row, current_id) for row in rows]


@router.post("/sessions/revoke-others", response_model=MessageOut)
def revoke_other_sessions(
    request: Request,
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> MessageOut:
    current_id = int(context.session.id) if context.session is not None else None
    rows = db.scalars(
        select(UserSession).where(
            UserSession.user_id == context.user.id,
            UserSession.revoked_at.is_(None),
            UserSession.id != current_id,
        )
    ).all()
    now = utcnow()
    for row in rows:
        row.revoked_at = now
    if rows:
        _audit(
            db,
            user_id=int(context.user.id),
            action="session.revoked_others",
            request=request,
        )
    db.commit()
    count = len(rows)
    if count == 0:
        return MessageOut(message="No other sessions were signed in.")
    return MessageOut(message=f"Signed out {count} other session(s).")


@router.delete("/sessions/{session_id}", response_model=MessageOut)
def revoke_session(
    session_id: int,
    request: Request,
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> MessageOut:
    row = db.scalar(
        select(UserSession).where(
            UserSession.id == session_id,
            UserSession.user_id == context.user.id,
        )
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found."
        )
    if context.session is not None and int(row.id) == int(context.session.id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This is the session you are using. Sign out instead.",
        )
    if row.revoked_at is None:
        row.revoked_at = utcnow()
        _audit(
            db,
            user_id=int(context.user.id),
            action="session.revoked",
            request=request,
        )
        db.commit()
    return MessageOut(message="Session signed out.")
