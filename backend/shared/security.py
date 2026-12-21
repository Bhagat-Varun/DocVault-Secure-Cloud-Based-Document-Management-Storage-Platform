"""Password, token and request security for the DocVault services.

Everything here uses the Python standard library so the slim runtime image does
not need extra native packages. Hashing, token signing and comparison are all
constant-time where it matters.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from datetime import datetime, timedelta, timezone

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import Session as UserSession
from .models import User

# ---------------------------------------------------------------------------
# Admin key (content admin console)
# ---------------------------------------------------------------------------


def require_admin(
    x_admin_key: str | None = Header(default=None, alias="X-Admin-Key"),
    authorization: str | None = Header(default=None),
) -> None:
    """Validate the shared admin key.

    The key is intentionally supplied through an environment variable and is
    never stored in the database. It is suitable for an internal admin console
    sitting behind the gateway.
    """

    supplied = x_admin_key
    if not supplied and authorization:
        scheme, _, value = authorization.partition(" ")
        if scheme.lower() == "bearer":
            supplied = value.strip()

    if (
        not settings.admin_break_glass_enabled
        or not supplied
        or not secrets.compare_digest(
            supplied.encode("utf-8"), settings.admin_api_key.encode("utf-8")
        )
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="A valid admin key is required.",
            headers={"WWW-Authenticate": "X-Admin-Key"},
        )


# ---------------------------------------------------------------------------
# Passwords — scrypt with a per-password salt
# ---------------------------------------------------------------------------

_SCRYPT_N = 2**14
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32
_SCRYPT_PREFIX = "scrypt"


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    return "$".join(
        (
            _SCRYPT_PREFIX,
            str(_SCRYPT_N),
            str(_SCRYPT_R),
            str(_SCRYPT_P),
            base64.b64encode(salt).decode("ascii"),
            base64.b64encode(derived).decode("ascii"),
        )
    )


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        prefix, n, r, p, salt_b64, hash_b64 = stored.split("$")
        if prefix != _SCRYPT_PREFIX:
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(hash_b64)
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(expected),
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(derived, expected)


def password_policy_errors(password: str) -> list[str]:
    """Mirror the frontend rules so the API cannot be bypassed."""

    errors: list[str] = []
    if len(password) < 12:
        errors.append("Password must be at least 12 characters.")
    if len(password) > 200:
        errors.append("Password must be at most 200 characters.")
    if not any(ch.isupper() for ch in password):
        errors.append("Password must include an uppercase letter.")
    if not any(ch.islower() for ch in password):
        errors.append("Password must include a lowercase letter.")
    if not any(ch.isdigit() for ch in password):
        errors.append("Password must include a number.")
    if not any(not ch.isalnum() for ch in password):
        errors.append("Password must include a special character.")
    return errors


# ---------------------------------------------------------------------------
# Stateless access tokens (JWT, HS256)
# ---------------------------------------------------------------------------


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def create_access_token(user_id: int, session_id: int, *, ttl_minutes: int | None = None) -> str:
    now = int(time.time())
    ttl = (ttl_minutes if ttl_minutes is not None else settings.access_token_ttl_minutes) * 60
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "iss": settings.jwt_issuer,
        "sub": str(user_id),
        "sid": session_id,
        "iat": now,
        "exp": now + ttl,
        "jti": secrets.token_urlsafe(16),
    }
    segments = [
        _b64url_encode(json.dumps(header, separators=(",", ":")).encode()),
        _b64url_encode(json.dumps(payload, separators=(",", ":")).encode()),
    ]
    signing_input = ".".join(segments).encode("ascii")
    signature = hmac.new(
        settings.jwt_secret.encode("utf-8"), signing_input, hashlib.sha256
    ).digest()
    segments.append(_b64url_encode(signature))
    return ".".join(segments)


def decode_access_token(token: str) -> dict | None:
    try:
        header_b64, payload_b64, signature_b64 = token.split(".")
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected = hmac.new(
            settings.jwt_secret.encode("utf-8"), signing_input, hashlib.sha256
        ).digest()
        if not hmac.compare_digest(expected, _b64url_decode(signature_b64)):
            return None
        header = json.loads(_b64url_decode(header_b64))
        if header.get("alg") != "HS256":
            return None
        payload = json.loads(_b64url_decode(payload_b64))
    except (ValueError, TypeError, json.JSONDecodeError):
        return None
    if payload.get("iss") != settings.jwt_issuer:
        return None
    if int(payload.get("exp", 0)) <= int(time.time()):
        return None
    return payload


# ---------------------------------------------------------------------------
# Session tokens
# ---------------------------------------------------------------------------


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hash_otp(email: str, code: str) -> str:
    """Bind an OTP hash to the email so identical codes do not collide."""

    return hmac.new(
        settings.jwt_secret.encode("utf-8"),
        f"{email.strip().lower()}:{code}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def session_expiry() -> datetime:
    return utcnow() + timedelta(minutes=settings.access_token_ttl_minutes)


# ---------------------------------------------------------------------------
# Request authentication
# ---------------------------------------------------------------------------


class AuthContext:
    """Authenticated caller plus the transport used to present the token."""

    __slots__ = ("user", "session", "via_cookie")

    def __init__(self, user: User, session: UserSession, via_cookie: bool) -> None:
        self.user = user
        self.session = session
        self.via_cookie = via_cookie


def _extract_token(request: Request, authorization: str | None) -> tuple[str | None, bool]:
    cookie_token = request.cookies.get(settings.session_cookie_name)
    if cookie_token:
        return cookie_token, True
    if authorization:
        scheme, _, value = authorization.partition(" ")
        if scheme.lower() == "bearer" and value.strip():
            return value.strip(), False
    return None, False


def _unauthorized(detail: str = "Authentication required.") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_auth_context(
    request: Request,
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> AuthContext:
    token, via_cookie = _extract_token(request, authorization)
    if not token:
        raise _unauthorized()

    payload = decode_access_token(token)
    if not payload:
        raise _unauthorized("Your session has expired. Please sign in again.")

    # Cookie-authenticated writes need the CSRF header. Cross-site forms cannot
    # set custom headers, and the CORS allow-list blocks foreign fetch clients.
    if (
        via_cookie
        and settings.require_csrf_header
        and request.method not in {"GET", "HEAD", "OPTIONS"}
        and request.headers.get("x-requested-with") != "docvault-web"
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Request blocked: missing same-origin marker.",
        )

    session_row = db.scalar(
        select(UserSession).where(
            UserSession.session_token_hash == hash_token(token),
            UserSession.id == int(payload.get("sid", 0)),
        )
    )
    if (
        session_row is None
        or session_row.revoked_at is not None
        or (session_row.expires_at and session_row.expires_at < utcnow())
    ):
        raise _unauthorized("This session is no longer valid. Please sign in again.")

    user = db.scalar(
        select(User).where(
            User.id == int(payload["sub"]),
            User.deleted_at.is_(None),
        )
    )
    if user is None:
        raise _unauthorized()
    if user.status in {"suspended", "deleted"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is not active. Contact support.",
        )

    session_row.last_seen_at = utcnow()
    return AuthContext(user=user, session=session_row, via_cookie=via_cookie)


def get_current_user(context: AuthContext = Depends(get_auth_context)) -> User:
    return context.user


def get_optional_user(
    request: Request,
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User | None:
    """Resolve the signed-in user without raising when the visitor has no session.

    Used by read-only bootstrap endpoints (for example `GET /api/auth/me`) so a
    signed-out visitor receives an empty answer instead of a 401 that every
    browser logs as a console error.
    """

    token, _ = _extract_token(request, authorization)
    if not token:
        return None
    try:
        return get_auth_context(request=request, authorization=authorization, db=db).user
    except HTTPException:
        return None
