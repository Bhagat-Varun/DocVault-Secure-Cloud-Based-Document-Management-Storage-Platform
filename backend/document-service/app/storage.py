"""Encrypted object storage for uploaded documents.

Every original is encrypted with AES-256-GCM in this process before it is sent
anywhere; S3 receives ciphertext only. A per-user data key is derived from the
master key in `DOCUMENT_ENCRYPTION_KEY` and the user's immutable `public_id`, so
objects from different accounts are never encrypted with the same key.

Object layout inside the bucket:

    users/<user public_id>/<document public_id>/original.enc

Both identifiers are generated once and never reused, so an object is never
overwritten. Uploads are capped in size and read once into memory, which keeps
the path to S3 to a single fast PUT.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
import shutil
import time
from contextlib import contextmanager
from pathlib import Path

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from shared import s3 as s3util
from shared.config import settings

logger = logging.getLogger("docvault.storage")


class StorageUnavailable(RuntimeError):
    """Raised when the configured object store is missing or unreachable."""


class StorageNotConfigured(StorageUnavailable):
    """Raised when credentials/bucket have not been supplied yet."""


def encryption_ready() -> bool:
    return bool(settings.document_encryption_key.strip())


def storage_ready() -> bool:
    if not encryption_ready():
        return False
    if settings.storage_backend == "local":
        return True
    return bool(settings.s3_bucket)


def _user_key(user_public_id: str) -> bytes:
    if not encryption_ready():
        raise StorageNotConfigured("Document encryption is not configured.")
    master = hashlib.sha256(settings.document_encryption_key.encode("utf-8")).digest()
    return hmac.new(master, user_public_id.encode("utf-8"), hashlib.sha256).digest()


def object_key(user_public_id: str, document_public_id: str) -> str:
    return f"users/{user_public_id}/{document_public_id}/original.enc"


def seal(user_public_id: str, document_public_id: str, plaintext: bytes) -> tuple[bytes, bytes]:
    """Return (ciphertext, iv) for one document."""

    iv = secrets.token_bytes(12)
    ciphertext = AESGCM(_user_key(user_public_id)).encrypt(
        iv, plaintext, document_public_id.encode("utf-8")
    )
    return ciphertext, iv


def open_sealed(
    user_public_id: str, document_public_id: str, ciphertext: bytes, iv: bytes
) -> bytes:
    try:
        return AESGCM(_user_key(user_public_id)).decrypt(
            iv, ciphertext, document_public_id.encode("utf-8")
        )
    except Exception as exc:  # InvalidTag or malformed material
        raise StorageUnavailable(
            "This document could not be decrypted. The encryption key may have changed."
        ) from exc


@contextmanager
def object_stream(key: str, version_id: str | None = None):
    """Yield a readable binary stream for one stored object."""

    if settings.storage_backend == "local":
        path = (
            _local_version_dir(key) / version_id
            if version_id
            else _local_path(key)
        )
        if not path.exists():
            raise StorageUnavailable("The stored document is missing.")
        with path.open("rb") as stream:
            yield stream
        return

    client = _s3_client()
    try:
        kwargs: dict[str, object] = {"Bucket": settings.s3_bucket, "Key": key}
        if version_id:
            kwargs["VersionId"] = version_id
        response = client.get_object(**kwargs)
    except Exception as exc:  # pragma: no cover - network/credential errors
        raise StorageUnavailable("Could not read the document from S3.") from exc
    body = response["Body"]
    try:
        yield body
    finally:
        body.close()


def decrypt_to_file(
    user_public_id: str,
    document_public_id: str,
    iv: bytes,
    source,
    target,
    *,
    chunk_size: int = 1024 * 1024,
) -> None:
    """Decrypt a ciphertext stream into ``target`` without buffering the file.

    AES-GCM keeps its 16-byte authentication tag at the end of the ciphertext,
    so the last 16 bytes are held back until the stream is exhausted.
    """

    decryptor = Cipher(
        algorithms.AES(_user_key(user_public_id)), modes.GCM(iv)
    ).decryptor()
    decryptor.authenticate_additional_data(document_public_id.encode("utf-8"))
    pending = b""
    try:
        while True:
            chunk = source.read(chunk_size)
            if not chunk:
                break
            data = pending + chunk
            if len(data) <= 16:
                pending = data
                continue
            target.write(decryptor.update(data[:-16]))
            pending = data[-16:]
        if len(pending) != 16:
            raise StorageUnavailable("The stored document is incomplete.")
        decryptor.finalize_with_tag(pending)
    except StorageUnavailable:
        raise
    except Exception as exc:
        raise StorageUnavailable(
            "This document could not be decrypted. The encryption key may have changed."
        ) from exc


# ---------------------------------------------------------------------------
# S3
# ---------------------------------------------------------------------------


def _s3_client():
    """The shared, cached S3 client (credentials come from the ECS task role)."""

    if settings.storage_backend != "s3":
        raise StorageNotConfigured("S3 is not the active storage backend.")
    if not settings.s3_bucket:
        raise StorageNotConfigured(
            "Document storage is not configured yet. Set S3_BUCKET and the AWS credentials."
        )
    try:
        return s3util.client()
    except s3util.S3NotConfigured as exc:
        raise StorageNotConfigured(str(exc)) from exc


def _local_path(key: str) -> Path:
    base = Path(settings.document_local_dir).resolve()
    target = (base / key).resolve()
    if base not in target.parents:
        raise StorageUnavailable("Invalid storage path.")
    return target


# ---------------------------------------------------------------------------
# Object versions
#
# Bucket versioning is enabled automatically on startup (unless
# DOCUMENT_VERSIONING_ENABLED=false), so every PUT keeps the previous ciphertext
# instead of overwriting it. Document versions therefore survive accidental
# replacements, restores and even a delete marker.
#
# The local backend mirrors this layout so the whole history feature works
# without cloud credentials:
#
#     <key>                                  current object
#     <dir>/.<name>.versions/<version_id>    immutable historical object
# ---------------------------------------------------------------------------


def _local_version_dir(key: str) -> Path:
    path = _local_path(key)
    return path.parent / f".{path.name}.versions"


def put_object(key: str, payload: bytes) -> str | None:
    """Write a new object version and return its version id (when available)."""

    if settings.storage_backend == "local":
        path = _local_path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        version_dir = _local_version_dir(key)
        version_dir.mkdir(parents=True, exist_ok=True)
        version_id = f"local-{int(time.time() * 1000)}-{secrets.token_hex(4)}"
        (version_dir / version_id).write_bytes(payload)
        path.write_bytes(payload)
        return version_id

    client = _s3_client()
    try:
        response = client.put_object(
            Bucket=settings.s3_bucket,
            Key=key,
            Body=payload,
            ContentType="application/octet-stream",
            **s3util.put_params(),
        )
        return response.get("VersionId")
    except Exception as exc:  # pragma: no cover - network/credential errors
        raise StorageUnavailable("Could not store the document in S3.") from exc


def get_object(key: str, version_id: str | None = None) -> bytes:
    if settings.storage_backend == "local":
        if version_id:
            path = _local_version_dir(key) / version_id
            if not path.exists():
                raise StorageUnavailable("That document version is missing.")
            return path.read_bytes()
        path = _local_path(key)
        if not path.exists():
            raise StorageUnavailable("The stored document is missing.")
        return path.read_bytes()

    client = _s3_client()
    try:
        kwargs: dict[str, object] = {"Bucket": settings.s3_bucket, "Key": key}
        if version_id:
            kwargs["VersionId"] = version_id
        response = client.get_object(**kwargs)
        return response["Body"].read()
    except Exception as exc:  # pragma: no cover - network/credential errors
        raise StorageUnavailable("Could not read the document from S3.") from exc


def delete_object(key: str) -> None:
    """Best-effort removal; a failed delete leaves an orphan, never a broken row."""

    try:
        if settings.storage_backend == "local":
            path = _local_path(key)
            if path.exists():
                path.unlink()
            return
        _s3_client().delete_object(Bucket=settings.s3_bucket, Key=key)
    except Exception:  # pragma: no cover - deletion is best effort
        pass


def delete_object_versions(key: str) -> None:
    """Permanently remove every stored version of one object key.

    Used only when a document is purged from the trash. A plain delete would
    merely add an S3 delete marker and keep the ciphertext recoverable.
    """

    try:
        if settings.storage_backend == "local":
            path = _local_path(key)
            if path.exists():
                path.unlink()
            shutil.rmtree(_local_version_dir(key), ignore_errors=True)
            return

        client = _s3_client()
        paginator = client.get_paginator("list_object_versions")
        pending: list[dict[str, str]] = []
        for page in paginator.paginate(Bucket=settings.s3_bucket, Prefix=key):
            for item in page.get("Versions", []) + page.get("DeleteMarkers", []):
                if item.get("Key") == key and item.get("VersionId"):
                    pending.append({"Key": key, "VersionId": item["VersionId"]})
        for start in range(0, len(pending), 1000):
            client.delete_objects(
                Bucket=settings.s3_bucket,
                Delete={"Objects": pending[start : start + 1000], "Quiet": True},
            )
        if not pending:
            client.delete_object(Bucket=settings.s3_bucket, Key=key)
    except Exception:  # pragma: no cover - deletion is best effort
        pass


def delete_object_version(key: str, version_id: str | None) -> None:
    """Remove a single historical version, leaving the current object alone."""

    if not version_id:
        return
    try:
        if settings.storage_backend == "local":
            path = _local_version_dir(key) / version_id
            if path.exists():
                path.unlink()
            return
        _s3_client().delete_object(
            Bucket=settings.s3_bucket, Key=key, VersionId=version_id
        )
    except Exception:  # pragma: no cover - deletion is best effort
        pass


# Last state observed by ensure_versioning(). /health and the versions UI read
# this cached value so a health probe never waits on an S3 round trip.
_versioning_state: str | None = None


def ensure_versioning() -> str:
    """Enable bucket versioning on startup when it is not already on."""
    global _versioning_state

    if not settings.document_versioning_enabled:
        _versioning_state = "disabled"
        return _versioning_state
    if settings.storage_backend == "local":
        _versioning_state = "enabled"
        return _versioning_state
    if not settings.s3_bucket:
        _versioning_state = "unconfigured"
        return _versioning_state
    try:
        client = _s3_client()
        current = client.get_bucket_versioning(Bucket=settings.s3_bucket).get("Status")
        if current != "Enabled":
            client.put_bucket_versioning(
                Bucket=settings.s3_bucket,
                VersioningConfiguration={"Status": "Enabled"},
            )
            logger.info("enabled object versioning on bucket %s", settings.s3_bucket)
            current = "Enabled"
        _versioning_state = (current or "enabled").lower()
    except Exception as exc:  # pragma: no cover - permissions/network
        logger.warning("could not enable bucket versioning: %s", exc)
        _versioning_state = "unknown"
    return _versioning_state


def versioning_status() -> str:
    """Return the cached versioning state without calling S3."""

    if settings.storage_backend == "local":
        return "enabled"
    if not settings.s3_bucket:
        return "unconfigured"
    if _versioning_state is not None:
        return _versioning_state
    return "enabled" if settings.document_versioning_enabled else "disabled"


def current_backend() -> str:
    return settings.storage_backend if storage_ready() else "unconfigured"


def local_dir() -> str:
    return str(Path(settings.document_local_dir).resolve()) if settings.storage_backend == "local" else ""


__all__ = [
    "StorageNotConfigured",
    "StorageUnavailable",
    "current_backend",
    "delete_object",
    "delete_object_version",
    "delete_object_versions",
    "encryption_ready",
    "ensure_versioning",
    "get_object",
    "local_dir",
    "object_key",
    "open_sealed",
    "put_object",
    "seal",
    "storage_ready",
    "versioning_status",
]
