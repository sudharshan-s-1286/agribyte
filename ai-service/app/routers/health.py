"""Health router. Public, data-free."""

from __future__ import annotations

import time

from fastapi import APIRouter

from .. import __version__
from ..config import get_settings

router = APIRouter()

_STARTED_AT = time.monotonic()


@router.get("/health")
async def health() -> dict:
    """Liveness + version + uptime. No key. No secrets. No DB."""
    settings = get_settings()
    return {
        "status": "ok",
        "version": settings.app_version or __version__,
        "uptimeSec": int(time.monotonic() - _STARTED_AT),
    }
