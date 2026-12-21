"""Idempotent schema upgrades for the document service.

Fresh installs get everything from `backend/mysql.sql`. These helpers keep an
existing MySQL volume in step without a manual migration step: missing tables
are created and missing share-link columns are added.
"""

from __future__ import annotations

import logging

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from shared.models import (
    Base,
    DocumentComment,
    DocumentFile,
    DocumentReminder,
    DocumentVersion,
    RateLimit,
    SharedLink,
    Team,
    TeamDocument,
    TeamDocumentShare,
    TeamMember,
)

logger = logging.getLogger("docvault.documents.migrations")

_SHARE_COLUMNS: dict[str, str] = {
    "allow_download": "BOOLEAN NOT NULL DEFAULT FALSE",
    "allow_print": "BOOLEAN NOT NULL DEFAULT FALSE",
    "can_download": "BOOLEAN NOT NULL DEFAULT FALSE",
    "can_print": "BOOLEAN NOT NULL DEFAULT FALSE",
    "can_edit": "BOOLEAN NOT NULL DEFAULT FALSE",
    "password_hash": "VARCHAR(255) NULL",
    "max_views": "INT NULL",
    "max_downloads": "INT NULL",
    "view_count": "INT NOT NULL DEFAULT 0",
    "download_count": "INT NOT NULL DEFAULT 0",
    "print_count": "INT NOT NULL DEFAULT 0",
    "edit_count": "INT NOT NULL DEFAULT 0",
    "watermark_enabled": "BOOLEAN NOT NULL DEFAULT FALSE",
    "watermark_text": "VARCHAR(40) NULL",
    "watermark_style": "VARCHAR(16) NOT NULL DEFAULT 'tile'",
    "watermark_opacity": "INT NOT NULL DEFAULT 25",
    "watermark_size": "VARCHAR(10) NOT NULL DEFAULT 'medium'",
    "last_accessed_at": "DATETIME NULL",
    "updated_at": "DATETIME NULL",
}


def ensure_schema(engine: Engine) -> None:
    Base.metadata.create_all(
        bind=engine,
        tables=[
            DocumentFile.__table__,
            DocumentReminder.__table__,
            DocumentVersion.__table__,
            SharedLink.__table__,
            Team.__table__,
            TeamMember.__table__,
            TeamDocument.__table__,
            TeamDocumentShare.__table__,
            DocumentComment.__table__,
            RateLimit.__table__,
        ],
    )

    _keep_single_default_category(engine)

    inspector = inspect(engine)
    if "shared_links" not in inspector.get_table_names():
        return

    columns = {column["name"]: column for column in inspector.get_columns("shared_links")}
    missing = {
        name: ddl for name, ddl in _SHARE_COLUMNS.items() if name not in columns
    }
    token = columns.get("public_id")
    token_length = getattr(token["type"], "length", None) if token else None
    if not missing and (token_length is None or int(token_length) >= 64):
        return
    with engine.begin() as connection:
        for name, ddl in missing.items():
            connection.execute(
                text(f"ALTER TABLE shared_links ADD COLUMN {name} {ddl}")
            )
        # Existing links keep the permissions they had before the switches
        # became first-class fields.
        connection.execute(
            text(
                "UPDATE shared_links SET can_download = allow_download "
                "WHERE can_download = FALSE AND allow_download = TRUE"
            )
        )
        connection.execute(
            text(
                "UPDATE shared_links SET can_print = allow_print "
                "WHERE can_print = FALSE AND allow_print = TRUE"
            )
        )
        connection.execute(
            text(
                "UPDATE shared_links SET can_edit = TRUE "
                "WHERE access_type = 'edit'"
            )
        )
        if token_length is not None and int(token_length) < 64:
            # 256-bit urlsafe tokens are 43 characters; old links keep working.
            connection.execute(
                text(
                    "ALTER TABLE shared_links "
                    "MODIFY COLUMN public_id VARCHAR(64) NOT NULL"
                )
            )
    logger.info(
        "upgraded shared_links: columns=%s token_widened=%s",
        ", ".join(sorted(missing)),
        bool(token_length is not None and int(token_length) < 64),
    )


def _keep_single_default_category(engine: Engine) -> None:
    """Education is the only category every vault starts with.

    Older installs seeded six built-in folders. Retire the extra built-ins so
    new and existing accounts both see a single default; documents that were
    filed there keep their category_id and stay searchable.
    """

    if not inspect(engine).has_table("document_categories"):
        return
    with engine.begin() as connection:
        result = connection.execute(
            text(
                "UPDATE document_categories SET is_active = FALSE "
                "WHERE user_id IS NULL AND slug <> 'education' AND is_active = TRUE"
            )
        )
    if result.rowcount:
        logger.info("retired %s extra default categories", result.rowcount)
