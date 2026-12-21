"""Lightweight arithmetic captcha for public auth endpoints.

The question is rendered as text (small, high-contrast, accessible) while the
answer never leaves the server: only a keyed hash of the answer is stored. Each
challenge is single-use and short-lived.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session

from shared.config import settings
from shared.models import AuthCaptcha
from shared.security import utcnow


def _answer_hash(challenge_id: str, answer: str) -> str:
    return hmac.new(
        settings.jwt_secret.encode("utf-8"),
        f"{challenge_id}:{answer.strip()}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def create_captcha(db: Session) -> tuple[str, str, int]:
    challenge_id = secrets.token_urlsafe(18)
    left = secrets.randbelow(8) + 2
    right = secrets.randbelow(8) + 1
    if secrets.randbelow(2):
        prompt, answer = f"{left} + {right}", left + right
    else:
        if right > left:
            left, right = right, left
        prompt, answer = f"{left} \u2212 {right}", left - right

    now = utcnow()
    db.execute(delete(AuthCaptcha).where(AuthCaptcha.expires_at < now))
    db.add(
        AuthCaptcha(
            id=challenge_id,
            answer_hash=_answer_hash(challenge_id, str(answer)),
            expires_at=now + timedelta(seconds=settings.captcha_ttl_seconds),
            created_at=now,
        )
    )
    db.commit()
    return challenge_id, prompt, settings.captcha_ttl_seconds


def consume_captcha(db: Session, challenge_id: str, answer: str) -> bool:
    """Check and burn a challenge. Returns False for any failure."""

    if not challenge_id or not answer:
        return False

    row = db.get(AuthCaptcha, challenge_id)
    if row is None or row.consumed_at is not None:
        return False
    if row.expires_at < utcnow():
        db.delete(row)
        db.commit()
        return False

    valid = hmac.compare_digest(row.answer_hash, _answer_hash(challenge_id, answer))
    row.consumed_at = utcnow()
    db.commit()
    return valid
