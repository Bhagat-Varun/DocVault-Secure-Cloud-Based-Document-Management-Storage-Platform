"""Unit tests for the per-IP rate limiting middleware every service installs."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from shared import throttle
from shared.config import Settings


def _settings(**overrides) -> Settings:
    values: dict[str, object] = {
        "environment": "development",
        "api_rate_limit_enabled": True,
        "api_rate_limit": 2,
        "api_rate_limit_window_seconds": 60,
        "api_rate_limit_hourly": 10,
    }
    values.update(overrides)
    return Settings(**values)  # type: ignore[arg-type]


def _client() -> TestClient:
    app = FastAPI()
    app.add_middleware(throttle.RateLimitMiddleware, service="test-service")

    @app.get("/api/thing")
    def thing() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/health")
    def health() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/api/documents/health/storage")
    def storage_health() -> dict[str, bool]:
        return {"ok": True}

    return TestClient(app)


def test_over_limit_returns_429(monkeypatch) -> None:
    monkeypatch.setattr(throttle, "settings", _settings())
    monkeypatch.setattr(throttle, "hit_all", lambda _buckets: False)

    res = _client().get("/api/thing")

    assert res.status_code == 429
    assert res.json()["code"] == "rate_limited"
    assert res.headers["Retry-After"] == "60"


def test_allowed_request_passes_through(monkeypatch) -> None:
    seen: list[str] = []

    def fake_hit_all(buckets):
        seen.append(buckets[0][0])
        return True

    monkeypatch.setattr(throttle, "settings", _settings())
    monkeypatch.setattr(throttle, "hit_all", fake_hit_all)

    res = _client().get("/api/thing")

    assert res.status_code == 200
    # Both the burst and the sustained hourly bucket are always counted.
    assert len(seen) == 1
    assert seen[0] == "api:test-service:ip:testclient"


def test_health_probe_is_exempt(monkeypatch) -> None:
    def fail(_buckets):
        raise AssertionError("health probes must not be counted")

    monkeypatch.setattr(throttle, "settings", _settings())
    monkeypatch.setattr(throttle, "hit_all", fail)

    assert _client().get("/health").status_code == 200
    assert _client().get("/api/documents/health/storage").status_code == 200


def test_limiter_defers_to_test_environment(monkeypatch) -> None:
    def fail(_buckets):
        raise AssertionError("APP_ENV=test must skip the database counters")

    monkeypatch.setattr(throttle, "settings", _settings(environment="test"))
    monkeypatch.setattr(throttle, "hit_all", fail)

    assert _client().get("/api/thing").status_code == 200


def test_buckets_cover_burst_and_sustained_windows(monkeypatch) -> None:
    monkeypatch.setattr(throttle, "settings", _settings())
    buckets = throttle._buckets("user-service", "203.0.113.7")

    assert buckets[0] == ("api:user-service:ip:203.0.113.7", 2, 60)
    assert buckets[1] == ("api:user-service:ip:hour:203.0.113.7", 10, 3600)
