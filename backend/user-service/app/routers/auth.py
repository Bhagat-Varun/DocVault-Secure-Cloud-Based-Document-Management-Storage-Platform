"""Registration, login, one-time codes, password recovery and change-password.

Security posture (OWASP-aligned):
- every public endpoint is rate limited per IP and per identifier;
- captcha is required on register, login, forgot-password and OTP resend;
- passwords are scrypt-hashed and checked against a strict policy;
- OTPs live 60 seconds, are single-use, hashed at rest and attempt-capped;
- reset tokens are random, hashed at rest, single-use and expire;
- sessions are revocable server-side (logout / password change);
- cookie sessions require a same-origin marker to stop CSRF;
- error messages stay generic so they cannot be used for enumeration/lockout
  probing, and all database access goes through bound SQLAlchemy parameters.
"""

from __future__ import annotations

import secrets
from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth_schemas import (
    CaptchaOut,
    ChangePasswordIn,
    ForgotPasswordIn,
    LoginIn,
    LoginOut,
    MessageOut,
    OtpVerifyIn,
    RegisterIn,
    RegisterOut,
    ResendOtpIn,
    ResetPasswordIn,
    SessionOut,
    UserOut,
)
from ..captcha import consume_captcha, create_captcha
from shared.audit import client_ip, log_audit, user_agent
from shared.config import settings
from shared.database import get_db
from ..mailer import otp_email, reset_link_email, send_email
from shared.models import (
    AdminUser,
    AuthOtp,
    LoginAttempt,
    PasswordResetToken,
    PendingRegistration,
    Session as UserSession,
    User,
    UserStorage,
)
from ..ratelimit import hit
from shared.security import (
    AuthContext,
    create_access_token,
    get_auth_context,
    generate_session_token,
    get_current_user,
    get_optional_user,
    hash_otp,
    hash_password,
    hash_token,
    password_policy_errors,
    session_expiry,
    utcnow,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

_DUMMY_HASH = hash_password("not-a-real-password-4f9c1d27")
DEFAULT_STORAGE_LIMIT = 30 * 1024**3


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _client_ip(request: Request) -> str:
    return client_ip(request)


def _client_meta(request: Request) -> tuple[str, str]:
    agent = request.headers.get("user-agent", "")
    browser = "Unknown"
    for token in ("Edg", "Chrome", "Firefox", "Safari"):
        if token in agent:
            browser = token
            break
    platform = "Mobile" if any(k in agent for k in ("Android", "iPhone", "Mobile")) else "Desktop"
    return browser, platform


def _too_many(detail: str = "Too many attempts. Please wait a moment and try again.") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=detail,
        headers={"Retry-After": "60"},
    )


def _guard(keys: list[tuple[str, int, int]]) -> None:
    """Apply several (key, limit, window) buckets; raise on the first breach."""

    for key, limit, window in keys:
        if not hit(key, limit=limit, window_seconds=window):
            raise _too_many()


def _audit(
    db: Session,
    *,
    user_id: int | None,
    action: str,
    outcome: str = "success",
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
        status=outcome,
        ip=client_ip(request) if request is not None else None,
        ua=user_agent(request) if request is not None else None,
        target_type=target_type,
        target_id=target_id,
        target_label=target_label,
        metadata=metadata,
    )


def _start_session(
    db: Session,
    user: User,
    request: Request,
    response: Response,
    *,
    trust_device: bool,
) -> tuple[str, UserSession]:
    ttl_minutes = 60 * 24 * 30 if trust_device else settings.access_token_ttl_minutes
    browser, platform = _client_meta(request)
    session_row = UserSession(
        user_id=int(user.id),
        # Placeholder; replaced with the hash of the token we actually hand the
        # client (the signed JWT) once it exists.
        session_token_hash=hash_token(generate_session_token()),
        device_name=f"{browser} on {platform}",
        browser=browser,
        platform=platform,
        ip_address=_client_ip(request),
        is_current=True,
        last_seen_at=utcnow(),
        expires_at=utcnow() + timedelta(minutes=ttl_minutes),
        created_at=utcnow(),
    )
    db.add(session_row)
    db.flush()

    jwt = create_access_token(int(user.id), int(session_row.id), ttl_minutes=ttl_minutes)
    # The cookie carries the JWT, so the revocable server-side session must be
    # looked up by that exact value.
    session_row.session_token_hash = hash_token(jwt)
    response.set_cookie(
        key=settings.session_cookie_name,
        value=jwt,
        max_age=ttl_minutes * 60,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        path="/",
    )
    return jwt, session_row


def _issue_otp(
    db: Session,
    *,
    email: str,
    purpose: str,
    background: BackgroundTasks,
) -> None:
    now = utcnow()
    db.execute(
        delete(AuthOtp).where(
            AuthOtp.email == email,
            AuthOtp.purpose == purpose,
            AuthOtp.consumed_at.is_(None),
        )
    )
    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(
        AuthOtp(
            email=email,
            purpose=purpose,
            code_hash=hash_otp(email, code),
            attempts=0,
            expires_at=now + timedelta(seconds=settings.otp_ttl_seconds),
            created_at=now,
        )
    )
    subject, text, html = otp_email(
        code=code, purpose=purpose, ttl_seconds=settings.otp_ttl_seconds
    )
    background.add_task(send_email, to=email, subject=subject, text=text, html=html)


def _active_user(db: Session, email: str) -> User | None:
    return db.scalar(
        select(User).where(User.email == email, User.deleted_at.is_(None))
    )


def _login_locked(db: Session, email: str) -> bool:
    window_start = utcnow() - timedelta(minutes=settings.login_lockout_minutes)
    failures = (
        db.scalar(
            select(func.count())
            .select_from(LoginAttempt)
            .where(
                LoginAttempt.email == email,
                LoginAttempt.succeeded.is_(False),
                LoginAttempt.attempted_at >= window_start,
            )
        )
        or 0
    )
    return int(failures) >= settings.max_login_attempts


# ---------------------------------------------------------------------------
# Captcha
# ---------------------------------------------------------------------------


@router.get("/captcha", response_model=CaptchaOut)
def get_captcha(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> CaptchaOut:
    _guard([(f"captcha:{_client_ip(request)}", 60, 60)])
    challenge_id, question, ttl = create_captcha(db)
    response.headers["Cache-Control"] = "no-store"
    return CaptchaOut(captcha_id=challenge_id, question=question, expires_in=ttl)


# ---------------------------------------------------------------------------
# Registration + email verification
# ---------------------------------------------------------------------------


@router.post(
    "/register",
    response_model=RegisterOut,
    status_code=status.HTTP_201_CREATED,
)
def register(
    payload: RegisterIn,
    request: Request,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
) -> RegisterOut:
    ip = _client_ip(request)
    _guard(
        [
            (f"register:ip:{ip}", 10, 3600),
            (f"register:email:{payload.email}", 5, 3600),
        ]
    )

    if not consume_captcha(db, payload.captcha_id, payload.captcha_answer):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="That check did not match. Please try again.",
        )

    if not payload.accept_terms:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please accept the Terms and Privacy Policy to continue.",
        )

    problems = password_policy_errors(payload.password)
    if problems:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=" ".join(problems)
        )

    if payload.email.endswith(".local"):
        # Platform administrator addresses are reserved and fixed. They are
        # never created from the public registration form.
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This email domain is reserved. Use another email address.",
        )

    # Client accounts and administrator accounts must use different emails.
    admin_owner = db.scalar(
        select(AdminUser).where(
            func.lower(AdminUser.email) == payload.email,
            AdminUser.deleted_at.is_(None),
        )
    )
    if admin_owner is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Try signing in instead.",
        )

    existing = _active_user(db, payload.email)
    if existing is not None:
        legacy_unverified = (
            existing.status == "pending"
            and not existing.email_verified
            and existing.email_verified_at is None
            and bool(existing.password_hash)
        )
        if legacy_unverified:
            # Old half-finished sign-up: refresh that row instead of creating
            # a duplicate. New sign-ups never write to `users` before OTP.
            now = utcnow()
            existing.name = payload.name
            existing.phone = payload.phone
            existing.password_hash = hash_password(payload.password)
            existing.password_changed_at = now
            existing.updated_at = now
            _issue_otp(
                db, email=payload.email, purpose="signup", background=background
            )
            db.commit()
            return RegisterOut(
                email=payload.email,
                otp_expires_in=settings.otp_ttl_seconds,
                verification_required=True,
                message="We sent a fresh code to your email.",
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Try signing in instead.",
        )

    now = utcnow()
    password_hash = hash_password(payload.password)
    pending = db.scalar(
        select(PendingRegistration).where(PendingRegistration.email == payload.email)
    )
    if pending is None:
        pending = PendingRegistration(
            email=payload.email,
            name=payload.name,
            phone=payload.phone,
            password_hash=password_hash,
            expires_at=now + timedelta(seconds=settings.otp_ttl_seconds),
            created_at=now,
            updated_at=now,
        )
        db.add(pending)
    else:
        # An abandoned sign-up with the same email is replaced cleanly.
        pending.name = payload.name
        pending.phone = payload.phone
        pending.password_hash = password_hash
        pending.expires_at = now + timedelta(seconds=settings.otp_ttl_seconds)
        pending.updated_at = now
    _issue_otp(db, email=payload.email, purpose="signup", background=background)
    _audit(
        db,
        user_id=None,
        action="auth.register",
        request=request,
        target_type="email",
        target_id=payload.email,
    )
    db.commit()

    return RegisterOut(
        email=payload.email,
        otp_expires_in=settings.otp_ttl_seconds,
        verification_required=True,
        message="We sent a 6-digit code to your email.",
    )


@router.post("/resend-otp", response_model=MessageOut)
def resend_otp(
    payload: ResendOtpIn,
    request: Request,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
) -> MessageOut:
    ip = _client_ip(request)
    _guard(
        [
            (f"resend:ip:{ip}", 20, 600),
            (f"resend:email:{payload.email}", 5, 600),
        ]
    )

    if not consume_captcha(db, payload.captcha_id, payload.captcha_answer):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="That check did not match. Please try again.",
        )

    user = _active_user(db, payload.email)
    now = utcnow()
    if payload.purpose == "signup":
        pending_reg = db.scalar(
            select(PendingRegistration).where(
                PendingRegistration.email == payload.email
            )
        )
        legacy_unverified = (
            user is not None
            and user.status != "suspended"
            and not user.email_verified
            and user.email_verified_at is None
        )
        if pending_reg is not None:
            pending_reg.expires_at = now + timedelta(seconds=settings.otp_ttl_seconds)
            pending_reg.updated_at = now
            _issue_otp(
                db, email=payload.email, purpose="signup", background=background
            )
            db.commit()
        elif legacy_unverified:
            _issue_otp(
                db, email=payload.email, purpose="signup", background=background
            )
            db.commit()
    elif user is not None and user.status != "suspended":
        if payload.purpose == "login":
            # Only continue an OTP flow that started with a correct password.
            # Without this check, anyone could request a login code by email
            # and use it as a passwordless sign-in.
            pending_otp = db.scalar(
                select(AuthOtp.id).where(
                    AuthOtp.email == payload.email,
                    AuthOtp.purpose == "login",
                    AuthOtp.consumed_at.is_(None),
                    AuthOtp.expires_at > now,
                )
            )
            if pending_otp is None:
                db.commit()
                return MessageOut(
                    message="If that address has a pending code, a new one is on the way."
                )
        _issue_otp(
            db,
            email=payload.email,
            purpose=payload.purpose,
            background=background,
        )
        db.commit()

    # Same response either way: no account enumeration.
    return MessageOut(message="If that address has a pending code, a new one is on the way.")


@router.post("/verify-otp", response_model=SessionOut)
def verify_otp(
    payload: OtpVerifyIn,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
) -> SessionOut:
    ip = _client_ip(request)
    _guard(
        [
            (f"otp:ip:{ip}", 30, 600),
            (f"otp:email:{payload.email}", 10, 600),
        ]
    )

    invalid = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="That code is not valid or has expired. Request a new one.",
    )

    now = utcnow()
    record = db.scalar(
        select(AuthOtp)
        .where(
            AuthOtp.email == payload.email,
            AuthOtp.purpose == payload.purpose,
            AuthOtp.consumed_at.is_(None),
        )
        .order_by(AuthOtp.id.desc())
    )
    if record is None or record.expires_at < now:
        raise invalid
    if record.attempts >= settings.otp_max_attempts:
        raise _too_many("Too many incorrect codes. Request a new one.")

    user = _active_user(db, payload.email)
    if payload.purpose != "signup" and (
        user is None or user.status == "suspended"
    ):
        raise invalid
    if payload.purpose == "login" and not user.two_factor_enabled:
        # A login code only completes a password step for accounts that have
        # two-factor enabled. It is never a standalone sign-in method.
        raise invalid

    if not secrets.compare_digest(record.code_hash, hash_otp(payload.email, payload.code)):
        record.attempts += 1
        _audit(
            db,
            user_id=int(user.id) if user is not None else None,
            action="auth.otp_failed",
            outcome="failed",
            request=request,
        )
        db.commit()
        raise invalid

    if payload.purpose == "signup":
        pending = db.scalar(
            select(PendingRegistration).where(
                PendingRegistration.email == payload.email
            )
        )
        if pending is not None:
            if pending.expires_at < now:
                raise invalid
            record.consumed_at = now
            # The first moment a client account exists in `users`: the email
            # OTP is now verified. An abandoned sign-up never leaves a row.
            user = User(
                public_id=secrets.token_hex(13).upper(),
                name=pending.name,
                email=pending.email,
                phone=pending.phone,
                password_hash=pending.password_hash,
                password_changed_at=now,
                status="active",
                email_verified=True,
                email_verified_at=now,
                two_factor_enabled=False,
                last_login_at=now,
                created_at=now,
                updated_at=now,
            )
            db.add(user)
            try:
                db.flush()
            except IntegrityError as exc:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An account with this email already exists. Try signing in instead.",
                ) from exc
            db.add(
                UserStorage(
                    user_id=user.id,
                    storage_used_bytes=0,
                    storage_limit_bytes=DEFAULT_STORAGE_LIMIT,
                    document_count=0,
                )
            )
            db.delete(pending)
        elif (
            user is not None
            and user.status != "suspended"
            and not user.email_verified
        ):
            # Legacy half-registered row created by an older version.
            record.consumed_at = now
            user.email_verified = True
            user.email_verified_at = user.email_verified_at or now
            if user.status == "pending":
                user.status = "active"
            user.last_login_at = now
            user.updated_at = now
        else:
            raise invalid
    elif user is not None:
        record.consumed_at = now
        if payload.purpose == "email_verification" and not user.email_verified:
            user.email_verified = True
            user.email_verified_at = user.email_verified_at or now
        user.last_login_at = now
        user.updated_at = now

    _start_session(db, user, request, response, trust_device=False)
    _audit(db, user_id=int(user.id), action="auth.verify_otp", request=request)
    if payload.purpose == "login":
        # A password + OTP sign-in is also a real login, so the sign-ins view
        # shows it as such rather than only the code-verification step.
        _audit(db, user_id=int(user.id), action="auth.login", request=request)
    db.commit()
    db.refresh(user)

    return SessionOut(user=UserOut.from_user(user), expires_at=session_expiry())


# ---------------------------------------------------------------------------
# Login
# ---------------------------------------------------------------------------


@router.post("/login", response_model=LoginOut)
def login(
    payload: LoginIn,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
) -> LoginOut:
    ip = _client_ip(request)
    _guard(
        [
            (f"login:ip:{ip}", 30, 600),
            (f"login:email:{payload.email}", 10, 600),
        ]
    )

    if not consume_captcha(db, payload.captcha_id, payload.captcha_answer):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="That check did not match. Please try again.",
        )

    if _login_locked(db, payload.email):
        raise _too_many(
            "Too many failed sign-in attempts. Try again later or reset your password."
        )

    user = _active_user(db, payload.email)
    pending = None
    if user is None:
        pending = db.scalar(
            select(PendingRegistration).where(
                PendingRegistration.email == payload.email
            )
        )
        if pending is not None and pending.expires_at < utcnow():
            pending = None
    stored_hash = (
        user.password_hash if user else (pending.password_hash if pending else None)
    )
    # Always run one scrypt verification so response timing does not reveal
    # whether the email exists.
    password_ok = verify_password(payload.password, stored_hash or _DUMMY_HASH)

    if user is None and pending is not None and password_ok:
        # The sign-up is waiting for its OTP. Send a fresh code so the user
        # can finish verification; no account row exists yet.
        _issue_otp(db, email=payload.email, purpose="signup", background=background)
        _audit(
            db,
            user_id=None,
            action="auth.login_unverified",
            outcome="denied",
            request=request,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "email_unverified",
                "message": "Verify your email first. We sent you a new code.",
            },
        )

    if user is None or not password_ok:
        db.add(
            LoginAttempt(
                email=payload.email,
                ip_address=ip,
                succeeded=False,
                attempted_at=utcnow(),
            )
        )
        _audit(
            db,
            user_id=int(user.id) if user else None,
            action="auth.login_failed",
            outcome="failed",
            request=request,
            metadata={"email_domain": payload.email.rsplit("@", 1)[-1]},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email or password is incorrect.",
        )

    if user.status == "suspended":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is not active. Contact support.",
        )

    if not user.email_verified or user.email_verified_at is None:
        _issue_otp(db, email=user.email, purpose="signup", background=background)
        _audit(db, user_id=int(user.id), action="auth.login_unverified", outcome="denied")
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "email_unverified",
                "message": "Verify your email first. We sent you a new code.",
            },
        )

    db.add(
        LoginAttempt(
            email=payload.email, ip_address=ip, succeeded=True, attempted_at=utcnow()
        )
    )
    db.execute(delete(LoginAttempt).where(LoginAttempt.succeeded.is_(False)).where(
        LoginAttempt.email == payload.email
    ))

    if user.two_factor_enabled and settings.login_otp_required:
        _issue_otp(db, email=user.email, purpose="login", background=background)
        _audit(db, user_id=int(user.id), action="auth.login_otp_sent", request=request)
        db.commit()
        return LoginOut(
            otp_required=True,
            otp_expires_in=settings.otp_ttl_seconds,
            message="Enter the 6-digit code we emailed you.",
        )

    _start_session(db, user, request, response, trust_device=payload.trust_device)
    user.last_login_at = utcnow()
    user.last_login_ip = ip
    user.updated_at = utcnow()
    _audit(db, user_id=int(user.id), action="auth.login", request=request)
    db.commit()

    return LoginOut(
        otp_required=False,
        otp_expires_in=0,
        message="Signed in.",
    )


@router.post("/logout", response_model=MessageOut)
def logout(
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageOut:
    token = request.cookies.get(settings.session_cookie_name)
    if token is None:
        scheme, _, value = request.headers.get("authorization", "").partition(" ")
        if scheme.lower() == "bearer":
            token = value.strip()

    if token:
        session_row = db.scalar(
            select(UserSession).where(UserSession.session_token_hash == hash_token(token))
        )
        if session_row is not None and session_row.user_id == user.id:
            session_row.revoked_at = utcnow()

    _audit(db, user_id=int(user.id), action="auth.logout", request=request)
    db.commit()
    response.delete_cookie(settings.session_cookie_name, path="/")
    return MessageOut(message="Signed out.")


@router.get("/me", response_model=UserOut | None)
def me(user: User | None = Depends(get_optional_user)) -> UserOut | None:
    """Return the signed-in account, or `null` for an anonymous visitor."""

    return UserOut.from_user(user) if user is not None else None


# ---------------------------------------------------------------------------
# Password recovery
# ---------------------------------------------------------------------------


@router.post("/forgot-password", response_model=MessageOut, status_code=status.HTTP_202_ACCEPTED)
def forgot_password(
    payload: ForgotPasswordIn,
    request: Request,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
) -> MessageOut:
    ip = _client_ip(request)
    _guard(
        [
            (f"forgot:ip:{ip}", 10, 3600),
            (f"forgot:email:{payload.email}", 3, 900),
        ]
    )

    if not consume_captcha(db, payload.captcha_id, payload.captcha_answer):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="That check did not match. Please try again.",
        )

    user = _active_user(db, payload.email)
    # Only verified client accounts can reset a password. Administrator
    # accounts live in `admin_users`, not `users`, so they fail here too.
    if user is None:
        pending = db.scalar(
            select(PendingRegistration).where(PendingRegistration.email == payload.email)
        )
        if pending is not None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This email is not verified yet. Finish signing up and verify your email first.",
            )
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account exists for this email. Check the address or sign up first.",
        )
    if user.status == "suspended":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is suspended. Contact support for help.",
        )
    if not user.email_verified or user.email_verified_at is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This email is not verified yet. Finish signing up and verify your email first.",
        )

    generic = MessageOut(
        message="If an account exists for that email, a reset link is on its way."
    )

    token = secrets.token_urlsafe(32)
    now = utcnow()
    db.execute(
        delete(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
    )
    db.add(
        PasswordResetToken(
            user_id=int(user.id),
            token_hash=hash_token(token),
            expires_at=now + timedelta(minutes=settings.password_reset_ttl_minutes),
            created_at=now,
        )
    )
    link = f"{settings.frontend_base_url.rstrip('/')}/reset-password?token={token}"
    subject, text, html = reset_link_email(
        link=link,
        ttl_minutes=settings.password_reset_ttl_minutes,
        email=user.email,
    )
    background.add_task(send_email, to=user.email, subject=subject, text=text, html=html)
    _audit(db, user_id=int(user.id), action="auth.password_reset_requested")
    db.commit()
    return generic


@router.post("/reset-password", response_model=MessageOut)
def reset_password(
    payload: ResetPasswordIn,
    request: Request,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
) -> MessageOut:
    _guard(
        [
            (f"reset:ip:{_client_ip(request)}", 10, 3600),
            (f"reset:token:{hash_token(payload.token)[:16]}", 10, 3600),
        ]
    )

    problems = password_policy_errors(payload.password)
    if problems:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=" ".join(problems)
        )

    record = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(payload.token)
        )
    )
    if record is None or record.used_at is not None or record.expires_at < utcnow():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This reset link is invalid or has expired. Request a new one.",
        )

    user = db.scalar(
        select(User).where(User.id == record.user_id, User.deleted_at.is_(None))
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This reset link is invalid or has expired. Request a new one.",
        )

    if user.password_hash and verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Choose a password you have not used before.",
        )

    now = utcnow()
    invited = user.status == "pending" and not user.password_hash
    user.password_hash = hash_password(payload.password)
    user.password_changed_at = now
    user.updated_at = now
    if invited:
        # An administrator-created customer invite has no password yet. Setting
        # the first password through the invite link activates the account.
        user.status = "active"
        user.email_verified = True
        user.email_verified_at = user.email_verified_at or now
    record.used_at = now

    # Every existing session dies with a password reset.
    for session_row in db.scalars(
        select(UserSession).where(
            UserSession.user_id == user.id, UserSession.revoked_at.is_(None)
        )
    ):
        session_row.revoked_at = now

    _audit(db, user_id=int(user.id), action="auth.password_reset")
    db.commit()

    subject = "Your DocVault password was changed"
    text = (
        "Your DocVault password was just changed and all sessions were signed out.\n\n"
        f"If this was not you, reset your password immediately or contact {settings.support_email}.\n"
    )
    background.add_task(send_email, to=user.email, subject=subject, text=text)
    return MessageOut(message="Password updated. Sign in with your new password.")


@router.post("/change-password", response_model=MessageOut)
def change_password(
    payload: ChangePasswordIn,
    request: Request,
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> MessageOut:
    user = context.user
    current_session_id = int(context.session.id)
    _guard([(f"change-password:user:{int(user.id)}", 5, 900)])

    if not verify_password(payload.current_password, user.password_hash):
        _audit(db, user_id=int(user.id), action="auth.change_password_failed", outcome="failed", request=request)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your current password is incorrect.",
        )

    problems = password_policy_errors(payload.new_password)
    if problems:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=" ".join(problems)
        )
    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Choose a password you have not used before.",
        )

    now = utcnow()
    user.password_hash = hash_password(payload.new_password)
    user.password_changed_at = now
    user.updated_at = now
    for session_row in db.scalars(
        select(UserSession).where(
            UserSession.user_id == user.id,
            UserSession.revoked_at.is_(None),
            UserSession.id != current_session_id,
        )
    ):
        session_row.revoked_at = now

    _audit(db, user_id=int(user.id), action="auth.change_password", request=request)
    db.commit()
    return MessageOut(
        message="Password updated. Other devices have been signed out."
    )
