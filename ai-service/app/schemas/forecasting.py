"""Pydantic request and response schemas for Phase 7 Demand Forecasting."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


ForecastGranularity = Literal["daily", "weekly", "monthly"]
ForecastMethodChoice = Literal[
    "auto",
    "moving_average",
    "weighted_moving_average",
    "seasonal_naive",
    "holt_winters",
]


class DemandRecordInput(BaseModel):
    """Single normalized historical sales or order demand observation."""

    product_id: str = Field(
        ...,
        min_length=1,
        max_length=128,
        description="Unique product SKU or identifier.",
    )
    product_name: str | None = Field(
        default=None,
        max_length=255,
        description="Optional human-readable product name.",
    )
    date: str = Field(
        ...,
        min_length=1,
        max_length=64,
        description="Observation date or period (e.g. YYYY-MM-DD or YYYY-MM).",
    )
    quantity: float = Field(
        ...,
        description="Quantity sold or ordered in this observation.",
    )
    category: str | None = Field(
        default=None,
        max_length=128,
        description="Optional fabric or product category.",
    )

    @field_validator("product_id", "date")
    @classmethod
    def reject_blank_strings(cls, value: str) -> str:
        """Ensure required string fields are not whitespace-only."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field must not be blank.")
        return cleaned


class DemandForecastRequest(BaseModel):
    """Request payload for POST /api/v1/forecast/demand."""

    product_id: str = Field(
        ...,
        min_length=1,
        max_length=128,
        description="Target product identifier to forecast.",
    )
    product_name: str | None = Field(
        default=None,
        max_length=255,
        description="Optional product name.",
    )
    granularity: ForecastGranularity = Field(
        default="monthly",
        description="Time aggregation granularity: daily, weekly, or monthly.",
    )
    forecast_horizon: int = Field(
        default=3,
        ge=1,
        le=36,
        description="Number of future periods to forecast.",
    )
    method: ForecastMethodChoice = Field(
        default="auto",
        description="Forecasting algorithm or 'auto' for history-based selection.",
    )
    moving_average_window: int | None = Field(
        default=None,
        ge=2,
        le=60,
        description="Optional window size for moving average / weighted moving average.",
    )
    season_length: int | None = Field(
        default=None,
        ge=2,
        le=365,
        description="Optional seasonal cycle length (defaults: daily=7, weekly=4, monthly=12).",
    )
    missing_periods_as_zero: bool = Field(
        default=False,
        description=(
            "Explicit flag indicating whether missing periods between observations represent zero demand. "
            "Defaults to False so gaps are never silently treated as zero."
        ),
    )
    allow_duplicate_date_aggregation: bool = Field(
        default=False,
        description=(
            "When True, sums multiple rows with the exact same raw date/period before forecasting; "
            "when False, duplicate raw periods are rejected."
        ),
    )
    historical_records: list[DemandRecordInput] | None = Field(
        default=None,
        description=(
            "Optional normalized historical demand records. When omitted, FastAPI queries the "
            "configured Express historical-demand endpoint (if contracted)."
        ),
    )

    @field_validator("product_id")
    @classmethod
    def validate_product_id(cls, value: str) -> str:
        """Reject whitespace-only product IDs."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("product_id must not be blank.")
        return cleaned


class ForecastPeriodSchema(BaseModel):
    """Single forecasted future period with optional defensible bounds."""

    period: str
    predicted_demand: float = Field(ge=0.0)
    lower_bound: float | None = Field(default=None, ge=0.0)
    upper_bound: float | None = Field(default=None, ge=0.0)
    clipped_from_negative: bool = False


class UncertaintySummarySchema(BaseModel):
    """Metadata describing how uncertainty bounds were computed (or why omitted)."""

    bounds_available: bool
    method: str
    confidence_level: float | None = None
    residual_std: float | None = None
    note: str


class DemandForecastResponse(BaseModel):
    """Structured demand forecast response for decision support only."""

    product_id: str
    product_name: str | None = None
    status: Literal["ok", "insufficient_data", "express_unavailable"]
    forecast_method: str | None = None
    granularity: ForecastGranularity
    forecast_horizon: int
    historical_observations: int
    required_minimum_observations: int
    forecast: list[ForecastPeriodSchema] = Field(default_factory=list)
    confidence_or_uncertainty: UncertaintySummarySchema
    explanation: str
    warnings: list[str] = Field(default_factory=list)
    decision_support_only: bool = True
    generated_at: datetime


class ForecastingStatusResponse(BaseModel):
    """Read-only readiness status for GET /api/v1/forecast/status."""

    service: str
    status: str
    supported_methods: list[str]
    holt_winters_available: bool
    express_history_configured: bool
    decision_support_only: bool = True
    message: str
