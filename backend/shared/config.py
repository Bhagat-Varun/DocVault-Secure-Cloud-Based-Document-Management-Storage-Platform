"""Runtime configuration for the DocVault microservices."""

from __future__ import annotations

import os
from dataclasses import dataclass


def _csv(value: str) -> tuple[str, ...]:
    return tuple(item.strip() for item in value.split(",") if item.strip())


def _bool(value: str | None, default: bool = False) -> bool:
    if value is None or value == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _build_redis_url() -> str:
    """Build a Redis URL from parts when REDIS_URL itself is not set.

    In AWS the host/port/TLS flag and the password are injected separately so
    the password can come from Secrets Manager instead of plain env text.
    """

    host = os.getenv("REDIS_HOST", "").strip()
    if not host:
        return ""
    port = os.getenv("REDIS_PORT", "6379").strip() or "6379"
    password = os.getenv("REDIS_PASSWORD", "")
    scheme = "rediss" if _bool(os.getenv("REDIS_TLS"), False) else "redis"
    auth = f":{password}@" if password else ""
    return f"{scheme}://{auth}{host}:{port}/0"


@dataclass(frozen=True)
class Settings:
    database_url: str = os.getenv("DATABASE_URL") or (
        "mysql+pymysql://"
        f"{os.getenv('DATABASE_USER', 'docvault')}:{os.getenv('DATABASE_PASSWORD', 'docvault')}@"
        f"{os.getenv('DATABASE_HOST', '127.0.0.1')}:{os.getenv('DATABASE_PORT', '3307')}/"
        f"{os.getenv('DATABASE_NAME', 'docvault')}?charset=utf8mb4"
    )
    # Empty (the default) disables the X-Admin-Key break-glass path entirely.
    admin_api_key: str = os.getenv("ADMIN_API_KEY", "")
    # Path to the RDS CA bundle. When set, the MySQL connection is TLS-verified.
    database_ssl_ca: str = os.getenv("DATABASE_SSL_CA", "")
    admin_email: str = os.getenv("ADMIN_EMAIL", "admin@docvault.local").strip().lower()
    admin_password: str = os.getenv("ADMIN_PASSWORD", "ChangeMe123!")
    cors_origins: tuple[str, ...] = _csv(
        os.getenv("CORS_ORIGINS", "http://localhost:5173,http://localhost:8080")
    )
    environment: str = os.getenv("APP_ENV", "development")
    # Set per service (content-service, user-service, document-service,
    # admin-service). Production safety checks that only matter to one service
    # (admin password, document encryption key) are skipped for the others, so a
    # secret never has to be injected into a container that does not use it.
    service_name: str = os.getenv("SERVICE_NAME", "").strip().lower()
    content_locale: str = os.getenv("CONTENT_LOCALE", "en")
    service_discovery_domain: str = os.getenv(
        "SERVICE_DISCOVERY_DOMAIN", "docvault-prod.internal"
    )

    # --- session / token configuration -----------------------------------
    jwt_secret: str = os.getenv("JWT_SECRET", "dev-insecure-jwt-secret-change-me")
    jwt_issuer: str = os.getenv("JWT_ISSUER", "docvault-user-api")
    access_token_ttl_minutes: int = int(os.getenv("ACCESS_TOKEN_TTL_MINUTES", "120"))
    session_cookie_name: str = os.getenv("SESSION_COOKIE_NAME", "dv_session")
    session_cookie_secure: bool = _bool(os.getenv("SESSION_COOKIE_SECURE"), False)
    session_cookie_samesite: str = os.getenv("SESSION_COOKIE_SAMESITE", "lax")

    # --- one-time codes ---------------------------------------------------
    otp_ttl_seconds: int = int(os.getenv("OTP_TTL_SECONDS", "60"))
    otp_max_attempts: int = int(os.getenv("OTP_MAX_ATTEMPTS", "5"))
    password_reset_ttl_minutes: int = int(os.getenv("PASSWORD_RESET_TTL_MINUTES", "30"))
    captcha_ttl_seconds: int = int(os.getenv("CAPTCHA_TTL_SECONDS", "300"))
    login_otp_required: bool = _bool(os.getenv("LOGIN_OTP_REQUIRED"), True)
    max_login_attempts: int = int(os.getenv("MAX_LOGIN_ATTEMPTS", "5"))
    login_lockout_minutes: int = int(os.getenv("LOGIN_LOCKOUT_MINUTES", "15"))

    # --- email delivery ---------------------------------------------------
    # EMAIL_PROVIDER: gmail | ses | smtp | console
    # Gmail uses an app password (smtp.gmail.com:587 + STARTTLS).
    # AWS SES swaps only the credentials/host: EMAIL_PROVIDER=ses and the SES
    # SMTP username/password. No code change is needed later.
    email_provider: str = os.getenv("EMAIL_PROVIDER", "gmail").strip().lower()
    smtp_host: str = os.getenv("SMTP_HOST", "")
    smtp_port: int = int(os.getenv("SMTP_PORT", "587"))
    smtp_username: str = os.getenv("SMTP_USERNAME", "")
    smtp_password: str = os.getenv("SMTP_PASSWORD", "")
    smtp_from_email: str = os.getenv("SMTP_FROM_EMAIL", "")
    smtp_from_name: str = os.getenv("SMTP_FROM_NAME", "DocVault")
    smtp_use_tls: bool = _bool(os.getenv("SMTP_USE_TLS"), True)
    smtp_use_ssl: bool = _bool(os.getenv("SMTP_USE_SSL"), False)
    smtp_timeout_seconds: int = int(os.getenv("SMTP_TIMEOUT_SECONDS", "15"))
    aws_region: str = os.getenv("AWS_REGION", "ap-south-1")

    # --- document storage ------------------------------------------------
    # Documents are encrypted with AES-256-GCM before they leave this service;
    # S3 only ever holds ciphertext. Keys never travel to the browser.
    # STORAGE_BACKEND=s3 in every real environment; `local` exists only so the
    # upload flow can be exercised without cloud credentials.
    storage_backend: str = os.getenv("STORAGE_BACKEND", "s3").strip().lower()
    s3_bucket: str = os.getenv("S3_BUCKET", "")
    s3_region: str = os.getenv("S3_REGION", os.getenv("AWS_REGION", "ap-south-1"))
    aws_access_key_id: str = os.getenv("AWS_ACCESS_KEY_ID", "")
    aws_secret_access_key: str = os.getenv("AWS_SECRET_ACCESS_KEY", "")
    document_encryption_key: str = os.getenv("DOCUMENT_ENCRYPTION_KEY", "")
    # Optional customer-managed KMS key. When set, S3 objects use SSE-KMS (with a
    # bucket key) on top of the application-level AES-256-GCM encryption. The
    # production bucket policy rejects a PUT that is not SSE-KMS encrypted.
    s3_kms_key_id: str = os.getenv("S3_KMS_KEY_ID", "")
    # Profile photos: `local` (dev volume) or `s3` (every real environment).
    avatar_backend: str = os.getenv("AVATAR_BACKEND", "local").strip().lower()
    avatar_max_bytes: int = int(os.getenv("AVATAR_MAX_MB", "5")) * 1024 * 1024
    document_local_dir: str = os.getenv("DOCUMENT_LOCAL_DIR", "/srv/storage")
    max_upload_bytes: int = int(os.getenv("MAX_UPLOAD_MB", "25")) * 1024 * 1024
    # Bucket versioning is switched on at startup so every replacement keeps a
    # recoverable S3 object version. Set to false only to opt out deliberately.
    document_versioning_enabled: bool = _bool(
        os.getenv("DOCUMENT_VERSIONING_ENABLED"), True
    )
    # Unlock tokens for password-protected share links are short lived: the
    # recipient stays unlocked for this many minutes after a correct password.
    share_access_token_minutes: int = int(
        os.getenv("SHARE_ACCESS_TOKEN_MINUTES", "45")
    )
    # One shared constant for the plan limit shown on Billing & Plan.
    max_active_share_links: int = int(os.getenv("MAX_ACTIVE_SHARE_LINKS", "10"))
    # Public share throttles.
    share_unlock_limit: int = int(os.getenv("SHARE_UNLOCK_LIMIT", "5"))
    share_unlock_window_seconds: int = int(os.getenv("SHARE_UNLOCK_WINDOW", "600"))

    # --- expiry reminders -------------------------------------------------
    expiry_reminders_enabled: bool = _bool(os.getenv("EXPIRY_REMINDERS_ENABLED"), True)
    reminder_check_seconds: int = int(os.getenv("REMINDER_CHECK_SECONDS", "3600"))

    # --- redis cache ------------------------------------------------------
    # Empty REDIS_URL disables Redis: every cache call falls back to MySQL.
    redis_url: str = os.getenv("REDIS_URL", "") or _build_redis_url()
    redis_cache_ttl_seconds: int = int(os.getenv("REDIS_CACHE_TTL_SECONDS", "30"))

    # --- product links ----------------------------------------------------
    frontend_base_url: str = os.getenv("FRONTEND_BASE_URL", "http://localhost:8080")
    admin_console_url: str = os.getenv("ADMIN_CONSOLE_URL", "http://localhost:8082")
    support_email: str = os.getenv("SUPPORT_EMAIL", "support@docvault.app")

    # --- request throttling -----------------------------------------------
    # Every service runs a per-client-IP limiter in middleware over all API
    # routes, so a router registered later is covered by default. Two windows
    # are enforced: a short burst window and a sustained hourly window, so an
    # IP that keeps requesting across many short windows still gets blocked.
    api_rate_limit_enabled: bool = _bool(os.getenv("API_RATE_LIMIT_ENABLED"), True)
    api_rate_limit: int = int(os.getenv("API_RATE_LIMIT", "300"))
    api_rate_limit_window_seconds: int = int(os.getenv("API_RATE_LIMIT_WINDOW", "60"))
    api_rate_limit_hourly: int = int(os.getenv("API_RATE_LIMIT_HOURLY", "5000"))
    api_rate_limit_retry_after: int = int(os.getenv("API_RATE_LIMIT_RETRY_AFTER", "60"))

    # --- hardening --------------------------------------------------------
    require_csrf_header: bool = _bool(os.getenv("REQUIRE_CSRF_HEADER"), True)
    hsts_enabled: bool = _bool(os.getenv("HSTS_ENABLED"), False)
    # Reverse proxies that append to X-Forwarded-For: 0 = no proxy (local
    # uvicorn), 1 = the nginx gateway in docker compose, 3 = Amplify -> API
    # Gateway -> internal ALB in production. The client address is counted
    # from the right so a header the client sends cannot spoof it.
    trusted_proxy_hops: int = int(os.getenv("TRUSTED_PROXY_HOPS", "0"))

    @property
    def admin_break_glass_enabled(self) -> bool:
        """The X-Admin-Key header only works with a deliberately set key.

        The development default is published in the repo, so accepting it
        would hand full admin access to anyone who reads docker-compose.yml.
        """

        return (
            bool(self.admin_api_key)
            and self.admin_api_key not in _INSECURE_ADMIN_KEYS
            and len(self.admin_api_key) >= 20
        )

    def runtime_security_problems(self) -> list[str]:
        """Fatal misconfigurations that must stop a production deployment."""

        if self.environment.strip().lower() != "production":
            return []
        # A localhost deployment is the development/demo stack: keep booting,
        # but a real public base URL must not use the published defaults.
        if "localhost" in self.frontend_base_url or "127.0.0.1" in self.frontend_base_url:
            return []
        problems: list[str] = []
        admin_service = self.service_name in {"", "admin-service"}
        document_service = self.service_name in {"", "document-service"}
        if self.jwt_secret in _INSECURE_JWT_SECRETS or len(self.jwt_secret) < 32:
            problems.append("JWT_SECRET is missing, short or still the development default")
        # An empty ADMIN_API_KEY simply disables break-glass access, which is the
        # recommended production posture. Only the published default is unsafe.
        if self.admin_api_key == _PUBLIC_ADMIN_KEY:
            problems.append("ADMIN_API_KEY is still the public development default")
        if admin_service and (
            self.admin_password in _INSECURE_ADMIN_PASSWORDS or len(self.admin_password) < 12
        ):
            problems.append("ADMIN_PASSWORD is weak or still the seeded default")
        if not self.session_cookie_secure:
            problems.append("SESSION_COOKIE_SECURE must be true in production")
        if any(
            "localhost" in origin or "127.0.0.1" in origin
            for origin in self.cors_origins
        ):
            problems.append("CORS_ORIGINS still allows a local origin in production")
        if self.storage_backend != "s3":
            problems.append("STORAGE_BACKEND must be s3 in production (container disks are ephemeral)")
        if document_service and (
            self.document_encryption_key in _INSECURE_ENCRYPTION_KEYS
            or len(self.document_encryption_key) < 32
        ):
            problems.append("DOCUMENT_ENCRYPTION_KEY is missing, short or still a placeholder")
        return problems


_INSECURE_JWT_SECRETS = {"", "dev-insecure-jwt-secret-change-me"}
_PUBLIC_ADMIN_KEY = "docvault-admin-dev-key"
_INSECURE_ADMIN_KEYS = {"", _PUBLIC_ADMIN_KEY}
_INSECURE_ENCRYPTION_KEYS = {
    "",
    "dev-insecure-document-encryption-key-change-me",
    "replace-with-openssl-rand-base64-32",
}
_INSECURE_ADMIN_PASSWORDS = {"", "ChangeMe123!"}


settings = Settings()


def assert_safe_configuration() -> None:
    """Fail fast instead of booting production with the shipped defaults."""

    problems = settings.runtime_security_problems()
    if problems:
        raise RuntimeError(
            "Refusing to start with insecure production settings: " + "; ".join(problems)
        )


assert_safe_configuration()
