"""Per-action limits for expensive or abuse-prone document operations.

The global middleware stops volume abuse per IP; these limits protect the
operations that cost real work (decrypting and streaming files, rebuilding a
DOCX/XLSX, extracting text) or that an attacker would want to repeat (uploading
malware, saving edits through a shared link).

Keys are namespaced per action and per subject (user id or share token), so one
noisy user cannot consume another user's budget. Every breach also increments
the shared ``docvault_rate_limit_rejections_total`` counter.
"""

from __future__ import annotations

from fastapi import HTTPException, status

from shared.ratelimit import hit


def enforce_limit(
    policy: str,
    subject: str | int,
    *,
    limit: int,
    window_seconds: int,
    message: str,
) -> None:
    """Raise 429 when ``subject`` has spent its budget for ``policy``."""

    if not hit(f"{policy}:{subject}", limit=limit, window_seconds=window_seconds):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=message,
            headers={"Retry-After": str(window_seconds)},
        )


__all__ = ["enforce_limit"]
