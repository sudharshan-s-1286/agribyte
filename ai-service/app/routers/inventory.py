"""Protected inventory recommendation endpoint. No DB, no secrets in output."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from ..schemas.inventory import InventoryRecommendationRequest, InventoryRecommendationResponse
from ..security import require_key
from ..services.inventory import recommend

router = APIRouter(prefix="/v1/inventory", tags=["inventory"])


@router.post(
    "/recommend",
    response_model=InventoryRecommendationResponse,
    dependencies=[Depends(require_key)],
)
async def inventory_recommend(payload: InventoryRecommendationRequest) -> InventoryRecommendationResponse:
    """Deterministic requirement/shortage/recommendation mirror of Node."""
    return recommend(payload.items)
