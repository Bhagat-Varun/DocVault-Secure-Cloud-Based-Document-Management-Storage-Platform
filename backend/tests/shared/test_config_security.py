"""Unit tests for shared.config production safety assertions."""

from __future__ import annotations

from shared.config import Settings

_DOC_KEY = "k" * 40


def _production(**overrides) -> Settings:
    """A production configuration that passes every check."""

    values: dict[str, object] = {
        "environment": "production",
        "frontend_base_url": "https://vault.example.com",
        "cors_origins": ("https://vault.example.com",),
        "jwt_secret": "super-long-random-secret-key-at-least-32-chars",
        "admin_api_key": "",
        "admin_password": "StrongAdminPassword!2026",
        "session_cookie_secure": True,
        "storage_backend": "s3",
        "document_encryption_key": _DOC_KEY,
    }
    values.update(overrides)
    return Settings(**values)  # type: ignore[arg-type]


def test_production_rejects_shipped_defaults_on_public_domain() -> None:
    cfg = Settings(
        environment="production",
        frontend_base_url="https://vault.example.com",
        cors_origins=("https://vault.example.com",),
        jwt_secret="dev-insecure-jwt-secret-change-me",
        admin_api_key="docvault-admin-dev-key",
        admin_password="ChangeMe123!",
        session_cookie_secure=False,
        document_encryption_key="",
    )
    problems = cfg.runtime_security_problems()
    assert len(problems) == 5
    assert any("JWT_SECRET" in p for p in problems)
    assert any("ADMIN_API_KEY" in p for p in problems)
    assert any("ADMIN_PASSWORD" in p for p in problems)
    assert any("SESSION_COOKIE_SECURE" in p for p in problems)
    assert any("DOCUMENT_ENCRYPTION_KEY" in p for p in problems)


def test_production_rejects_localhost_cors_on_public_domain() -> None:
    cfg = _production(cors_origins=("https://vault.example.com", "http://localhost:5173"))
    assert cfg.runtime_security_problems() == ["CORS_ORIGINS still allows a local origin in production"]


def test_production_passes_with_hardened_settings() -> None:
    assert _production().runtime_security_problems() == []


def test_production_allows_localhost_demo_stack() -> None:
    cfg = Settings(
        environment="production",
        frontend_base_url="http://localhost:8080",
    )
    assert cfg.runtime_security_problems() == []


def test_production_requires_s3_storage() -> None:
    cfg = _production(storage_backend="local")
    assert cfg.runtime_security_problems() == [
        "STORAGE_BACKEND must be s3 in production (container disks are ephemeral)"
    ]


def test_production_document_service_requires_document_key() -> None:
    cfg = _production(service_name="document-service", document_encryption_key="")
    assert cfg.runtime_security_problems() == [
        "DOCUMENT_ENCRYPTION_KEY is missing, short or still a placeholder"
    ]


def test_production_admin_service_requires_a_strong_admin_password() -> None:
    cfg = _production(service_name="admin-service", admin_password="ChangeMe123!")
    assert cfg.runtime_security_problems() == [
        "ADMIN_PASSWORD is weak or still the seeded default"
    ]


def test_production_other_services_do_not_need_those_two_secrets() -> None:
    # Only admin-service receives ADMIN_PASSWORD and only document-service
    # receives DOCUMENT_ENCRYPTION_KEY, so their absence must not block boot.
    cfg = _production(
        service_name="user-service",
        admin_password="ChangeMe123!",
        document_encryption_key="",
    )
    assert cfg.runtime_security_problems() == []


def test_admin_break_glass_is_off_unless_a_key_is_set() -> None:
    assert not Settings(admin_api_key="").admin_break_glass_enabled
    assert not Settings(admin_api_key="docvault-admin-dev-key").admin_break_glass_enabled
    assert not Settings(admin_api_key="too-short-123456789").admin_break_glass_enabled
    assert Settings(admin_api_key="a-deliberately-strong-20plus-char-key").admin_break_glass_enabled


def test_database_engine_verifies_tls_when_ca_is_configured(monkeypatch) -> None:
    """Aurora enforces require_secure_transport, so the CA must reach PyMySQL."""

    import importlib

    import sqlalchemy

    captured: dict[str, object] = {}
    real_create_engine = sqlalchemy.create_engine

    def _capture(url, **kwargs):
        captured.update(kwargs)
        return real_create_engine(url, **kwargs)

    monkeypatch.setenv("DATABASE_SSL_CA", "/etc/ssl/rds/global-bundle.pem")
    monkeypatch.setattr(sqlalchemy, "create_engine", _capture)

    import shared.config as config_module
    import shared.database as database_module

    try:
        importlib.reload(config_module)
        importlib.reload(database_module)
        assert captured["connect_args"] == {
            "ssl": {"ca": "/etc/ssl/rds/global-bundle.pem"}
        }
    finally:
        # Restore the module-level singletons for the remaining tests.
        monkeypatch.undo()
        importlib.reload(config_module)
        importlib.reload(database_module)


# ---- S3 request encryption -------------------------------------------------
def test_s3_kms_key_selects_sse_kms(monkeypatch) -> None:
    from shared import s3 as s3_module

    monkeypatch.setattr(
        s3_module,
        "settings",
        Settings(s3_kms_key_id="arn:aws:kms:ap-south-1:1:key/abc"),
    )
    assert s3_module.put_params() == {
        "ServerSideEncryption": "aws:kms",
        "SSEKMSKeyId": "arn:aws:kms:ap-south-1:1:key/abc",
        "BucketKeyEnabled": True,
    }


def test_default_put_encryption_is_aes256(monkeypatch) -> None:
    from shared import s3 as s3_module

    monkeypatch.setattr(s3_module, "settings", Settings(s3_kms_key_id=""))
    assert s3_module.put_params() == {"ServerSideEncryption": "AES256"}
