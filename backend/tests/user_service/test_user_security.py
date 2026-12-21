"""Unit and security tests for user-service headers, CSRF, and auth guards."""

from __future__ import annotations

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.main import app
from shared.config import settings
from shared.database import get_db
from shared.security import create_access_token, get_auth_context


class _DummySession:
    def execute(self, _stmt):
        return 1


def test_security_headers_applied() -> None:
    app.dependency_overrides[get_db] = lambda: _DummySession()
    try:
        client = TestClient(app)
        res = client.get("/health")
        assert res.status_code == 200
        assert res.headers["X-Content-Type-Options"] == "nosniff"
        assert res.headers["X-Frame-Options"] == "DENY"
        assert res.headers["Content-Security-Policy"] == "default-src 'none'; frame-ancestors 'none'"

        unauth = client.get("/api/vaults")
        assert unauth.status_code == 401
        assert unauth.headers["Cache-Control"] == "no-store"
    finally:
        app.dependency_overrides.clear()


def test_cookie_write_requires_same_origin_csrf_header() -> None:
    token = create_access_token(user_id=1, session_id=1, ttl_minutes=5)
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/api/vaults",
        "headers": [
            (b"cookie", f"{settings.session_cookie_name}={token}".encode()),
        ],
    }
    request = Request(scope)
    with pytest.raises(HTTPException) as exc:
        get_auth_context(request=request, authorization=None, db=_DummySession())
    assert exc.value.status_code == 403
    assert "same-origin" in exc.value.detail
