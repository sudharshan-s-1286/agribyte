"""Reusable internal API-key verification (`X-Internal-Key`).

Constant-time secret comparison (`hmac.compare_digest`). If
`INTERNAL_API_KEY` is unset, all keyed calls are refused. The key itself is
never returned, logged, or echoed. No CORS is enabled because only Node calls
this service.
"""

from __future__ import annotations

import hmac

from fastapi import Header, HTTPException

from .config import get_settings


async def require_key(x_internal_key: str = Header(default="")) -> None:
    """FastAPI dependency. Reject missing/incorrect keys with HTTP 401."""
    settings = get_settings()
    expected = settings.internal_api_key
    provided = x_internal_key or ""
    # Constant-time comparison. Compare raw bytes so any (e.g. non-ASCII)
    # header value is simply "wrong key", never a server error. Unset key
    # refuses all keyed calls.
    if not expected or not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status_code=401, detail="invalid key")


# Backwards/forwards-compatible alias matching blueprint naming.
require_internal_key = require_key
