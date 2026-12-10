"""Rule-based inventory recommendation mirroring Node `computeMaterialPlan`.

Quantities are rounded to a maximum of 3 decimal places with half-up rounding so
Node and Python produce identical numbers for the shared golden fixture. There
is no model, no training, and no MongoDB access: `isMachineLearning` is false.
"""

from __future__ import annotations

from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal

from ..schemas.inventory import (
    InventoryItem,
    InventoryRecommendationResponse,
    RecommendationItem,
)

_THREE_DP = Decimal("0.001")


def _dec(value: float) -> Decimal:
    return Decimal(str(value))


def round_qty(value: float | Decimal) -> float:
    """Round to 3 decimal places, half-up (matches Node `roundQty`)."""
    dec = value if isinstance(value, Decimal) else _dec(value)
    return float(dec.quantize(_THREE_DP, rounding=ROUND_HALF_UP))


def recommend_item(item: InventoryItem) -> RecommendationItem:
    required = round_qty(item.requiredQty)
    available = round_qty(item.available)
    shortage = round_qty(max(Decimal("0"), _dec(required) - _dec(available)))
    projected = round_qty(_dec(available) - _dec(required))
    if shortage > 0:
        status = "SHORTAGE"
    elif projected < item.reorderLevel:
        status = "BELOW_REORDER"
    else:
        status = "OK"

    needed = max(Decimal("0"), _dec(required) + _dec(item.reorderLevel) - _dec(available))
    packs = (needed / _dec(item.packSize)).to_integral_value(rounding=ROUND_CEILING)
    recommended = round_qty(packs * _dec(item.packSize))

    warnings: list[str] = []
    if status == "SHORTAGE":
        warnings.append("SHORTAGE")
    if recommended > 0:
        warnings.append("PURCHASE_RECOMMENDED")

    return RecommendationItem(
        materialId=item.materialId,
        code=item.code or item.materialId,
        requiredQty=required,
        available=available,
        shortage=shortage,
        projectedAfter=projected,
        status=status,
        recommendedQty=recommended,
        warnings=warnings,
    )


def recommend(items: list[InventoryItem]) -> InventoryRecommendationResponse:
    return InventoryRecommendationResponse(items=[recommend_item(item) for item in items])
