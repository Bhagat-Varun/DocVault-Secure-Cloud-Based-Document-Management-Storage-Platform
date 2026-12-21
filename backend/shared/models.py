"""ORM models for the content-managed tables in mysql.sql."""

from __future__ import annotations

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Column,
    Date,
    DateTime,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


class SitePage(Base):
    __tablename__ = "site_pages"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    slug = Column(String(150), nullable=False, unique=True)
    title = Column(String(255), nullable=False)
    meta_title = Column(String(255))
    meta_description = Column(String(500))
    og_image_url = Column(String(500))
    status = Column(String(20), nullable=False, default="draft")
    published_at = Column(DateTime)
    updated_at = Column(DateTime, server_default=text("CURRENT_TIMESTAMP"))


class SiteContentBlock(Base):
    __tablename__ = "site_content_blocks"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    page_slug = Column(String(150), nullable=False)
    section_key = Column(String(100), nullable=False)
    locale = Column(String(20), nullable=False, default="en")
    content = Column(JSON, nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    updated_at = Column(DateTime, server_default=text("CURRENT_TIMESTAMP"))


class SiteNavigation(Base):
    __tablename__ = "site_navigation"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    location = Column(String(50), nullable=False)
    parent_id = Column(BigInteger)
    label = Column(String(100), nullable=False)
    url = Column(String(500), nullable=False)
    open_in_new_tab = Column(Boolean, nullable=False, default=False)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)


class LandingFeature(Base):
    __tablename__ = "landing_features"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    icon = Column(String(50))
    eyebrow = Column(String(100))
    title = Column(String(255), nullable=False)
    description = Column(Text)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)


class LandingFaq(Base):
    __tablename__ = "landing_faqs"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    question = Column(String(255), nullable=False)
    answer = Column(Text, nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)


class DocumentCategory(Base):
    """Built-in category (user_id NULL) or one created by a single user."""

    __tablename__ = "document_categories"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger)
    parent_id = Column(BigInteger)
    name = Column(String(100), nullable=False)
    slug = Column(String(100), nullable=False)
    icon = Column(String(50))
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)

    __table_args__ = (UniqueConstraint("user_id", "slug", name="uk_categories_user_slug"),)


# ---------------------------------------------------------------------------
# Platform tables read by the admin overview. These are read-only here; the
# product services own the writes.
# ---------------------------------------------------------------------------


class User(Base):
    __tablename__ = "users"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    public_id = Column(String(26), nullable=False, unique=True)
    name = Column(String(150), nullable=False)
    email = Column(String(190), nullable=False, unique=True)
    phone = Column(String(40))
    display_name = Column(String(150))
    company = Column(String(150))
    job_title = Column(String(150))
    password_hash = Column(String(255))
    password_changed_at = Column(DateTime)
    avatar_url = Column(String(500))
    status = Column(String(20), nullable=False, default="active")
    email_verified = Column(Boolean, nullable=False, default=False)
    email_verified_at = Column(DateTime)
    two_factor_enabled = Column(Boolean, nullable=False, default=False)
    last_login_at = Column(DateTime)
    last_login_ip = Column(String(45))
    created_at = Column(DateTime)
    updated_at = Column(DateTime)
    deleted_at = Column(DateTime)


class UserStorage(Base):
    __tablename__ = "user_storage"

    user_id = Column(BigInteger, primary_key=True)
    storage_used_bytes = Column(BigInteger, nullable=False, default=0)
    storage_limit_bytes = Column(
        BigInteger, nullable=False, default=32212254720
    )
    document_count = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime, server_default=text("CURRENT_TIMESTAMP"))


class Document(Base):
    __tablename__ = "documents"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    public_id = Column(String(26), nullable=False)
    owner_id = Column(BigInteger, nullable=False)
    category_id = Column(BigInteger)
    name = Column(String(255), nullable=False)
    original_filename = Column(String(255))
    file_type = Column(String(20))
    mime_type = Column(String(150))
    file_size_bytes = Column(BigInteger, nullable=False, default=0)
    storage_key = Column(String(500))
    checksum_sha256 = Column(String(64))
    expiry_date = Column(Date)
    issue_date = Column(Date)
    status = Column(String(20), nullable=False, default="valid")
    ocr_status = Column(String(20), nullable=False, default="not_requested")
    description = Column(Text)
    is_deleted = Column(Boolean, nullable=False, default=False)
    deleted_at = Column(DateTime)
    created_at = Column(DateTime)
    updated_at = Column(DateTime)


class DocumentFile(Base):
    """Storage details for one encrypted original.

    Kept apart from `documents` so the metadata row stays readable to the other
    services while only the document service touches encryption material.
    """

    __tablename__ = "document_files"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    document_id = Column(BigInteger, nullable=False, unique=True)
    backend = Column(String(20), nullable=False, default="s3")
    bucket = Column(String(255))
    object_key = Column(String(500), nullable=False)
    algorithm = Column(String(40), nullable=False, default="aes-256-gcm")
    iv = Column(LargeBinary(16), nullable=False)
    content_length = Column(BigInteger, nullable=False, default=0)
    created_at = Column(DateTime, server_default=text("CURRENT_TIMESTAMP"))

    __table_args__ = (Index("idx_document_files_document", "document_id"),)


class DocumentVersion(Base):
    """One historical copy of a document, mirrored by an S3 object version.

    Every upload, replacement or restore appends a row here and never
    overwrites earlier rows, so the version history is append-only. The
    ciphertext for a row lives in the same object key as the document; the
    `storage_version_id` selects the exact immutable S3 version.
    """

    __tablename__ = "document_versions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    document_id = Column(BigInteger, nullable=False)
    version_number = Column(Integer, nullable=False)
    object_key = Column(String(500), nullable=False)
    storage_version_id = Column(String(200))
    backend = Column(String(20), nullable=False, default="s3")
    algorithm = Column(String(40), nullable=False, default="aes-256-gcm")
    iv = Column(LargeBinary(16), nullable=False)
    content_length = Column(BigInteger, nullable=False, default=0)
    checksum_sha256 = Column(String(64))
    original_filename = Column(String(255))
    file_type = Column(String(20))
    mime_type = Column(String(150))
    note = Column(String(255))
    created_by = Column(BigInteger)
    is_current = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime)

    __table_args__ = (
        UniqueConstraint(
            "document_id", "version_number", name="uq_document_version"
        ),
        Index("idx_document_versions_document", "document_id", "version_number"),
    )


class DocumentReminder(Base):
    """One row per reminder actually delivered for a document.

    The unique key makes the hourly scheduler idempotent: a 14, 7 or 1 day
    reminder is sent at most once per document.
    """

    __tablename__ = "document_reminders"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    document_id = Column(BigInteger, nullable=False)
    user_id = Column(BigInteger, nullable=False)
    kind = Column(String(20), nullable=False)
    email = Column(String(190))
    sent_at = Column(DateTime, server_default=text("CURRENT_TIMESTAMP"))

    __table_args__ = (
        UniqueConstraint("document_id", "kind", name="uq_document_reminder"),
        Index("idx_document_reminders_user", "user_id"),
    )


class SharedLink(Base):
    """A revocable, optionally password-protected public link to a document.

    `access_type` is the role restriction (view / download / edit), and
    `allow_download` narrows it further. A link can be deactivated and
    reactivated; revocation is final. `password_hash` is scrypt, never the
    password itself. Watermark settings are stored only as text — the
    watermarked copy is generated on demand and never overwrites the original.
    """

    __tablename__ = "shared_links"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    public_id = Column(String(64), nullable=False, index=True)
    document_id = Column(BigInteger, nullable=False)
    created_by = Column(BigInteger, nullable=False, index=True)
    access_type = Column(String(20), nullable=False, default="view")
    allow_download = Column(Boolean, nullable=False, default=False)
    allow_print = Column(Boolean, nullable=False, default=False)
    # Saved permission switches. ``View`` is implicit and cannot be removed.
    can_download = Column(Boolean, nullable=False, default=False)
    can_print = Column(Boolean, nullable=False, default=False)
    can_edit = Column(Boolean, nullable=False, default=False)
    password_hash = Column(String(255))
    max_views = Column(Integer)
    max_downloads = Column(Integer)
    view_count = Column(Integer, nullable=False, default=0)
    download_count = Column(Integer, nullable=False, default=0)
    print_count = Column(Integer, nullable=False, default=0)
    edit_count = Column(Integer, nullable=False, default=0)
    watermark_enabled = Column(Boolean, nullable=False, default=False)
    watermark_text = Column(String(40))
    watermark_style = Column(String(16), nullable=False, default="tile")
    watermark_opacity = Column(Integer, nullable=False, default=25)
    watermark_size = Column(String(10), nullable=False, default="medium")
    last_accessed_at = Column(DateTime)
    is_active = Column(Boolean, nullable=False, default=True)
    expires_at = Column(DateTime)
    revoked_at = Column(DateTime)
    created_at = Column(DateTime)
    updated_at = Column(DateTime)


class Team(Base):
    """A shared workspace owned by one account.

    Members belong to a team through `team_members`; a single user can be an
    active member of several teams at once. Documents are never exposed just
    because someone joined a team: each one is added explicitly through
    `team_documents` with its own permission level.
    """

    __tablename__ = "teams"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    public_id = Column(String(26), nullable=False, unique=True)
    name = Column(String(150), nullable=False)
    owner_id = Column(BigInteger, nullable=False)
    created_at = Column(DateTime)
    updated_at = Column(DateTime)

    __table_args__ = (Index("idx_teams_owner", "owner_id"),)


class TeamMember(Base):
    """A member or a pending invitation.

    Every invitation starts as `pending`, even when the invited email already
    has a DocVault account. The person accepts or declines it from Team or
    Notifications before the membership becomes active.
    """

    __tablename__ = "team_members"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    team_id = Column(BigInteger, nullable=False)
    user_id = Column(BigInteger)
    email = Column(String(190), nullable=False)
    name = Column(String(150))
    role = Column(String(20), nullable=False, default="viewer")
    status = Column(String(20), nullable=False, default="pending")
    invited_by = Column(BigInteger)
    created_at = Column(DateTime)
    joined_at = Column(DateTime)

    __table_args__ = (
        UniqueConstraint("team_id", "email", name="uq_team_member_email"),
        Index("idx_team_members_user", "user_id"),
        Index("idx_team_members_team", "team_id"),
    )


class TeamDocument(Base):
    """One document explicitly shared inside one team.

    `permission` is the per-document grant: view, edit or manage. The member's
    team role still caps what they can do, so a viewer can never edit even if a
    document is shared with edit permission.
    """

    __tablename__ = "team_documents"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    team_id = Column(BigInteger, nullable=False)
    document_id = Column(BigInteger, nullable=False)
    permission = Column(String(20), nullable=False, default="view")
    added_by = Column(BigInteger)
    created_at = Column(DateTime)

    __table_args__ = (
        UniqueConstraint("team_id", "document_id", name="uq_team_document"),
        Index("idx_team_documents_team", "team_id"),
        Index("idx_team_documents_document", "document_id"),
    )


class TeamDocumentShare(Base):
    """A document shared with a specific team member.

    A `team_documents` row with no share rows is visible to the whole team.
    As soon as share rows exist, only those members (plus the document owner
    and team admins) can open the document, each with their own grant.
    """

    __tablename__ = "team_document_shares"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    team_document_id = Column(BigInteger, nullable=False)
    member_id = Column(BigInteger, nullable=False)
    permission = Column(String(20), nullable=False, default="view")
    created_at = Column(DateTime)

    __table_args__ = (
        UniqueConstraint(
            "team_document_id", "member_id", name="uq_team_document_share"
        ),
        Index("idx_team_document_shares_document", "team_document_id"),
        Index("idx_team_document_shares_member", "member_id"),
    )


class DocumentComment(Base):
    """A comment thread attached to one document.

    Comments are visible to the owner and to members of any team the document
    is shared with. Each comment remembers its author so only that person (or
    the document owner) can delete it.
    """

    __tablename__ = "document_comments"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    document_id = Column(BigInteger, nullable=False)
    team_id = Column(BigInteger)
    author_id = Column(BigInteger, nullable=False)
    body = Column(Text, nullable=False)
    created_at = Column(DateTime)

    __table_args__ = (
        Index("idx_document_comments_document", "document_id", "created_at"),
    )


class Plan(Base):
    """Billing plan and the public pricing card shown on the landing page."""

    __tablename__ = "plans"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    plan_key = Column(String(50), nullable=False, unique=True)
    name = Column(String(100), nullable=False)
    description = Column(String(255))
    monthly_price = Column(Numeric(10, 2), nullable=False, default=0)
    yearly_price = Column(Numeric(10, 2))
    currency = Column(String(3), nullable=False, default="INR")
    storage_bytes = Column(BigInteger, nullable=False, default=0)
    max_members = Column(Integer)
    cta_label = Column(String(100))
    cta_url = Column(String(500), nullable=False, default="/signup")
    badge = Column(String(50))
    features = Column(JSON)
    sort_order = Column(Integer, nullable=False, default=0)
    is_featured = Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True)


class Subscription(Base):
    __tablename__ = "subscriptions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, nullable=False)
    plan_id = Column(BigInteger, nullable=False)
    status = Column(String(20), nullable=False, default="active")
    billing_cycle = Column(String(20), nullable=False, default="monthly")
    amount = Column(Numeric(10, 2), nullable=False)
    currency = Column(String(3), nullable=False, default="INR")
    starts_at = Column(DateTime)
    renews_at = Column(DateTime)


class Invoice(Base):
    __tablename__ = "invoices"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, nullable=False)
    subscription_id = Column(BigInteger)
    invoice_number = Column(String(50), nullable=False, unique=True)
    amount = Column(Numeric(10, 2), nullable=False)
    tax_amount = Column(Numeric(10, 2), nullable=False, default=0)
    currency = Column(String(3), nullable=False, default="INR")
    status = Column(String(20), nullable=False, default="open")
    billing_date = Column(Date, nullable=False)
    due_date = Column(Date)
    paid_at = Column(DateTime)
    invoice_url = Column(String(500))


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger)
    action = Column(String(100), nullable=False)
    outcome = Column(String(20), nullable=False, default="success")
    occurred_at = Column(DateTime)
    target_type = Column(String(50))
    target_id = Column(String(100))
    target_label = Column(String(255))
    ip = Column(String(64))
    user_agent = Column(String(255))
    metadata_json = Column("metadata", Text)


class StorageClass(Base):
    __tablename__ = "storage_classes"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    class_key = Column(String(100), nullable=False, unique=True)
    name = Column(String(150), nullable=False)
    used_bytes = Column(BigInteger, nullable=False, default=0)
    capacity_bytes = Column(BigInteger, nullable=False, default=0)


class StorageHealthCheck(Base):
    __tablename__ = "storage_health_checks"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    check_key = Column(String(100), nullable=False, unique=True)
    label = Column(String(150), nullable=False)
    status_value = Column(String(100), nullable=False)
    status_type = Column(String(20), nullable=False, default="ok")
    checked_at = Column(DateTime)


class BackgroundQueue(Base):
    __tablename__ = "system_background_queues"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    queue_key = Column(String(100), nullable=False, unique=True)
    queue_name = Column(String(150), nullable=False)
    queued_jobs = Column(BigInteger, nullable=False, default=0)
    processing_jobs = Column(BigInteger, nullable=False, default=0)
    failed_jobs = Column(BigInteger, nullable=False, default=0)
    utilization_percent = Column(Numeric(5, 2), nullable=False, default=0)


class ServiceHealth(Base):
    __tablename__ = "service_health"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    service_key = Column(String(100), nullable=False, unique=True)
    service_name = Column(String(150), nullable=False)
    status = Column(String(20), nullable=False, default="operational")
    latency_ms = Column(Integer)
    uptime_percent = Column(Numeric(5, 3))
    last_checked_at = Column(DateTime)


class HealthSample(Base):
    """One recorded probe result, used to derive real rolling uptime."""

    __tablename__ = "health_check_samples"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    service_key = Column(String(100), nullable=False, index=True)
    status = Column(String(20), nullable=False)
    latency_ms = Column(Integer)
    checked_at = Column(DateTime, nullable=False, index=True)


class AdminRole(Base):
    __tablename__ = "admin_roles"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    name = Column(String(100), nullable=False, unique=True)
    description = Column(String(255))
    is_system = Column(Boolean, nullable=False, default=False)


class AdminUser(Base):
    """Platform administrator account. Separate from client `users` rows."""

    __tablename__ = "admin_users"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    public_id = Column(String(26), nullable=False, unique=True)
    name = Column(String(150), nullable=False)
    email = Column(String(190), nullable=False, unique=True)
    phone = Column(String(40))
    avatar_url = Column(String(500))
    password_hash = Column(String(255))
    password_changed_at = Column(DateTime)
    status = Column(String(20), nullable=False, default="active")
    email_verified_at = Column(DateTime)
    two_factor_enabled = Column(Boolean, nullable=False, default=False)
    last_login_at = Column(DateTime)
    last_login_ip = Column(String(45))
    created_at = Column(DateTime)
    updated_at = Column(DateTime)
    deleted_at = Column(DateTime)


class AdminSession(Base):
    """Bearer-token session for one administrator."""

    __tablename__ = "admin_sessions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    admin_user_id = Column(BigInteger, nullable=False)
    session_token_hash = Column(String(64), nullable=False, unique=True)
    device_name = Column(String(150))
    browser = Column(String(100))
    platform = Column(String(100))
    ip_address = Column(String(45))
    location = Column(String(150))
    last_seen_at = Column(DateTime)
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime)
    created_at = Column(DateTime)


class AdminPasswordResetToken(Base):
    """Invitation / password setup token for one administrator."""

    __tablename__ = "admin_password_reset_tokens"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    admin_user_id = Column(BigInteger, nullable=False)
    token_hash = Column(String(64), nullable=False, unique=True)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime)
    created_at = Column(DateTime)


class AdminRoleAssignment(Base):
    __tablename__ = "admin_role_assignments"

    admin_user_id = Column(BigInteger, primary_key=True)
    role_id = Column(BigInteger, primary_key=True)


class AdminRolePermission(Base):
    __tablename__ = "admin_role_permissions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    role_id = Column(BigInteger, nullable=False)
    permission_key = Column(String(100), nullable=False)
    is_allowed = Column(Boolean, nullable=False, default=True)


class AdminSetting(Base):
    __tablename__ = "admin_settings"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    setting_key = Column(String(100), nullable=False, unique=True)
    label = Column(String(150), nullable=False)
    description = Column(String(255))
    value = Column(String(500), nullable=False, default="")
    category = Column(String(30), nullable=False, default="policy")
    updated_at = Column(DateTime)


class AdminStorageHistory(Base):
    __tablename__ = "admin_storage_history"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    record_date = Column(Date, nullable=False)
    standard_documents_bytes = Column(BigInteger, nullable=False, default=0)
    ocr_derivatives_bytes = Column(BigInteger, nullable=False, default=0)


class AdminActivityHeatmap(Base):
    __tablename__ = "admin_activity_heatmap"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    activity_date = Column(Date, nullable=False)
    hour_slot = Column(Integer, nullable=False)
    activity_level = Column(Integer, nullable=False, default=0)


# ---------------------------------------------------------------------------
# User-service tables. These are owned (written) by the user service; the other
# services only read them. They are created idempotently on user-api startup so
# an existing MySQL volume picks them up without a manual migration.
# ---------------------------------------------------------------------------


class UserOnboarding(Base):
    __tablename__ = "user_onboarding"

    user_id = Column(BigInteger, primary_key=True)
    use_case = Column(String(30))
    selected_category = Column(String(100))
    custom_category = Column(String(100))
    current_step = Column(Integer, nullable=False, default=1)
    is_completed = Column(Boolean, nullable=False, default=False)
    completed_at = Column(DateTime)
    updated_at = Column(DateTime)


class AuthOtp(Base):
    __tablename__ = "auth_otps"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    email = Column(String(190), nullable=False)
    purpose = Column(String(40), nullable=False, default="signup")
    code_hash = Column(String(64), nullable=False)
    attempts = Column(Integer, nullable=False, default=0)
    expires_at = Column(DateTime, nullable=False)
    consumed_at = Column(DateTime)
    created_at = Column(DateTime)

    __table_args__ = (Index("idx_auth_otp_email_purpose", "email", "purpose"),)


class PendingRegistration(Base):
    """Unverified sign-up data held until the email OTP is confirmed.

    No row is written to `users` until `verify_otp` succeeds, so an abandoned
    sign-up never blocks the same email from registering again.
    """

    __tablename__ = "pending_registrations"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    email = Column(String(190), nullable=False, unique=True)
    name = Column(String(150), nullable=False)
    phone = Column(String(40))
    password_hash = Column(String(255), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    created_at = Column(DateTime)
    updated_at = Column(DateTime)

    __table_args__ = (Index("idx_pending_reg_expiry", "expires_at"),)


class AuthCaptcha(Base):
    __tablename__ = "auth_captchas"

    id = Column(String(40), primary_key=True)
    answer_hash = Column(String(64), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    consumed_at = Column(DateTime)
    created_at = Column(DateTime)


class LoginAttempt(Base):
    __tablename__ = "auth_login_attempts"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    email = Column(String(190), nullable=False)
    ip_address = Column(String(45))
    succeeded = Column(Boolean, nullable=False, default=False)
    attempted_at = Column(DateTime)

    __table_args__ = (Index("idx_login_attempt_email_time", "email", "attempted_at"),)


class Session(Base):
    __tablename__ = "sessions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, nullable=False)
    session_token_hash = Column(String(64), nullable=False, unique=True)
    device_name = Column(String(150))
    browser = Column(String(100))
    platform = Column(String(100))
    ip_address = Column(String(45))
    location = Column(String(150))
    is_current = Column(Boolean, nullable=False, default=False)
    last_seen_at = Column(DateTime)
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime)
    created_at = Column(DateTime)


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, nullable=False)
    token_hash = Column(String(64), nullable=False, unique=True)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime)
    created_at = Column(DateTime)


class UserSecuritySettings(Base):
    """Account-wide security preferences that are independent of any vault."""

    __tablename__ = "user_security_settings"

    user_id = Column(BigInteger, primary_key=True)
    require_2fa_for_shares = Column(Boolean, nullable=False, default=False)
    block_new_device_downloads = Column(Boolean, nullable=False, default=True)
    auto_signout_minutes = Column(Integer, nullable=False, default=30)
    trash_retention_days = Column(Integer, nullable=False, default=30)
    version_retention_months = Column(Integer, nullable=False, default=12)
    last_audit_export_at = Column(DateTime)
    last_audit_export_count = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime)


class ContactMessage(Base):
    """A message sent through the public Contact Us form.

    The user service writes these rows and emails the sender a confirmation;
    the admin console reads and triages them. `user_id` stays NULL for a
    visitor who was not signed in when they wrote in.
    """

    __tablename__ = "contact_messages"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger)
    name = Column(String(150), nullable=False)
    email = Column(String(190), nullable=False)
    topic = Column(String(40), nullable=False, default="general")
    message = Column(Text, nullable=False)
    status = Column(String(20), nullable=False, default="new")
    created_at = Column(DateTime, server_default=text("CURRENT_TIMESTAMP"))
    read_at = Column(DateTime)

    __table_args__ = (Index("idx_contact_messages_created", "created_at"),)


class RateLimit(Base):
    """Fixed-window counters shared by every service instance."""

    __tablename__ = "rate_limits"

    scope = Column(String(40), primary_key=True)
    subject_hash = Column(String(64), primary_key=True)
    window_start = Column(DateTime, primary_key=True)
    hits = Column(Integer, nullable=False, default=0)

    __table_args__ = (Index("idx_rate_limits_window", "window_start"),)


class Notification(Base):
    """An in-app alert for one account.

    Team invitations are delivered here instead of email, so the invited
    person reads them at /app/notifications after signing in.
    """

    __tablename__ = "notifications"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, nullable=False)
    kind = Column(String(40), nullable=False, default="system")
    title = Column(String(190), nullable=False)
    body = Column(Text)
    link_url = Column(String(500))
    is_read = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, server_default=text("CURRENT_TIMESTAMP"))

    __table_args__ = (Index("idx_notifications_user", "user_id", "created_at"),)


class NotificationPreference(Base):
    """Per-account notification channels, stored as one JSON document."""

    __tablename__ = "notification_preferences"

    user_id = Column(BigInteger, primary_key=True)
    channels = Column(JSON, nullable=False)
    updated_at = Column(DateTime)


class UserVault(Base):
    __tablename__ = "user_vaults"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    public_id = Column(String(26), nullable=False, unique=True)
    owner_id = Column(BigInteger, nullable=False)
    name = Column(String(150), nullable=False)
    use_case = Column(String(30), nullable=False, default="personal")
    region = Column(String(40), nullable=False, default="ap-south-1")
    encryption_mode = Column(String(40), nullable=False, default="AES-256-GCM")
    reminder_days = Column(JSON)
    categories = Column(JSON)
    settings = Column(JSON)
    status = Column(String(20), nullable=False, default="active")
    created_at = Column(DateTime)
    updated_at = Column(DateTime)

    __table_args__ = (Index("idx_user_vaults_owner", "owner_id"),)
