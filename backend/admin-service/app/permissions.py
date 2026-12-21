"""Admin console section permissions.

Each console section maps to one permission key. The database stores the keys
assigned to a role in ``admin_role_permissions``.
"""

from __future__ import annotations

PERMISSION_CATALOG: tuple[tuple[str, str, str], ...] = (
    ("overview.view", "View overview", "Open the platform overview dashboard"),
    ("users.manage", "Manage users", "Invite, review and remove customer accounts"),
    ("content.manage", "Manage content", "Pages, blocks, features, FAQs and navigation"),
    ("storage.manage", "Manage storage", "Storage classes, quotas and capacity"),
    ("system.operate", "Operate infrastructure", "System health, queues and service probes"),
    ("billing.manage", "Manage billing", "Plans, subscriptions, invoices and revenue"),
    ("audit.view", "View audit trail", "Read activity history and export reports"),
    ("access.manage", "Manage access", "Assign administrator roles and permissions"),
    ("settings.manage", "Manage settings", "Configure platform policies and notifications"),
    ("contact.manage", "Manage contact inbox", "Read and triage messages from the Contact Us form"),
)

PERMISSION_KEYS = tuple(key for key, _label, _description in PERMISSION_CATALOG)

ROLE_DEFAULTS: dict[str, tuple[str, ...]] = {
    "Super Admin": PERMISSION_KEYS,
    "Support Admin": ("overview.view", "users.manage", "audit.view", "contact.manage"),
    "Billing Admin": ("overview.view", "billing.manage", "audit.view"),
    "Operations": ("overview.view", "storage.manage", "system.operate", "audit.view"),
}
