"""Append-only audit event writer shared by every DocVault service.

Only the backend calls this helper: browser clients can be faked. Callers pass
small, already-sanitised metadata; secrets and file contents are never stored.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from typing import Any

from shared.models import AuditEvent
from shared.netutil import client_ip as netutil_client_ip
from shared.security import utcnow

# Single retention rule. Cleanup is performed by a background job only.
AUDIT_RETENTION_DAYS = 365

# Hard cap for one export request so large exports cannot time out.
EXPORT_MAX_DOCUMENTS = 500

_ALLOWED_OUTCOMES = {"success", "allowed", "denied", "flagged", "logged", "failed"}
_REDACTED_KEYS = re.compile(
    r"password|passwd|secret|token|authorization|api[-_]?key|otp|code|session|cookie|content|file_data",
    re.IGNORECASE,
)


def client_ip(request) -> str | None:
    """Client IP as the proxies in front of us report it (see shared.netutil)."""
    try:
        return netutil_client_ip(request)[:64]
    except Exception:
        return None


def user_agent(request) -> str | None:
    try:
        return (request.headers.get("user-agent") or "")[:255] or None
    except Exception:
        return None


def _clip(value: Any, limit: int) -> str | None:
    if value is None:
        return None
    return str(value)[:limit] or None


def _sanitize(value: Any, depth: int = 0) -> Any:
    if depth > 4:
        return "[truncated]"
    if isinstance(value, dict):
        return {
            str(key): (
                "[redacted]"
                if _REDACTED_KEYS.search(str(key))
                else _sanitize(item, depth + 1)
            )
            for key, item in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [_sanitize(item, depth + 1) for item in value[:20]]
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return "[redacted]"


def log_audit(
    db,
    *,
    actor_id: int | None,
    action: str,
    target_type: str | None = None,
    target_id: str | int | None = None,
    target_label: str | None = None,
    ip: str | None = None,
    ua: str | None = None,
    status: str = "success",
    metadata: dict | None = None,
    commit: bool = False,
    occurred_at: datetime | None = None,
) -> AuditEvent:
    """Append one audit row. No update or delete helper exists by design."""
    outcome = status if status in _ALLOWED_OUTCOMES else "failed"
    event = AuditEvent(
        user_id=actor_id,
        action=action[:100],
        outcome=outcome,
        occurred_at=occurred_at or utcnow(),
        target_type=_clip(target_type, 50),
        target_id=_clip(target_id, 100),
        target_label=_clip(target_label, 255),
        ip=_clip(ip, 64),
        user_agent=_clip(ua, 255),
        metadata_json=json.dumps(_sanitize(metadata), separators=(",", ":"))
        if metadata
        else None,
    )
    db.add(event)
    if commit:
        db.commit()
    return event


def retention_cutoff() -> datetime:
    return utcnow() - timedelta(days=AUDIT_RETENTION_DAYS)
