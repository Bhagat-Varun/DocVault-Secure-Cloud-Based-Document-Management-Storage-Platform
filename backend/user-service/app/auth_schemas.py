"""Request/response models for the user service."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s.]+(\.[^@\s.]+)+$")
_OTP_RE = re.compile(r"^\d{6}$")
_PHONE_RE = re.compile(r"^\+?[0-9][0-9\s-]{6,19}$")

OtpPurpose = Literal["signup", "login", "email_verification"]
UseCase = Literal["personal", "student", "professional", "team"]


def _clean_email(value: str) -> str:
    email = (value or "").strip().lower()
    if not _EMAIL_RE.match(email) or len(email) > 190:
        raise ValueError("Enter a valid email address.")
    return email


class CaptchaOut(BaseModel):
    captcha_id: str
    question: str
    expires_in: int


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    email: str = Field(max_length=190)
    password: str = Field(min_length=1, max_length=200)
    phone: str | None = Field(default=None, max_length=40)
    accept_terms: bool = False
    captcha_id: str = Field(min_length=1, max_length=40)
    captcha_answer: str = Field(min_length=1, max_length=10)

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        return _clean_email(value)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        name = " ".join((value or "").split())
        if len(name) < 2:
            raise ValueError("Enter your full name.")
        return name

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        phone = value.strip()
        if not _PHONE_RE.match(phone):
            raise ValueError("Enter a valid phone number.")
        return phone


class RegisterOut(BaseModel):
    email: str
    otp_expires_in: int
    verification_required: bool = True
    message: str


class OtpVerifyIn(BaseModel):
    email: str = Field(max_length=190)
    code: str = Field(min_length=6, max_length=6)
    purpose: OtpPurpose = "signup"

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        return _clean_email(value)

    @field_validator("code")
    @classmethod
    def _code(cls, value: str) -> str:
        code = (value or "").strip()
        if not _OTP_RE.match(code):
            raise ValueError("Enter the 6-digit code.")
        return code


class ResendOtpIn(BaseModel):
    email: str = Field(max_length=190)
    purpose: OtpPurpose = "signup"
    captcha_id: str = Field(min_length=1, max_length=40)
    captcha_answer: str = Field(min_length=1, max_length=10)

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        return _clean_email(value)


class LoginIn(BaseModel):
    email: str = Field(max_length=190)
    password: str = Field(min_length=1, max_length=200)
    captcha_id: str = Field(min_length=1, max_length=40)
    captcha_answer: str = Field(min_length=1, max_length=10)
    trust_device: bool = False

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        return _clean_email(value)


class LoginOut(BaseModel):
    otp_required: bool
    otp_expires_in: int
    message: str


class ForgotPasswordIn(BaseModel):
    email: str = Field(max_length=190)
    captcha_id: str = Field(min_length=1, max_length=40)
    captcha_answer: str = Field(min_length=1, max_length=10)

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        return _clean_email(value)


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=1, max_length=200)


class MessageOut(BaseModel):
    message: str


class AvatarOut(BaseModel):
    avatar_url: str | None = None
    message: str | None = None


class UserOut(BaseModel):
    id: int
    public_id: str
    name: str
    email: str
    phone: str | None = None
    display_name: str | None = None
    company: str | None = None
    job_title: str | None = None
    avatar_url: str | None = None
    email_verified: bool
    two_factor_enabled: bool
    password_changed_at: datetime | None = None
    last_login_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @classmethod
    def from_user(cls, user) -> "UserOut":
        return cls(
            id=int(user.id),
            public_id=user.public_id,
            name=user.name,
            email=user.email,
            phone=user.phone,
            display_name=user.display_name,
            company=user.company,
            job_title=user.job_title,
            avatar_url=user.avatar_url,
            email_verified=bool(
                user.email_verified or user.email_verified_at is not None
            ),
            two_factor_enabled=bool(user.two_factor_enabled),
            password_changed_at=user.password_changed_at,
            last_login_at=user.last_login_at,
            created_at=user.created_at,
            updated_at=user.updated_at,
        )


class ProfileUpdateIn(BaseModel):
    """Self-service account details. Email and password have their own flows."""

    name: str | None = Field(default=None, max_length=150)
    display_name: str | None = Field(default=None, max_length=150)
    phone: str | None = Field(default=None, max_length=40)
    company: str | None = Field(default=None, max_length=150)
    job_title: str | None = Field(default=None, max_length=150)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        name = " ".join(value.split())
        if len(name) < 2:
            raise ValueError("Enter your full name.")
        return name

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        phone = " ".join(value.split())
        allowed = "+ ()-0123456789"
        if any(ch not in allowed for ch in phone):
            raise ValueError("Use digits, spaces, and + ( ) - only.")
        return phone[:40]

    @field_validator("display_name", "company", "job_title")
    @classmethod
    def _optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        return cleaned or None


class UserSessionOut(BaseModel):
    id: int
    device_name: str | None = None
    browser: str | None = None
    platform: str | None = None
    ip_address: str | None = None
    location: str | None = None
    is_current: bool = False
    last_seen_at: datetime | None = None
    created_at: datetime | None = None
    expires_at: datetime

    @classmethod
    def from_row(cls, row, current_id: int | None) -> "UserSessionOut":
        return cls(
            id=int(row.id),
            device_name=row.device_name,
            browser=row.browser,
            platform=row.platform,
            ip_address=row.ip_address,
            location=row.location,
            is_current=current_id is not None and int(row.id) == int(current_id),
            last_seen_at=row.last_seen_at,
            created_at=row.created_at,
            expires_at=row.expires_at,
        )


class SessionOut(BaseModel):
    user: UserOut
    expires_at: datetime


class OnboardingIn(BaseModel):
    use_case: UseCase | None = None
    selected_category: str | None = Field(default=None, max_length=100)
    custom_category: str | None = Field(default=None, max_length=100)
    current_step: int | None = Field(default=None, ge=1, le=4)
    is_completed: bool | None = None

    @field_validator("selected_category", "custom_category")
    @classmethod
    def _category(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())[:100]
        return cleaned or None


class OnboardingOut(BaseModel):
    use_case: str | None = None
    selected_category: str | None = None
    custom_category: str | None = None
    current_step: int = 1
    is_completed: bool = False
    completed_at: datetime | None = None
    updated_at: datetime | None = None


class DashboardSummaryOut(BaseModel):
    documents_total: int
    documents_added_this_week: int
    expiring_in_30_days: int
    documents_expired: int
    active_share_links: int
    shares_expiring_24h: int
    categories_total: int = 0
    versions_total: int = 0
    teams_total: int = 0
    trash_total: int = 0
    storage_used_bytes: int
    storage_limit_bytes: int
    storage_document_count: int
    ocr_documents_total: int = 0
    ocr_documents_this_month: int = 0
    last_activity_at: datetime | None = None
    plan_key: str = "free"
    plan_name: str = "Free"
    vault_name: str | None = None


class ActivityItemOut(BaseModel):
    id: str
    kind: str
    title: str
    detail: str | None = None
    at: datetime


class ActivityFeedOut(BaseModel):
    items: list[ActivityItemOut]


class VaultCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    use_case: UseCase = "personal"
    categories: list[str] = Field(default_factory=list, max_length=30)
    reminder_days: list[int] = Field(default_factory=list, max_length=10)
    settings: dict[str, Any] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        name = " ".join((value or "").split())
        if len(name) < 2:
            raise ValueError("Give your vault a name.")
        return name

    @field_validator("categories")
    @classmethod
    def _categories(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in value:
            label = " ".join(str(item).split())[:60]
            if label and label not in cleaned:
                cleaned.append(label)
        if len(cleaned) > 30:
            raise ValueError("Choose at most 30 categories.")
        return cleaned

    @field_validator("reminder_days")
    @classmethod
    def _reminders(cls, value: list[int]) -> list[int]:
        cleaned: list[int] = []
        for item in value:
            if not isinstance(item, int) or item < 0 or item > 365:
                raise ValueError("Reminder days must be between 0 and 365.")
            if item not in cleaned:
                cleaned.append(item)
        return sorted(cleaned, reverse=True)[:10]


class VaultUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    categories: list[str] | None = Field(default=None, max_length=30)
    reminder_days: list[int] | None = Field(default=None, max_length=10)
    settings: dict[str, Any] | None = None


class SecuritySettingsUpdateIn(BaseModel):
    two_factor_enabled: bool | None = None
    require_2fa_for_shares: bool | None = None
    block_new_device_downloads: bool | None = None
    auto_signout_minutes: int | None = Field(default=None, ge=5, le=240)
    trash_retention_days: int | None = Field(default=None, ge=1, le=365)
    version_retention_months: int | None = Field(default=None, ge=0, le=120)


class SecurityOverviewOut(BaseModel):
    two_factor_enabled: bool
    encryption_mode: str
    active_sessions: int
    require_2fa_for_shares: bool
    block_new_device_downloads: bool
    auto_signout_minutes: int
    trash_retention_days: int
    version_retention_months: int
    last_audit_export_at: datetime | None = None
    last_audit_export_count: int = 0
    updated_at: datetime | None = None


class AuditEventOut(BaseModel):
    id: int
    action: str
    label: str
    outcome: str
    occurred_at: datetime | None = None


class AuditPageOut(BaseModel):
    events: list[AuditEventOut]
    total: int


class VaultOut(BaseModel):
    id: int
    public_id: str
    name: str
    use_case: str
    region: str
    encryption_mode: str
    categories: list[str] = Field(default_factory=list)
    reminder_days: list[int] = Field(default_factory=list)
    settings: dict[str, Any] = Field(default_factory=dict)
    status: str
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @classmethod
    def from_vault(cls, vault) -> "VaultOut":
        return cls(
            id=int(vault.id),
            public_id=vault.public_id,
            name=vault.name,
            use_case=vault.use_case,
            region=vault.region,
            encryption_mode=vault.encryption_mode,
            categories=list(vault.categories or []),
            reminder_days=list(vault.reminder_days or []),
            settings=dict(vault.settings or {}),
            status=vault.status,
            created_at=vault.created_at,
            updated_at=vault.updated_at,
        )
