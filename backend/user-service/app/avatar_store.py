"""Storage for profile avatars: S3 in production, a local volume in development.

AVATAR_BACKEND=s3 keeps images under `avatars/` in the document bucket, because a
container's own disk is ephemeral and not shared between ECS tasks. With the
local backend images live under AVATAR_DIR. Either way they are served back
through the user API on the same origin, so the browser's CSP `img-src 'self'`
allows them without relaxing security headers.
"""

from __future__ import annotations

import logging
import os
import re
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

from shared import s3 as s3util
from shared.config import settings

logger = logging.getLogger("docvault.avatars")

BASE_DIR = Path(os.getenv("AVATAR_DIR", "/srv/avatars"))
ALLOWED_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
_FILENAME = re.compile(r"^[A-Za-z0-9_-]{1,60}\.(jpg|png|webp)$")
_SAFE = re.compile(r"[^A-Za-z0-9._-]")


def ensure_dir() -> None:
    BASE_DIR.mkdir(parents=True, exist_ok=True)


def validate_upload(upload: UploadFile) -> tuple[bytes, str]:
    """Read and validate an avatar upload, returning (bytes, extension)."""
    content_type = (upload.content_type or "").lower().split(";")[0].strip()
    extension = ALLOWED_TYPES.get(content_type)
    if not extension:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Use a JPG, PNG or WEBP image.",
        )

    # Sanitise the supplied name; it is only used as a display hint, the stored
    # name is always generated server-side.
    safe_name = _SAFE.sub("_", upload.filename or "avatar")[-80:] or "avatar"
    if not safe_name.lower().endswith(tuple(ALLOWED_TYPES.values())):
        safe_name += extension

    # Photos may be any size; the whole upload is read without a byte cap.
    data = upload.file.read()
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The image is empty.",
        )
    if not _looks_like_image(data, content_type):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The file does not look like a valid image.",
        )
    return data, extension


def _looks_like_image(data: bytes, content_type: str) -> bool:
    if content_type == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if content_type == "image/webp":
        return data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return data[:3] == b"\xff\xd8\xff"


_MEDIA = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}


def is_s3() -> bool:
    return settings.avatar_backend == "s3"


def _object_key(filename: str) -> str:
    return f"avatars/{filename}"


def store(user_public_id: str, data: bytes, extension: str) -> tuple[str, str]:
    """Persist the image and return (stored filename, public URL)."""
    safe_owner = _SAFE.sub("", user_public_id)[:32] or "user"
    from secrets import token_hex

    filename = f"{safe_owner}_{token_hex(8)}{extension}"
    if is_s3():
        s3util.client().put_object(
            Bucket=settings.s3_bucket,
            Key=_object_key(filename),
            Body=data,
            ContentType=_MEDIA[extension],
            **s3util.put_params(),
        )
    else:
        ensure_dir()
        (BASE_DIR / filename).write_bytes(data)
    return filename, f"/api/auth/avatar/{filename}"


def read(filename: str) -> tuple[bytes, str] | None:
    """Return (bytes, media type) for a stored avatar, or None if it is absent."""
    if not _FILENAME.fullmatch(filename):
        return None
    media = _MEDIA["." + filename.rsplit(".", 1)[-1]]
    try:
        body = s3util.client().get_object(
            Bucket=settings.s3_bucket, Key=_object_key(filename)
        )["Body"].read()
    except Exception:
        return None
    return body, media


def path_for(filename: str) -> Path | None:
    """Resolve a stored filename without allowing path traversal."""
    if not _FILENAME.fullmatch(filename):
        return None
    candidate = BASE_DIR / filename
    return candidate if candidate.is_file() else None


def remove(url: str | None) -> None:
    """Best-effort deletion of the file referenced by an old avatar URL."""
    if not url or "/api/auth/avatar/" not in url:
        return
    filename = url.rsplit("/", 1)[-1]
    if not _FILENAME.fullmatch(filename):
        return
    try:
        if is_s3():
            s3util.client().delete_object(
                Bucket=settings.s3_bucket, Key=_object_key(filename)
            )
        else:
            (BASE_DIR / filename).unlink(missing_ok=True)
    except Exception:  # best effort: an orphan is harmless
        logger.warning("avatar cleanup failed for %s", filename, exc_info=True)
