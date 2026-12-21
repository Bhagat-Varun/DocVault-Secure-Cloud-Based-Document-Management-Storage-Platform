"""Idempotent schema bootstrap for the production database.

Docker compose loads `backend/mysql.sql` into an empty MySQL volume, but Aurora
has no init step: nothing runs that file unless the app does. The first API task
that reaches MySQL therefore applies `backend/mysql.sql` (shipped in the image as
/srv/schema.sql) and writes a `schema_ready` marker row. Every later start, on
every service and every replica, then returns immediately. A MySQL advisory lock
keeps the tasks that boot at the same time from racing.

The statements run through the DBAPI cursor, not SQLAlchemy's, because the seed
content ("100%", "99%", ...) contains `%` and PyMySQL's parameter formatting
would reject it when a parameter tuple is passed.
"""

from __future__ import annotations

import logging
import os
import re
from pathlib import Path

from sqlalchemy import text

from .config import settings
from .database import engine

logger = logging.getLogger("docvault.schema")

_LOCK = "docvault.schema"
# The statement's own object already exists: created by an earlier, interrupted
# run, by SQLAlchemy's create_all, or by a sibling task that finished first.
_HARMLESS = {1007, 1050, 1061, 1062}
# The services connect straight to the configured database, so the file's own
# database-selection statements are dropped.
_SKIP_PREFIXES = ("create database", "use ", "set ")
_INSERT = re.compile(r"^insert\s+(?:ignore\s+)?into\s+`?([A-Za-z0-9_]+)`?", re.IGNORECASE)

_MARKER = (
    "CREATE TABLE IF NOT EXISTS schema_ready ("
    " id TINYINT UNSIGNED PRIMARY KEY,"
    " applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"
    ") ENGINE=InnoDB"
)


def statements(sql: str) -> list[str]:
    """Split a SQL file into statements on `;` at the end of a line.

    Comment lines are dropped first; the schema has no `;` inside a quoted
    value, so this stays a simple, predictable split.
    """

    text_only = "\n".join(
        line
        for line in sql.replace("\r\n", "\n").splitlines()
        if not line.lstrip().startswith("--")
    )
    found = []
    for part in re.split(r";\s*\n", text_only):
        statement = part.strip().rstrip(";").strip()
        if statement:
            found.append(statement)
    return found


def _has_rows(cursor, table: str) -> bool:
    # `table` is not user input: it comes from _INSERT, which only accepts
    # [A-Za-z0-9_]+ matched from the schema file inside this image.
    try:
        cursor.execute(f"SELECT COUNT(*) FROM `{table}`")  # noqa: S608  # nosec B608
    except Exception:  # table missing: its seed is skipped with it
        return False
    return bool(cursor.fetchone()[0])


def _errno(exc: Exception) -> int | None:
    original = getattr(exc, "orig", exc)
    args = getattr(original, "args", ())
    return args[0] if args and isinstance(args[0], int) else None


def ensure_schema() -> None:
    """Create any missing table, index and seed row, once per database."""

    if settings.environment.strip().lower() == "test":
        return
    path = Path(os.getenv("SCHEMA_FILE", "/srv/schema.sql"))
    if not path.is_file():
        logger.warning("schema file %s not found: skipping the schema bootstrap", path)
        return

    todo = statements(path.read_text(encoding="utf-8"))
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        cursor = connection.connection.driver_connection.cursor()
        try:
            cursor.execute("SELECT GET_LOCK(%s, 300)", (_LOCK,))
            if cursor.fetchone()[0] != 1:
                logger.warning(
                    "another task holds the schema lock: skipping the schema bootstrap"
                )
                return
            cursor.execute(
                "SELECT COUNT(*) FROM information_schema.tables "
                "WHERE table_schema = DATABASE() AND table_name = 'schema_ready'"
            )
            if cursor.fetchone()[0]:
                return

            applied = 0
            # table -> had rows before this run. Decided once per table, so the
            # several INSERTs that fill one table all still run on an empty
            # database, while a table that already holds rows is left alone: an
            # existing deployment keeps its edited plans, content and navigation,
            # and a rerun never duplicates rows in a table with no unique key.
            seeded: dict[str, bool] = {}
            for statement in todo:
                if statement.lower().startswith(_SKIP_PREFIXES):
                    continue
                insert = _INSERT.match(statement)
                if insert:
                    table = insert.group(1)
                    if table not in seeded:
                        seeded[table] = _has_rows(cursor, table)
                    if seeded[table]:
                        continue
                try:
                    cursor.execute(statement)
                    applied += 1
                except Exception as exc:  # noqa: BLE001 - inspected below
                    if _errno(exc) in _HARMLESS:
                        continue
                    logger.error("schema statement failed: %.120s", statement)
                    raise
            cursor.execute(_MARKER)
            cursor.execute("INSERT IGNORE INTO schema_ready (id) VALUES (1)")
            logger.info("database schema applied (%s statements)", applied)
        finally:
            try:
                cursor.execute("SELECT RELEASE_LOCK(%s)", (_LOCK,))
            finally:
                cursor.close()


__all__ = ["ensure_schema", "statements"]
