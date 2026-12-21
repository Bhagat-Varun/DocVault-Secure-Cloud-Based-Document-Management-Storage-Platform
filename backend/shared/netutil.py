"""Client IP resolution that cannot be forged through X-Forwarded-For.

Every reverse proxy appends the address of the peer it received the request
from. Entries added by the client therefore sit on the LEFT of the header and
entries added by our own infrastructure sit on the RIGHT. Trusting the
left-most value (what the code used to do) lets anyone claim any IP, which
defeats per-IP rate limits and the "internal address only" break-glass check.

`TRUSTED_PROXY_HOPS` is the number of proxies that append to the header:

* 0 - no proxy in front (local `uvicorn`): use the socket peer.
* 1 - one nginx gateway (docker compose).
* 3 - AWS: Amplify -> API Gateway -> internal ALB.

The client address is the Nth entry counted from the right. If the header is
shorter than expected the request did not come through the full proxy chain,
so the left-most entry is not trusted either: we fall back to the socket peer.
"""

from __future__ import annotations

import ipaddress

from fastapi import Request

from .config import settings


def _valid(value: str) -> str | None:
    value = value.strip()
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return None


def client_ip(request: Request, *, hops: int | None = None) -> str:
    """Return the caller's IP address (max 45 chars, the column width)."""

    trusted = settings.trusted_proxy_hops if hops is None else hops
    peer = request.client.host if request.client else "unknown"
    if trusted > 0:
        header = request.headers.get("x-forwarded-for", "")
        entries = [item.strip() for item in header.split(",") if item.strip()]
        if len(entries) >= trusted:
            candidate = _valid(entries[-trusted])
            if candidate:
                return candidate[:45]
    return peer[:45]
