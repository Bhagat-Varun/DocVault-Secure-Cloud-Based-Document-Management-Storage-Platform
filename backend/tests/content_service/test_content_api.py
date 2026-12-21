"""Unit tests for content-service API routes and health probes."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app
from shared.database import get_db


class _HealthySession:
    def execute(self, _stmt):
        return 1


class _BrokenSession:
    def execute(self, _stmt):
        raise RuntimeError("db down")


def test_health_ok_and_degraded() -> None:
    client = TestClient(app)

    app.dependency_overrides[get_db] = lambda: _HealthySession()
    try:
        res = client.get("/health")
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "ok"
        assert body["service"] == "content-api"
        assert body["database"] == "connected"
        # Redis is optional: its state is reported but never fails the probe.
        assert body["cache"] in {"ok", "down", "off"}
    finally:
        app.dependency_overrides.clear()

    app.dependency_overrides[get_db] = lambda: _BrokenSession()
    try:
        res = client.get("/health")
        assert res.status_code == 503
    finally:
        app.dependency_overrides.clear()


def test_expected_public_routes_registered() -> None:
    paths = set(app.openapi()["paths"].keys())
    assert "/api/content/landing" in paths
    assert "/api/content/pages" in paths
    assert "/api/content/features" in paths
    assert "/api/content/faqs" in paths
