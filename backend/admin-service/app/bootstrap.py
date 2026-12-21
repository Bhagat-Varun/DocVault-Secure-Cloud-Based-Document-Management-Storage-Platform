"""Idempotent admin database bootstrap.

Runs on admin-api startup so an existing MySQL volume gets the admin settings
table, the administrator tables, the section permissions and a first
administrator account without a manual migration. It also moves any legacy
administrator row out of the client ``users`` table into ``admin_users``.
"""

from __future__ import annotations

import logging
import secrets

from sqlalchemy import func, select, text

from shared.config import settings
from shared.database import SessionLocal, engine
from shared.models import (
    AdminRole,
    AdminRoleAssignment,
    AdminRolePermission,
    AdminSetting,
    AdminUser,
)
from shared.security import hash_password, utcnow

from .permissions import PERMISSION_CATALOG, ROLE_DEFAULTS

logger = logging.getLogger("docvault.admin.bootstrap")

DEFAULT_SETTINGS: tuple[tuple[str, str, str, str, str], ...] = (
    ("default_region", "Default region", "Primary storage region for new vaults", "ap-south-1", "policy"),
    ("timezone", "Timezone", "Timezone used across the admin console", "IST (UTC +05:30)", "policy"),
    ("mfa_required", "MFA for administrators", "Require two-factor authentication for privileged accounts", "Disabled", "policy"),
    ("session_idle_timeout", "Session idle timeout", "Automatically end inactive admin sessions", "30 minutes", "policy"),
    ("failed_login_attempts", "Failed login attempts", "Lock after repeated failures", "5 attempts", "policy"),
    ("password_min_length", "Password minimum length", "Account password policy", "12 characters", "policy"),
    ("audit_retention_days", "Audit log retention", "Immutable event history retention", "365 days", "policy"),
    ("incident_alerts", "Service incident alerts", "Notify administrators about service incidents", "Enabled", "notification"),
    ("payment_failure_alerts", "Payment failure alerts", "Notify billing administrators about failed payments", "Enabled", "notification"),
    ("weekly_digest", "Weekly usage digest", "Delivery schedule for the weekly platform digest", "Monday 09:00 IST", "notification"),
)

# Every value an administrator may save for a setting. The admin console renders
# these as a dropdown and the API rejects anything else, so a typo such as
# "enable" can never replace "Enabled".
SETTING_OPTIONS: dict[str, tuple[str, ...]] = {
    "default_region": ("ap-south-1", "ap-south-2", "us-east-1", "eu-west-1", "ap-southeast-1"),
    "timezone": ("IST (UTC +05:30)", "UTC", "GST (UTC +04:00)", "SGT (UTC +08:00)", "EST (UTC -05:00)"),
    "mfa_required": ("Enabled", "Disabled"),
    "session_idle_timeout": ("15 minutes", "30 minutes", "60 minutes", "120 minutes"),
    "failed_login_attempts": ("3 attempts", "5 attempts", "10 attempts"),
    "password_min_length": ("8 characters", "12 characters", "16 characters"),
    "audit_retention_days": ("90 days", "180 days", "365 days", "730 days"),
    "incident_alerts": ("Enabled", "Disabled"),
    "payment_failure_alerts": ("Enabled", "Disabled"),
    "weekly_digest": ("Monday 09:00 IST", "Friday 17:00 IST", "Disabled"),
}


def _ensure_tables() -> None:
    statements = (
        """
        CREATE TABLE IF NOT EXISTS admin_settings (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          setting_key VARCHAR(100) NOT NULL UNIQUE,
          label VARCHAR(150) NOT NULL,
          description VARCHAR(255) NULL,
          value VARCHAR(500) NOT NULL DEFAULT '',
          category VARCHAR(30) NOT NULL DEFAULT 'policy',
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        """,
        """
        CREATE TABLE IF NOT EXISTS admin_users (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          public_id CHAR(26) NOT NULL UNIQUE,
          name VARCHAR(150) NOT NULL,
          email VARCHAR(190) NOT NULL UNIQUE,
          phone VARCHAR(40) NULL,
          avatar_url VARCHAR(500) NULL,
          password_hash VARCHAR(255) NULL,
          password_changed_at DATETIME NULL,
          status ENUM('active','pending','suspended','deleted') NOT NULL DEFAULT 'active',
          email_verified_at DATETIME NULL,
          two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          last_login_at DATETIME NULL,
          last_login_ip VARCHAR(45) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            ON UPDATE CURRENT_TIMESTAMP,
          deleted_at DATETIME NULL,
          INDEX idx_admin_users_status (status),
          INDEX idx_admin_users_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        """,
        """
        CREATE TABLE IF NOT EXISTS admin_sessions (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          admin_user_id BIGINT UNSIGNED NOT NULL,
          session_token_hash CHAR(64) NOT NULL UNIQUE,
          device_name VARCHAR(150) NULL,
          browser VARCHAR(100) NULL,
          platform VARCHAR(100) NULL,
          ip_address VARCHAR(45) NULL,
          location VARCHAR(150) NULL,
          last_seen_at DATETIME NULL,
          expires_at DATETIME NOT NULL,
          revoked_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT fk_admin_sessions_user FOREIGN KEY (admin_user_id)
            REFERENCES admin_users(id) ON DELETE CASCADE,
          INDEX idx_admin_sessions_user (admin_user_id),
          INDEX idx_admin_sessions_expiry (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        """,
        """
        CREATE TABLE IF NOT EXISTS admin_password_reset_tokens (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          admin_user_id BIGINT UNSIGNED NOT NULL,
          token_hash CHAR(64) NOT NULL UNIQUE,
          expires_at DATETIME NOT NULL,
          used_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT fk_admin_reset_user FOREIGN KEY (admin_user_id)
            REFERENCES admin_users(id) ON DELETE CASCADE,
          INDEX idx_admin_reset_user (admin_user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        """,
    )
    with engine.begin() as connection:
        for statement in statements:
            connection.execute(text(statement))


def _has_column(connection, table: str, column: str) -> bool:
    return bool(
        connection.execute(
            text(
                "SELECT COUNT(*) FROM information_schema.columns "
                "WHERE table_schema = DATABASE() AND table_name = :table "
                "AND column_name = :column"
            ),
            {"table": table, "column": column},
        ).scalar()
    )


def _foreign_key(connection, table: str, column: str, referenced: str) -> str | None:
    return connection.execute(
        text(
            "SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE "
            "WHERE table_schema = DATABASE() AND table_name = :table "
            "AND column_name = :column AND referenced_table_name = :referenced "
            "LIMIT 1"
        ),
        {"table": table, "column": column, "referenced": referenced},
    ).scalar()


def _migrate_admin_accounts() -> None:
    """Move legacy administrators from `users` into `admin_users` once.

    Older databases stored both clients and administrators in `users` with a
    `user_type` column. This moves every administrator row into `admin_users`,
    remaps role assignments, drops the old column and points the audit table
    away from the client foreign key (administrators have their own id space).
    """

    if settings.environment.strip().lower() == "test":
        return
    with engine.begin() as connection:
        # Audit rows can reference either a client or an administrator id, so
        # the foreign key to `users` must go before any administrator row moves.
        audit_fk = _foreign_key(connection, "audit_events", "user_id", "users")
        if audit_fk:
            connection.execute(
                text(f"ALTER TABLE audit_events DROP FOREIGN KEY `{audit_fk}`")
            )

        if not _has_column(connection, "users", "user_type"):
            return

        assignments = connection.execute(
            text("SELECT user_id, role_id FROM admin_role_assignments")
        ).all()
        assigned_ids = {int(row[0]) for row in assignments}

        legacy_rows = connection.execute(
            text(
                "SELECT id, public_id, name, email, phone, avatar_url, password_hash, "
                "password_changed_at, status, email_verified_at, two_factor_enabled, "
                "last_login_at, last_login_ip, created_at, updated_at, deleted_at, "
                "user_type FROM users"
            )
        ).mappings().all()

        id_map: dict[int, int] = {}
        old_admin_ids: list[int] = []
        for row in legacy_rows:
            old_id = int(row["id"])
            if row["user_type"] != "admin" and old_id not in assigned_ids:
                continue
            old_admin_ids.append(old_id)
            new_id = connection.execute(
                text("SELECT id FROM admin_users WHERE email = :email"),
                {"email": row["email"]},
            ).scalar()
            if new_id is None:
                connection.execute(
                    text(
                        "INSERT INTO admin_users (public_id, name, email, phone, avatar_url, "
                        "password_hash, password_changed_at, status, email_verified_at, "
                        "two_factor_enabled, last_login_at, last_login_ip, created_at, "
                        "updated_at, deleted_at) VALUES (:public_id, :name, :email, :phone, "
                        ":avatar_url, :password_hash, :password_changed_at, :status, "
                        ":email_verified_at, :two_factor_enabled, :last_login_at, "
                        ":last_login_ip, :created_at, :updated_at, :deleted_at)"
                    ),
                    {
                        "public_id": row["public_id"] or secrets.token_hex(13).upper(),
                        "name": row["name"],
                        "email": row["email"],
                        "phone": row["phone"],
                        "avatar_url": row["avatar_url"],
                        "password_hash": row["password_hash"],
                        "password_changed_at": row["password_changed_at"],
                        "status": row["status"] or "active",
                        "email_verified_at": row["email_verified_at"],
                        "two_factor_enabled": bool(row["two_factor_enabled"]),
                        "last_login_at": row["last_login_at"],
                        "last_login_ip": row["last_login_ip"],
                        "created_at": row["created_at"],
                        "updated_at": row["updated_at"],
                        "deleted_at": row["deleted_at"],
                    },
                )
                new_id = int(connection.execute(text("SELECT LAST_INSERT_ID()")).scalar())
            id_map[old_id] = int(new_id)

        if old_admin_ids:
            # Replace the assignment rows with administrator-table ids.
            connection.execute(text("DELETE FROM admin_role_assignments"))
            old_fk = _foreign_key(
                connection, "admin_role_assignments", "user_id", "users"
            )
            if old_fk:
                connection.execute(
                    text(
                        f"ALTER TABLE admin_role_assignments DROP FOREIGN KEY `{old_fk}`"
                    )
                )
            if _has_column(connection, "admin_role_assignments", "user_id"):
                connection.execute(
                    text(
                        "ALTER TABLE admin_role_assignments "
                        "CHANGE COLUMN user_id admin_user_id BIGINT UNSIGNED NOT NULL"
                    )
                )
            for old_user_id, role_id in assignments:
                mapped = id_map.get(int(old_user_id))
                if mapped is None:
                    continue
                connection.execute(
                    text(
                        "INSERT IGNORE INTO admin_role_assignments "
                        "(admin_user_id, role_id) VALUES (:admin_user_id, :role_id)"
                    ),
                    {"admin_user_id": mapped, "role_id": int(role_id)},
                )
            for old_id in old_admin_ids:
                connection.execute(
                    text("DELETE FROM users WHERE id = :id"), {"id": old_id}
                )

        # Any remaining old column on an empty assignment table is normalised
        # here, and the foreign key is always pointed at `admin_users`.
        if _has_column(connection, "admin_role_assignments", "user_id"):
            old_fk = _foreign_key(
                connection, "admin_role_assignments", "user_id", "users"
            )
            if old_fk:
                connection.execute(
                    text(
                        f"ALTER TABLE admin_role_assignments DROP FOREIGN KEY `{old_fk}`"
                    )
                )
            connection.execute(text("DELETE FROM admin_role_assignments"))
            connection.execute(
                text(
                    "ALTER TABLE admin_role_assignments "
                    "CHANGE COLUMN user_id admin_user_id BIGINT UNSIGNED NOT NULL"
                )
            )
        if not _foreign_key(
            connection, "admin_role_assignments", "admin_user_id", "admin_users"
        ):
            connection.execute(
                text(
                    "ALTER TABLE admin_role_assignments ADD CONSTRAINT "
                    "fk_admin_assignment_user FOREIGN KEY (admin_user_id) "
                    "REFERENCES admin_users(id) ON DELETE CASCADE"
                )
            )

        # The client table no longer carries an account type.
        try:
            connection.execute(text("DROP INDEX idx_users_type ON users"))
        except Exception:  # noqa: BLE001 - index may not exist
            pass
        connection.execute(text("ALTER TABLE users DROP COLUMN user_type"))
        logger.info("moved legacy administrators into admin_users")


def _ensure_roles(db) -> dict[str, AdminRole]:
    roles = {role.name: role for role in db.scalars(select(AdminRole))}
    for name, permissions in ROLE_DEFAULTS.items():
        role = roles.get(name)
        if role is None:
            role = AdminRole(
                name=name,
                description=f"{name} console access",
                is_system=name == "Super Admin",
            )
            db.add(role)
            db.flush()
            roles[name] = role

        existing = {
            str(key)
            for key in db.scalars(
                select(AdminRolePermission.permission_key).where(
                    AdminRolePermission.role_id == role.id,
                    AdminRolePermission.is_allowed.is_(True),
                )
            )
        }
        for permission in permissions:
            if permission not in existing:
                db.add(
                    AdminRolePermission(
                        role_id=role.id,
                        permission_key=permission,
                        is_allowed=True,
                    )
                )
    db.commit()
    return {name: role for name, role in roles.items()}


def _ensure_settings(db) -> None:
    existing = set(str(key) for key in db.scalars(select(AdminSetting.setting_key)))
    for key, label, description, value, category in DEFAULT_SETTINGS:
        if key in existing:
            continue
        db.add(
            AdminSetting(
                setting_key=key,
                label=label,
                description=description,
                value=value,
                category=category,
                updated_at=utcnow(),
            )
        )
    db.commit()


def _ensure_first_admin(db, roles: dict[str, AdminRole]) -> None:
    if int(db.scalar(select(func.count()).select_from(AdminRoleAssignment)) or 0) > 0:
        return

    email = settings.admin_email or "admin@docvault.local"
    user = db.scalar(select(AdminUser).where(AdminUser.email == email))
    now = utcnow()
    if user is None:
        user = AdminUser(
            public_id=secrets.token_hex(13).upper(),
            name="Platform Admin",
            email=email,
            password_hash=hash_password(settings.admin_password),
            status="active",
            email_verified_at=now,
            two_factor_enabled=False,
            created_at=now,
            updated_at=now,
        )
        db.add(user)
        db.flush()
    elif not user.password_hash:
        user.password_hash = hash_password(settings.admin_password)
        user.email_verified_at = user.email_verified_at or now

    if user.status != "active":
        user.status = "active"
    user.deleted_at = None
    user.updated_at = now

    super_role = roles.get("Super Admin")
    if super_role is None:
        db.commit()
        return
    db.add(AdminRoleAssignment(admin_user_id=user.id, role_id=super_role.id))
    db.commit()


def bootstrap_admin() -> None:
    _ensure_tables()
    _migrate_admin_accounts()
    db = SessionLocal()
    try:
        roles = _ensure_roles(db)
        _ensure_settings(db)
        _ensure_first_admin(db, roles)
    finally:
        db.close()


__all__ = ["bootstrap_admin", "PERMISSION_CATALOG"]
