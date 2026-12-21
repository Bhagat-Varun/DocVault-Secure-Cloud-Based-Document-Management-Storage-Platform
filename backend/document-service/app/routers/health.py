"""Internal storage probe used by the admin console health page."""

from __future__ import annotations

import secrets
import time
from pathlib import Path

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from shared.config import settings
from shared.health import status_from_latency

from .. import storage

router = APIRouter(prefix="/api/documents/health", tags=["health"])


class StorageHealthOut(BaseModel):
    status: str
    backend: str
    latency_ms: int


@router.get("/storage", response_model=StorageHealthOut)
def storage_health(
    x_internal_token: str | None = Header(default=None, alias="X-Internal-Token"),
) -> StorageHealthOut:
    """Prove the document store is reachable and writable, without exposing paths."""
    if not settings.jwt_secret or x_internal_token != settings.jwt_secret:
        raise HTTPException(status_code=403, detail="Internal health probe only.")

    started = time.perf_counter()
    failed = False
    try:
        if not storage.storage_ready():
            failed = True
        elif settings.storage_backend == "local":
            probe = Path(settings.document_local_dir) / f".health-probe-{secrets.token_hex(6)}"
            probe.write_bytes(b"ok")
            probe.unlink(missing_ok=True)
        else:
            # Stay under the prefix the task role can write to (users/*).
            key = f"users/.health-probes/{secrets.token_hex(8)}"
            storage.put_object(key, b"ok")
            storage.delete_object(key)
    except Exception:
        failed = True

    latency = max(0, round((time.perf_counter() - started) * 1000))
    return StorageHealthOut(
        status=status_from_latency(latency, failed=failed),
        backend=storage.current_backend(),
        latency_ms=latency,
    )
