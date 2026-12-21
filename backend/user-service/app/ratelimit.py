"""Auth rate limiting, backed by the shared database counter.

Kept as a small module so the routers keep importing ``hit`` from here.
"""

from shared.ratelimit import clear, hit

__all__ = ["hit", "clear"]
