"""Pydantic schemas shared by the public and admin content APIs."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

PageStatus = Literal["draft", "published", "archived"]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class PageMeta(ORMModel):
    id: int
    slug: str
    title: str
    meta_title: str | None = None
    meta_description: str | None = None
    og_image_url: str | None = None
    status: str
    published_at: datetime | None = None
    updated_at: datetime | None = None


class BlockOut(ORMModel):
    id: int
    page_slug: str
    section_key: str
    locale: str
    content: Any
    sort_order: int
    is_active: bool
    updated_at: datetime | None = None


class PageOut(PageMeta):
    blocks: list[BlockOut] = Field(default_factory=list)


class NavOut(ORMModel):
    id: int
    location: str
    parent_id: int | None = None
    label: str
    url: str
    open_in_new_tab: bool
    sort_order: int
    is_active: bool


class FeatureOut(ORMModel):
    id: int
    icon: str | None = None
    eyebrow: str | None = None
    title: str
    description: str | None = None
    sort_order: int
    is_active: bool


class FaqOut(ORMModel):
    id: int
    question: str
    answer: str
    sort_order: int
    is_active: bool


class PlanOut(ORMModel):
    id: int
    plan_key: str
    name: str
    description: str | None = None
    monthly_price: float
    yearly_price: float | None = None
    cta_label: str | None = None
    cta_url: str = "/signup"
    badge: str | None = None
    features: list[str] | None = None
    sort_order: int
    is_featured: bool
    is_active: bool


class CategoryOut(ORMModel):
    id: int
    name: str
    slug: str
    icon: str | None = None
    sort_order: int
    is_active: bool


class PageContentOut(BaseModel):
    page: PageMeta
    blocks: dict[str, Any]
    navigation: dict[str, list[NavOut]]


class LandingOut(PageContentOut):
    features: list[FeatureOut]
    faqs: list[FaqOut]
    plans: list[PlanOut]
    categories: list[CategoryOut]


class AdminOverview(BaseModel):
    pages: int
    blocks: int
    features: int
    faqs: int
    plans: int
    navigation: int
    categories: int
    database: str


class PlatformKpis(BaseModel):
    total_users: int
    users_this_month: int
    active_users: int
    active_users_delta_pct: float | None = None
    documents: int
    documents_this_month: int
    ocr_success_rate: float | None = None
    ocr_scanned: int
    monthly_revenue: float
    revenue_delta_pct: float | None = None
    paid_workspaces: int


class StorageHistoryPoint(BaseModel):
    month: str
    label: str
    documents_bytes: int
    ocr_bytes: int


class HeatmapCell(BaseModel):
    weekday: int
    slot: int
    level: int


class TopStorageUser(BaseModel):
    id: int
    name: str
    email: str
    used_bytes: int
    limit_bytes: int
    document_count: int


class HealthRow(BaseModel):
    label: str
    value: str
    tone: Literal["green", "amber", "red", "plain"] = "plain"


class AttentionUser(BaseModel):
    id: int
    name: str
    email: str
    initials: str
    plan: str
    storage_used_bytes: int
    storage_limit_bytes: int
    document_count: int
    last_active_at: datetime | None = None
    reason: str
    action: str


class PlanUsage(BaseModel):
    key: str
    name: str
    monthly_price: float
    workspaces: int
    monthly_revenue: float
    share_pct: float


class PlatformOverview(BaseModel):
    kpis: PlatformKpis
    storage_history: list[StorageHistoryPoint]
    storage_used_bytes: int
    storage_capacity_bytes: int
    top_storage_users: list[TopStorageUser]
    heatmap: list[HeatmapCell]
    heatmap_peak: str | None = None
    health: list[HealthRow]
    attention_users: list[AttentionUser]
    plans: list[PlanUsage]
    database: str


class PlanOption(BaseModel):
    key: str
    name: str


class AdminUserOut(BaseModel):
    id: int
    name: str
    email: str
    phone: str | None = None
    company: str | None = None
    job_title: str | None = None
    status: str
    plan: str
    plan_key: str
    subscription_status: str | None = None
    storage_used_bytes: int
    storage_limit_bytes: int
    document_count: int
    team_count: int
    email_verified: bool
    two_factor_enabled: bool
    account_type: str = "customer"
    role_id: int | None = None
    role_name: str | None = None
    invite_url: str | None = None
    invite_email_sent: bool | None = None
    last_login_at: datetime | None = None
    created_at: datetime | None = None


class AdminUserStatusIn(BaseModel):
    status: Literal["active", "suspended"]


class AdminUserList(BaseModel):
    items: list[AdminUserOut]
    total: int
    page: int
    page_size: int
    counts: dict[str, int]
    plans: list[PlanOption]
    roles: list[AdminRoleOut] = Field(default_factory=list)


class UserInviteIn(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    email: str = Field(min_length=5, max_length=190)
    account_type: Literal["customer", "admin"] = "customer"
    role_id: int | None = None

    @field_validator("email")
    @classmethod
    def _valid_email(cls, value: str) -> str:
        clean = value.strip().lower()
        local, _, domain = clean.partition("@")
        if not local or "." not in domain:
            raise ValueError("Enter a valid email address.")
        return clean


class AccessPermissionOut(BaseModel):
    key: str
    label: str
    description: str | None = None


class AccessRoleOut(BaseModel):
    id: int
    name: str
    description: str | None = None
    is_system: bool
    admin_count: int
    permissions: list[str]


class AccessAdminOut(BaseModel):
    id: int
    name: str
    email: str
    status: str
    role_id: int | None = None
    role_name: str | None = None
    two_factor_enabled: bool
    last_login_at: datetime | None = None
    created_at: datetime | None = None


class AccessCandidateOut(BaseModel):
    id: int
    name: str
    email: str
    status: str


class AccessSummaryOut(BaseModel):
    administrators: int
    super_admins: int
    mfa_coverage: float
    roles: int


class AdminAccessOut(BaseModel):
    admins: list[AccessAdminOut]
    roles: list[AccessRoleOut]
    permissions: list[AccessPermissionOut]
    candidates: list[AccessCandidateOut]
    summary: AccessSummaryOut


class AdminAssignIn(BaseModel):
    user_id: int
    role_id: int


class AdminRoleUpdateIn(BaseModel):
    role_id: int


class PageUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    meta_title: str | None = Field(default=None, max_length=255)
    meta_description: str | None = Field(default=None, max_length=500)
    og_image_url: str | None = Field(default=None, max_length=500)
    status: PageStatus


class BlockUpsert(BaseModel):
    locale: str = Field(default="en", min_length=2, max_length=20)
    content: Any
    sort_order: int = 0
    is_active: bool = True


class FeatureIn(BaseModel):
    icon: str | None = Field(default=None, max_length=50)
    eyebrow: str | None = Field(default=None, max_length=100)
    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    sort_order: int = 0
    is_active: bool = True


class FaqIn(BaseModel):
    question: str = Field(min_length=1, max_length=255)
    answer: str = Field(min_length=1)
    sort_order: int = 0
    is_active: bool = True


class PlanIn(BaseModel):
    plan_key: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=255)
    monthly_price: float = Field(default=0, ge=0)
    yearly_price: float | None = Field(default=None, ge=0)
    cta_label: str | None = Field(default=None, max_length=100)
    cta_url: str = Field(default="/signup", min_length=1, max_length=500)
    badge: str | None = Field(default=None, max_length=50)
    features: list[str] | None = None
    sort_order: int = 0
    is_featured: bool = False
    is_active: bool = True


class NavIn(BaseModel):
    location: str = Field(min_length=1, max_length=50)
    parent_id: int | None = None
    label: str = Field(min_length=1, max_length=100)
    url: str = Field(min_length=1, max_length=500)
    open_in_new_tab: bool = False
    sort_order: int = 0
    is_active: bool = True


# ---------------------------------------------------------------------------
# Admin console authentication, operations and role permissions
# ---------------------------------------------------------------------------


class AdminLoginIn(BaseModel):
    email: str = Field(min_length=5, max_length=190)
    password: str = Field(min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def _admin_email(cls, value: str) -> str:
        return value.strip().lower()


class AdminRoleOut(BaseModel):
    id: int
    name: str


class AdminProfileOut(BaseModel):
    id: int
    name: str
    email: str
    role: AdminRoleOut
    permissions: list[str]
    is_super_admin: bool


class AdminLoginOut(BaseModel):
    access_token: str
    expires_at: datetime
    admin: AdminProfileOut


class AdminPasswordChangeIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=12, max_length=200)


class AdminAcceptInviteIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class AdminRolePermissionIn(BaseModel):
    permissions: list[str]


class AdminRoleCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=255)
    permissions: list[str] = Field(default_factory=list)


class AdminAuditEventOut(BaseModel):
    id: int
    occurred_at: datetime | None = None
    user_id: int | None = None
    actor: str
    actor_email: str | None = None
    action: str
    category: str
    outcome: str
    target_type: str | None = None
    target_id: str | None = None
    target_label: str | None = None
    ip: str | None = None
    user_agent: str | None = None
    detail: str | None = None


class AdminAuditList(BaseModel):
    items: list[AdminAuditEventOut]
    total: int
    page: int
    page_size: int
    counts: dict[str, int]


class BillingPlanOut(BaseModel):
    key: str
    name: str
    workspaces: int
    monthly_price: float
    monthly_revenue: float
    share_pct: float
    storage_bytes: int
    max_members: int | None = None
    is_active: bool


class BillingInvoiceOut(BaseModel):
    id: int
    invoice_number: str
    customer: str
    amount: float
    currency: str
    status: str
    billing_date: datetime
    due_date: datetime | None = None


class AdminBillingOut(BaseModel):
    monthly_revenue: float
    revenue_delta_pct: float | None = None
    paid_workspaces: int
    renewals_due: int
    payment_failures: int
    outstanding_amount: float
    plans: list[BillingPlanOut]
    invoices: list[BillingInvoiceOut]


class StorageBreakdownOut(BaseModel):
    key: str
    name: str
    bytes: int
    count: int
    share_pct: float


class StorageUserOut(BaseModel):
    id: int
    name: str
    email: str
    used_bytes: int
    limit_bytes: int
    used_pct: float
    document_count: int
    updated_at: datetime | None = None


class StorageDocumentOut(BaseModel):
    public_id: str
    name: str
    owner_name: str
    owner_email: str
    file_type: str | None = None
    size_bytes: int
    created_at: datetime | None = None


class StorageCheckOut(BaseModel):
    key: str
    label: str
    value: str
    tone: str
    checked_at: datetime | None = None


class AdminStorageOut(BaseModel):
    used_bytes: int
    capacity_bytes: int
    used_pct: float
    document_count: int
    documents_this_month: int
    pending_cleanup: int
    pending_cleanup_bytes: int
    version_count: int
    version_bytes: int
    user_count: int
    average_document_bytes: int
    quota_alert_count: int
    backend: str
    bucket: str
    classes: list[StorageBreakdownOut]
    checks: list[StorageCheckOut]
    history: list[StorageHistoryPoint]
    users: list[StorageUserOut]
    largest_documents: list[StorageDocumentOut]


class SystemServiceOut(BaseModel):
    key: str
    name: str
    status: str
    latency_ms: int | None = None
    uptime_percent: float | None = None
    checked_at: datetime | None = None
    detail: str | None = None


class SystemQueueOut(BaseModel):
    key: str
    name: str
    queued: int
    processing: int
    failed: int
    utilization: float


class AdminSystemHealthOut(BaseModel):
    services: list[SystemServiceOut]
    queues: list[SystemQueueOut]
    availability: float | None = None
    average_latency_ms: int | None = None
    queued_jobs: int
    failed_jobs: int
    checked_at: datetime | None = None
    overall_status: str = "operational"
    thresholds: dict[str, float] = {}


class AdminSettingOut(BaseModel):
    key: str
    label: str
    description: str | None = None
    value: str
    category: str
    options: list[str] = Field(default_factory=list)


class AdminSettingsOut(BaseModel):
    settings: list[AdminSettingOut]
    notifications: list[AdminSettingOut]
    services: list[AdminSettingOut]


class AdminSettingUpdateIn(BaseModel):
    value: str = Field(min_length=0, max_length=500)
