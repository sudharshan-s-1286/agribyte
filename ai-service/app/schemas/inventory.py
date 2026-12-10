"""Strict schemas for `POST /v1/inventory/recommend`.

Mirrors the Node `computeMaterialPlan` contract. No MongoDB, no users, no
secrets: everything needed arrives in the request body.
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class InventoryItem(BaseModel):
    """One material requirement sent by Node."""

    model_config = ConfigDict(extra="forbid")

    materialId: str = Field(min_length=1, max_length=64)
    code: str = Field(default="", max_length=80)
    name: str = Field(default="", max_length=150)
    unit: str = Field(default="", max_length=20)
    requiredQty: float = Field(ge=0)
    available: float
    reorderLevel: float = Field(default=0, ge=0)
    packSize: float = Field(default=1, gt=0)


class InventoryRecommendationRequest(BaseModel):
    """Body sent by the Node AI client."""

    model_config = ConfigDict(extra="forbid")

    requestId: str | None = Field(default=None, max_length=128)
    orderQty: int = Field(default=1, ge=1)
    items: list[InventoryItem] = Field(min_length=1, max_length=200)


class RecommendationItem(BaseModel):
    materialId: str
    code: str
    requiredQty: float
    available: float
    shortage: float
    projectedAfter: float
    status: str
    recommendedQty: float
    warnings: list[str] = Field(default_factory=list)


class InventoryRecommendationResponse(BaseModel):
    items: list[RecommendationItem]
    method: str = "RULE_BASED"
    isMachineLearning: bool = False
