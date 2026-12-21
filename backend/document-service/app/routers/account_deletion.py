"""Permanent, self-service account deletion.

Runs in document-service because that is the only service with storage (S3 or
local) configured. All services share one MySQL database, so every user-owned
row can be removed in a single transaction here.

No personal data is written to logs: only counts of cleaned-up records are
reported after the fact.
"""

from __future__ import annotations

import logging
import re
import time
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session

from shared import s3 as s3util
from shared.audit import client_ip, log_audit, user_agent
from shared.config import settings
from shared.database import get_db
from shared.models import (
    AuditEvent,
    AuthOtp,
    ContactMessage,
    Document,
    DocumentCategory,
    DocumentComment,
    DocumentFile,
    DocumentReminder,
    DocumentVersion,
    Invoice,
    LoginAttempt,
    Notification,
    NotificationPreference,
    PasswordResetToken,
    PendingRegistration,
    Session as UserSession,
    SharedLink,
    Subscription,
    Team,
    TeamDocument,
    TeamDocumentShare,
    TeamMember,
    User,
    UserOnboarding,
    UserSecuritySettings,
    UserStorage,
    UserVault,
)
from shared.ratelimit import hit
from shared.security import get_current_user, verify_password

from .. import storage

router = APIRouter(prefix="/api/account", tags=["account"])


def _audit(db: Session, user_id: int, action: str, request: Request | None = None, **kwargs) -> None:
    log_audit(
        db,
        actor_id=user_id,
        action=action,
        ip=client_ip(request) if request is not None else None,
        ua=user_agent(request) if request is not None else None,
        **kwargs,
    )

logger = logging.getLogger("docvault.account_deletion")

AVATAR_NAME = re.compile(r"^[A-Za-z0-9_-]{1,60}\.(jpg|png|webp)$")
AVATAR_DIR = Path("/srv/avatars")


class DeleteAccountIn(BaseModel):
    confirmation: str = Field(min_length=1, max_length=200)


class DeleteAccountOut(BaseModel):
    message: str


class PasswordCheckOut(BaseModel):
    valid: bool


def _ids(db: Session, statement) -> list[int]:
    return [int(row) for row in db.scalars(statement)]


_VERIFY_MAX = 12
_VERIFY_WINDOW = 60


@router.post("/verify-password", response_model=PasswordCheckOut)
def verify_password_for_deletion(
    payload: DeleteAccountIn,
    user: User = Depends(get_current_user),
) -> PasswordCheckOut:
    """Check the creation-time password without changing anything.

    Used only to enable the confirmation button in the UI. The final DELETE
    request repeats this check on the server.
    """
    uid = int(user.id)
    # Shared database counter, so the limit holds across workers and replicas;
    # the old per-process dictionary reset whenever a worker restarted.
    if not hit(
        f"account-verify:user:{uid}",
        limit=_VERIFY_MAX,
        window_seconds=_VERIFY_WINDOW,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Try again later.",
            headers={"Retry-After": str(_VERIFY_WINDOW)},
        )
    return PasswordCheckOut(valid=_confirmation_valid(user, payload.confirmation))


def _confirmation_valid(user: User, secret: str) -> bool:
    """Compare the typed secret with the account's creation-time password.

    Local accounts use their scrypt hash; accounts without a password (for
    example Google sign-in) confirm with the literal word DELETE.
    """
    secret = (secret or "").strip()
    if user.password_hash:
        return verify_password(secret, user.password_hash)
    return secret.upper() == "DELETE"


@router.delete("", response_model=DeleteAccountOut)
def delete_account(
    payload: DeleteAccountIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DeleteAccountOut:
    uid = int(user.id)
    email = (user.email or "").strip().lower()
    # Deletion is irreversible, so the confirmation check is limited too.
    if not hit(f"account-delete:user:{uid}", limit=5, window_seconds=3600):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many deletion attempts. Please contact support.",
            headers={"Retry-After": "3600"},
        )
    # Server-side verification is always repeated here, even when the UI
    # already checked it, so a forged request can never delete an account.
    if not _confirmation_valid(user, payload.confirmation):
        raise HTTPException(status_code=400, detail="Incorrect password.")

    doc_ids = _ids(
        db, select(Document.id).where(Document.owner_id == uid)
    )
    owned_team_ids = _ids(db, select(Team.id).where(Team.owner_id == uid))
    member_ids = _ids(
        db,
        select(TeamMember.id).where(
            TeamMember.user_id == uid, TeamMember.status == "active"
        ),
    )

    # Never delete another member's data: block while the user still owns a
    # team with other active members.
    if owned_team_ids:
        shared_teams = list(
            db.scalars(
                select(Team.name).where(
                    Team.id.in_(owned_team_ids),
                    TeamMember.team_id.in_(owned_team_ids),
                    TeamMember.status == "active",
                    TeamMember.user_id != uid,
                ).distinct()
            )
        )
        if shared_teams:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "You still own a team with other members: "
                    + ", ".join(shared_teams[:5])
                    + ". Transfer or remove it before deleting your account."
                ),
            )

    owned_team_doc_ids = _ids(
        db,
        select(TeamDocument.id).where(TeamDocument.team_id.in_(owned_team_ids)),
    ) if owned_team_ids else []

    object_keys = set()
    if doc_ids:
        object_keys.update(
            db.scalars(
                select(DocumentFile.object_key).where(
                    DocumentFile.document_id.in_(doc_ids)
                )
            )
        )
        object_keys.update(
            db.scalars(
                select(DocumentVersion.object_key).where(
                    DocumentVersion.document_id.in_(doc_ids)
                )
            )
        )
    object_keys = {key for key in object_keys if key}

    # ---- One transaction for every database row ---------------------------
    try:
        if owned_team_doc_ids:
            db.execute(
                delete(TeamDocumentShare).where(
                    TeamDocumentShare.team_document_id.in_(owned_team_doc_ids)
                )
            )
        if member_ids:
            db.execute(
                delete(TeamDocumentShare).where(
                    TeamDocumentShare.member_id.in_(member_ids)
                )
            )
        team_doc_conditions = []
        if doc_ids:
            team_doc_conditions.append(TeamDocument.document_id.in_(doc_ids))
        if owned_team_doc_ids:
            team_doc_conditions.append(TeamDocument.id.in_(owned_team_doc_ids))
        if team_doc_conditions:
            db.execute(
                delete(TeamDocument).where(or_(*team_doc_conditions))
            )

        comment_conditions = [DocumentComment.author_id == uid]
        if doc_ids:
            comment_conditions.append(DocumentComment.document_id.in_(doc_ids))
        if owned_team_ids:
            comment_conditions.append(DocumentComment.team_id.in_(owned_team_ids))
        db.execute(delete(DocumentComment).where(or_(*comment_conditions)))

        member_conditions = [
            or_(TeamMember.user_id == uid, TeamMember.invited_by == uid)
        ]
        if owned_team_ids:
            member_conditions.append(TeamMember.team_id.in_(owned_team_ids))
        db.execute(delete(TeamMember).where(or_(*member_conditions)))

        if owned_team_ids:
            db.execute(delete(Team).where(Team.id.in_(owned_team_ids)))

        share_conditions = [SharedLink.created_by == uid]
        if doc_ids:
            share_conditions.append(SharedLink.document_id.in_(doc_ids))
        db.execute(delete(SharedLink).where(or_(*share_conditions)))

        reminder_conditions = [DocumentReminder.user_id == uid]
        if doc_ids:
            reminder_conditions.append(DocumentReminder.document_id.in_(doc_ids))
        db.execute(delete(DocumentReminder).where(or_(*reminder_conditions)))

        if doc_ids:
            db.execute(
                delete(DocumentVersion).where(DocumentVersion.document_id.in_(doc_ids))
            )
            db.execute(
                delete(DocumentFile).where(DocumentFile.document_id.in_(doc_ids))
            )
            db.execute(delete(Document).where(Document.owner_id == uid))

        db.execute(delete(DocumentCategory).where(DocumentCategory.user_id == uid))
        db.execute(delete(Subscription).where(Subscription.user_id == uid))
        db.execute(delete(Invoice).where(Invoice.user_id == uid))
        # Keep the audit trail append-only: anonymise the rows instead of removing
        # them, so the historical record of this deletion survives.
        db.execute(
            update(AuditEvent).where(AuditEvent.user_id == uid).values(
                user_id=None, target_label=None
            )
        )
        _audit(
            db,
            uid,
            "account.deletion_request",
            request=request,
            target_type="user",
            target_id=str(user.public_id),
            target_label=email,
            metadata={"documents": len(doc_ids), "storage_objects": len(object_keys)},
        )
        # Write the audit row before the user row disappears: the foreign key on
        # audit_events.user_id would otherwise reject the insert once the last
        # statement below has removed the account.
        db.flush()
        db.execute(delete(UserOnboarding).where(UserOnboarding.user_id == uid))
        db.execute(
            delete(UserSecuritySettings).where(UserSecuritySettings.user_id == uid)
        )
        db.execute(
            delete(NotificationPreference).where(
                NotificationPreference.user_id == uid
            )
        )
        db.execute(delete(Notification).where(Notification.user_id == uid))
        db.execute(delete(UserVault).where(UserVault.owner_id == uid))
        db.execute(delete(UserStorage).where(UserStorage.user_id == uid))
        db.execute(delete(UserSession).where(UserSession.user_id == uid))
        db.execute(
            delete(PasswordResetToken).where(PasswordResetToken.user_id == uid)
        )
        db.execute(delete(ContactMessage).where(ContactMessage.user_id == uid))
        if email:
            db.execute(delete(AuthOtp).where(AuthOtp.email == email))
            db.execute(delete(LoginAttempt).where(LoginAttempt.email == email))
            db.execute(
                delete(PendingRegistration).where(
                    PendingRegistration.email == email
                )
            )
        db.execute(delete(User).where(User.id == uid))
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("account deletion failed for user id %s: %s", uid, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="We could not delete your account. Please try again.",
        ) from exc

    # ---- Physical files: retry each key, never log the key itself ---------
    failed = 0
    for key in sorted(object_keys):
        for attempt in range(3):
            try:
                storage.delete_object_versions(key)
                break
            except Exception:
                if attempt == 2:
                    failed += 1
                else:
                    time.sleep(0.2 * (attempt + 1))

    filename = (user.avatar_url or "").rsplit("/", 1)[-1]
    if AVATAR_NAME.fullmatch(filename):
        for attempt in range(3):
            try:
                if settings.avatar_backend == "s3":
                    # Production keeps avatars in the document bucket.
                    s3util.client().delete_object(
                        Bucket=settings.s3_bucket, Key=f"avatars/{filename}"
                    )
                else:
                    avatar = AVATAR_DIR / filename
                    if avatar.exists():
                        avatar.unlink()
                break
            except Exception:
                if attempt == 2:
                    failed += 1
                else:
                    time.sleep(0.2 * (attempt + 1))

    if failed:
        logger.warning("account deletion left %s storage object(s) pending", failed)

    return DeleteAccountOut(message="Your account has been deleted.")
