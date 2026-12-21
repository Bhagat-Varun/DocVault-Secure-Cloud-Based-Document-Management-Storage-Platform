"""Unit and security tests for admin-service RBAC and break-glass guard."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.auth import _is_internal_ip
from app.main import app
from app.permissions import PERMISSION_KEYS, ROLE_DEFAULTS
from shared.database import get_db


class _DummySession:
    def execute(self, _stmt):
        return 1


def test_role_defaults_reference_valid_permissions() -> None:
    assert set(ROLE_DEFAULTS["Super Admin"]) == set(PERMISSION_KEYS)
    for role_name, keys in ROLE_DEFAULTS.items():
        assert len(keys) > 0, f"{role_name} should grant at least one permission"
        assert set(keys).issubset(PERMISSION_KEYS)


def test_internal_ip_allowlist() -> None:
    assert _is_internal_ip("127.0.0.1") is True
    assert _is_internal_ip("::1") is True
    assert _is_internal_ip("10.0.0.5") is True
    assert _is_internal_ip("172.18.0.4") is True
    assert _is_internal_ip("192.168.1.25") is True
    assert _is_internal_ip("8.8.8.8") is False
    assert _is_internal_ip("not-an-ip") is False
    assert _is_internal_ip(None) is False


def test_admin_endpoints_reject_unauthenticated_and_default_key() -> None:
    app.dependency_overrides[get_db] = lambda: _DummySession()
    try:
        client = TestClient(app)
        assert client.get("/api/admin/auth/me").status_code == 401
        assert client.get("/api/admin/users").status_code == 401
        # Default dev break-glass key must never be accepted.
        res = client.get(
            "/api/admin/auth/me",
            headers={"X-Admin-Key": "docvault-admin-dev-key", "X-Forwarded-For": "127.0.0.1"},
        )
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()
