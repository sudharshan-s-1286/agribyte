"""Protected internal test endpoint. Verifies `X-Internal-Key`."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from ..security import require_key

router = APIRouter(prefix="/v1/internal", tags=["internal"])


@router.get("/ping", dependencies=[Depends(require_key)])
async def internal_ping() -> dict:
    """Reachable only with the correct `X-Internal-Key`. No secrets returned."""
    return {"status": "ok", "scope": "internal", "isGenerative": False}
