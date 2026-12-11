"""Explainable demand forecasting service with Express boundary and safeguards."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
import importlib.util
import math
import re
from typing import Any

import numpy as np

from app.config import Settings, get_settings
from app.schemas.forecasting import (
    DemandForecastRequest,
    DemandForecastResponse,
    DemandRecordInput,
    ForecastGranularity,
    ForecastPeriodSchema,
    UncertaintySummarySchema,
)
from app.services.express_client import (
    ExpressApiClient,
    ExpressAuthContext,
    ExpressAuthError,
    ExpressClientError,
    ExpressForbiddenError,
    ExpressNotConfiguredError,
)

_MONTH_RE = re.compile(r"^(\d{4})-(\d{2})$")
_DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_Z_95 = 1.96
_MIN_RESIDUALS_FOR_BOUNDS = 4


class ForecastingError(RuntimeError):
    """Base error for demand forecasting."""


class ForecastValidationError(ForecastingError):
    """Raised when historical records or forecast parameters fail validation."""


class ForecastExpressAuthError(ForecastingError):
    """Raised when Express rejects authentication (401)."""


class ForecastExpressForbiddenError(ForecastingError):
    """Raised when Express denies access permissions (403)."""


class ForecastExpressUpstreamError(ForecastingError):
    """Raised when Express returns transport, timeout, or invalid payload errors."""


@dataclass(frozen=True)
class HistoricalFetchResult:
    """Result of attempting to fetch historical demand records from Express."""

    available: bool
    records: list[DemandRecordInput] = field(default_factory=list)
    message: str = ""


class BaseHistoricalDemandProvider(ABC):
    """Abstract read-only provider for historical sales/order demand records."""

    @property
    @abstractmethod
    def is_configured(self) -> bool:
        """Return True when the upstream historical demand endpoint is configured."""

    @abstractmethod
    def fetch_history(
        self,
        product_id: str,
        granularity: ForecastGranularity,
        auth_context: ExpressAuthContext,
    ) -> HistoricalFetchResult:
        """Fetch normalized historical demand records for product_id."""


class ExpressHistoricalDemandProvider(BaseHistoricalDemandProvider):
    """Read-only HTTPX adapter using ExpressApiClient (never connects to MongoDB)."""

    def __init__(
        self,
        express_client: ExpressApiClient,
        endpoint_path: str | None = None,
        settings: Settings | None = None,
    ) -> None:
        app_settings = settings or get_settings()
        self._client = express_client
        raw_path = (
            endpoint_path
            if endpoint_path is not None
            else app_settings.express_demand_history_endpoint
        )
        self._endpoint_path = raw_path.strip()

    @property
    def is_configured(self) -> bool:
        return self._client.is_configured and bool(self._endpoint_path)

    def fetch_history(
        self,
        product_id: str,
        granularity: ForecastGranularity,
        auth_context: ExpressAuthContext,
    ) -> HistoricalFetchResult:
        if not self._client.is_configured:
            return HistoricalFetchResult(
                available=False,
                message=(
                    "Historical demand cannot be fetched because EXPRESS_API_BASE_URL is not configured. "
                    "Provide historical_records in the request or configure Express integration."
                ),
            )
        if not self._endpoint_path:
            return HistoricalFetchResult(
                available=False,
                message=(
                    "Live historical demand endpoint is not configured yet "
                    "(EXPRESS_DEMAND_HISTORY_ENDPOINT is empty). Provide historical_records directly "
                    "or configure the agreed Express endpoint contract."
                ),
            )

        try:
            response = self._client.get_json(
                path=self._endpoint_path,
                auth_context=auth_context,
                params={"product_id": product_id, "granularity": granularity},
            )
        except ExpressAuthError as exc:
            raise ForecastExpressAuthError(str(exc)) from exc
        except ExpressForbiddenError as exc:
            raise ForecastExpressForbiddenError(str(exc)) from exc
        except ExpressNotConfiguredError as exc:
            return HistoricalFetchResult(available=False, message=str(exc))
        except ExpressClientError as exc:
            raise ForecastExpressUpstreamError(str(exc)) from exc

        payload = response.payload
        raw_items = payload.get("records") if isinstance(payload, dict) else payload
        if not isinstance(raw_items, list):
            raise ForecastExpressUpstreamError(
                "Express historical demand endpoint returned an unexpected JSON structure (expected list)."
            )

        records = [DemandRecordInput(**item) for item in raw_items]
        return HistoricalFetchResult(
            available=True,
            records=records,
            message=f"Retrieved {len(records)} historical demand record(s) from Express.",
        )


def default_holt_winters_available() -> bool:
    """Return True if statsmodels or scipy is available for Holt-Winters smoothing."""
    return bool(
        importlib.util.find_spec("statsmodels") is not None
        or importlib.util.find_spec("scipy") is not None
    )


def _default_season_length(granularity: ForecastGranularity) -> int:
    if granularity == "daily":
        return 7
    if granularity == "weekly":
        return 4
    return 12


def _parse_observation_date(raw_date: str, granularity: ForecastGranularity) -> tuple[date, str]:
    """Parse ISO date/datetime or YYYY-MM (monthly only) into a normalized date and raw key."""
    cleaned = (raw_date or "").strip()
    if not cleaned:
        raise ForecastValidationError("Observation date must not be empty.")

    month_match = _MONTH_RE.match(cleaned)
    if month_match:
        if granularity != "monthly":
            raise ForecastValidationError(
                f"Month-only period '{cleaned}' is invalid for '{granularity}' granularity; provide YYYY-MM-DD."
            )
        year, month = int(month_match.group(1)), int(month_match.group(2))
        try:
            parsed = date(year, month, 1)
        except ValueError as exc:
            raise ForecastValidationError(f"Invalid month period '{cleaned}'.") from exc
        return parsed, f"{year:04d}-{month:02d}"

    date_part = cleaned[:10]
    date_match = _DATE_RE.match(date_part)
    if date_match and (len(cleaned) == 10 or cleaned[10] in ("T", " ")):
        try:
            if len(cleaned) > 10:
                dt = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
                parsed = dt.date()
            else:
                parsed = date.fromisoformat(date_part)
        except ValueError as exc:
            raise ForecastValidationError(f"Invalid observation date '{cleaned}'.") from exc
        return parsed, parsed.isoformat()

    raise ForecastValidationError(
        f"Unrecognized date format '{cleaned}'. Expected YYYY-MM-DD (or YYYY-MM for monthly)."
    )


def _bucket_start(obs_date: date, granularity: ForecastGranularity) -> date:
    """Map an observation date to its canonical period bucket start date."""
    if granularity == "daily":
        return obs_date
    if granularity == "weekly":
        return obs_date - timedelta(days=obs_date.weekday())
    return date(obs_date.year, obs_date.month, 1)


def _next_bucket(bucket: date, granularity: ForecastGranularity) -> date:
    """Advance one period step cleanly for daily, weekly, or monthly buckets."""
    if granularity == "daily":
        return bucket + timedelta(days=1)
    if granularity == "weekly":
        return bucket + timedelta(days=7)
    if bucket.month == 12:
        return date(bucket.year + 1, 1, 1)
    return date(bucket.year, bucket.month + 1, 1)


def _format_bucket(bucket: date, granularity: ForecastGranularity) -> str:
    if granularity == "monthly":
        return f"{bucket.year:04d}-{bucket.month:02d}"
    return bucket.isoformat()


def _future_periods(
    last_bucket: date,
    granularity: ForecastGranularity,
    horizon: int,
) -> list[str]:
    periods: list[str] = []
    cur = last_bucket
    for _ in range(horizon):
        cur = _next_bucket(cur, granularity)
        periods.append(_format_bucket(cur, granularity))
    return periods


@dataclass
class _AggregatedSeries:
    buckets: list[date]
    values: list[float]
    product_name: str | None
    has_missing_gaps: bool
    missing_gap_count: int
    warnings: list[str]


def _validate_and_aggregate(
    request: DemandForecastRequest,
    records: list[DemandRecordInput],
) -> _AggregatedSeries:
    """Validate records and aggregate chronologically without silently zero-filling gaps."""
    seen_raw_keys: set[str] = set()
    duplicate_keys: list[str] = []
    bucket_totals: dict[date, float] = defaultdict(float)
    resolved_name = request.product_name

    for idx, rec in enumerate(records):
        if rec.product_id.strip() != request.product_id.strip():
            raise ForecastValidationError(
                f"Record {idx} product_id '{rec.product_id}' does not match requested '{request.product_id}'."
            )
        if not math.isfinite(rec.quantity):
            raise ForecastValidationError(f"Record {idx} quantity must be a finite number.")
        if rec.quantity < 0:
            raise ForecastValidationError(
                f"Record {idx} ({rec.date}) has negative quantity ({rec.quantity}); demand cannot be negative."
            )
        if not resolved_name and rec.product_name and rec.product_name.strip():
            resolved_name = rec.product_name.strip()

        parsed_date, raw_key = _parse_observation_date(rec.date, request.granularity)
        if raw_key in seen_raw_keys:
            duplicate_keys.append(raw_key)
        seen_raw_keys.add(raw_key)

        bucket = _bucket_start(parsed_date, request.granularity)
        bucket_totals[bucket] += float(rec.quantity)

    if duplicate_keys and not request.allow_duplicate_date_aggregation:
        sample = ", ".join(sorted(set(duplicate_keys))[:5])
        raise ForecastValidationError(
            f"Duplicate observation period(s) detected: {sample}. "
            "Deduplicate records or enable allow_duplicate_date_aggregation explicitly."
        )

    warnings: list[str] = []
    if duplicate_keys and request.allow_duplicate_date_aggregation:
        warnings.append(
            f"Aggregated {len(duplicate_keys)} duplicate raw date entry/entries by summing quantities."
        )

    sorted_buckets = sorted(bucket_totals.keys())
    if not sorted_buckets:
        return _AggregatedSeries(
            buckets=[],
            values=[],
            product_name=resolved_name,
            has_missing_gaps=False,
            missing_gap_count=0,
            warnings=warnings,
        )

    # Check continuity between consecutive buckets
    missing_buckets: list[date] = []
    for i in range(len(sorted_buckets) - 1):
        cursor = _next_bucket(sorted_buckets[i], request.granularity)
        while cursor < sorted_buckets[i + 1]:
            missing_buckets.append(cursor)
            cursor = _next_bucket(cursor, request.granularity)

    has_gaps = len(missing_buckets) > 0
    if has_gaps and request.missing_periods_as_zero:
        for mb in missing_buckets:
            bucket_totals[mb] = 0.0
        sorted_buckets = sorted(bucket_totals.keys())
        warnings.append(
            f"Filled {len(missing_buckets)} missing {request.granularity} period(s) with 0.0 demand "
            "as explicitly requested (missing_periods_as_zero=true)."
        )
        has_gaps = False
    elif has_gaps:
        warnings.append(
            f"Detected {len(missing_buckets)} missing or irregular {request.granularity} period(s) in history. "
            "Missing periods were NOT assumed to be zero demand."
        )

    values = [round(bucket_totals[b], 4) for b in sorted_buckets]
    return _AggregatedSeries(
        buckets=sorted_buckets,
        values=values,
        product_name=resolved_name,
        has_missing_gaps=has_gaps,
        missing_gap_count=len(missing_buckets),
        warnings=warnings,
    )


def _compute_uncertainty_from_residuals(
    residuals: list[float],
    horizon: int,
    step_scales: list[float],
    method_label: str,
) -> tuple[list[tuple[float | None, float | None]], UncertaintySummarySchema, bool]:
    """Build defensible empirical residual bounds or omit bounds when residuals are insufficient."""
    if len(residuals) < _MIN_RESIDUALS_FOR_BOUNDS:
        return (
            [(None, None)] * horizon,
            UncertaintySummarySchema(
                bounds_available=False,
                method=method_label,
                confidence_level=None,
                residual_std=None,
                note=(
                    f"Prediction bounds omitted: at least {_MIN_RESIDUALS_FOR_BOUNDS} historical "
                    f"in-sample residuals are required (available: {len(residuals)})."
                ),
            ),
            False,
        )

    std = float(np.std(np.asarray(residuals, dtype=float), ddof=1))
    if not math.isfinite(std) or std <= 1e-9:
        return (
            [(None, None)] * horizon,
            UncertaintySummarySchema(
                bounds_available=False,
                method=method_label,
                confidence_level=None,
                residual_std=0.0,
                note="Prediction bounds omitted: historical in-sample residuals have zero variance.",
            ),
            False,
        )

    return (
        [(scale * _Z_95 * std, scale * _Z_95 * std) for scale in step_scales],
        UncertaintySummarySchema(
            bounds_available=True,
            method=method_label,
            confidence_level=0.95,
            residual_std=round(std, 4),
            note="Approximate 95% bounds derived from empirical in-sample one-step residual standard deviation (clipped at 0.0).",
        ),
        True,
    )


def _moving_average_forecast(
    values: list[float],
    window: int,
    horizon: int,
    weighted: bool = False,
) -> tuple[list[float], list[float], list[float]]:
    """Compute Moving Average or Weighted Moving Average forecasts and in-sample residuals."""
    arr = np.asarray(values, dtype=float)
    weights = (
        np.arange(1, window + 1, dtype=float) / (window * (window + 1) / 2.0)
        if weighted
        else np.full(window, 1.0 / window, dtype=float)
    )
    point = float(np.dot(arr[-window:], weights))
    forecasts = [point] * horizon
    residuals = [
        float(arr[idx] - np.dot(arr[idx - window : idx], weights))
        for idx in range(window, len(arr))
    ]
    step_scales = [math.sqrt(float(step)) for step in range(1, horizon + 1)]
    return forecasts, residuals, step_scales


def _seasonal_naive_forecast(
    values: list[float],
    season_length: int,
    horizon: int,
) -> tuple[list[float], list[float], list[float]]:
    """Repeat the most recent seasonal cycle and compute seasonal residuals."""
    last_cycle = values[-season_length:]
    forecasts = [float(last_cycle[i % season_length]) for i in range(horizon)]
    residuals = [
        float(values[idx] - values[idx - season_length])
        for idx in range(season_length, len(values))
    ]
    step_scales = [math.sqrt(float((h // season_length) + 1)) for h in range(horizon)]
    return forecasts, residuals, step_scales


def _holt_winters_scipy_additive(
    values: list[float],
    season_length: int,
    horizon: int,
) -> tuple[list[float], list[float]]:
    """Additive Holt-Winters triple exponential smoothing via SciPy L-BFGS-B."""
    from scipy.optimize import minimize

    y = np.asarray(values, dtype=float)
    n = len(y)
    m = season_length

    # Classical additive initialization from first seasonal cycle
    init_level = float(np.mean(y[:m]))
    init_trend = float(np.mean((y[m : 2 * m] - y[:m]) / m)) if n >= 2 * m else 0.0
    init_seasonals = [float(y[i] - init_level) for i in range(m)]

    def _run_filter(alpha: float, beta: float, gamma: float) -> tuple[float, list[float], list[float]]:
        level = init_level
        trend = init_trend
        seasonals = list(init_seasonals)
        fitted_residuals: list[float] = []
        sse = 0.0

        for t in range(n):
            s_prev = seasonals[t % m]
            y_hat = level + trend + s_prev
            err = float(y[t] - y_hat)
            fitted_residuals.append(err)
            sse += err * err

            prev_level = level
            level = alpha * (float(y[t]) - s_prev) + (1.0 - alpha) * (level + trend)
            trend = beta * (level - prev_level) + (1.0 - beta) * trend
            seasonals[t % m] = gamma * (float(y[t]) - level) + (1.0 - gamma) * s_prev

        preds = [
            float(level + (h + 1) * trend + seasonals[(n + h) % m])
            for h in range(horizon)
        ]
        return sse, preds, fitted_residuals

    res = minimize(
        lambda params: _run_filter(float(params[0]), float(params[1]), float(params[2]))[0],
        x0=[0.3, 0.1, 0.2],
        bounds=[(0.05, 0.95), (0.01, 0.5), (0.05, 0.95)],
        method="L-BFGS-B",
    )
    alpha, beta, gamma = [float(v) for v in res.x]
    _, forecasts, residuals = _run_filter(alpha, beta, gamma)
    return forecasts, residuals


def _holt_winters_forecast(
    values: list[float],
    season_length: int,
    horizon: int,
) -> tuple[list[float], list[float], list[float]]:
    """Run Holt-Winters additive exponential smoothing using statsmodels or scipy."""
    if importlib.util.find_spec("statsmodels") is not None:
        from statsmodels.tsa.holtwinters import ExponentialSmoothing

        model = ExponentialSmoothing(
            np.asarray(values, dtype=float),
            trend="add",
            seasonal="add",
            seasonal_periods=season_length,
            initialization_method="estimated",
        ).fit(optimized=True)
        forecasts = [float(v) for v in model.forecast(horizon)]
        residuals = [float(v) for v in (np.asarray(values, dtype=float) - np.asarray(model.fittedvalues, dtype=float))]
    else:
        forecasts, residuals = _holt_winters_scipy_additive(values, season_length, horizon)

    step_scales = [math.sqrt(float(step)) for step in range(1, horizon + 1)]
    return forecasts, residuals, step_scales


class DemandForecastingService:
    """Validates historical demand, selects safe forecasting methods, and returns explainable output."""

    def __init__(
        self,
        settings: Settings | None = None,
        history_provider: BaseHistoricalDemandProvider | None = None,
        holt_winters_checker: Any | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._history_provider = history_provider
        self._holt_winters_available = (
            holt_winters_checker
            if holt_winters_checker is not None
            else default_holt_winters_available
        )

    @property
    def is_holt_winters_available(self) -> bool:
        return bool(self._holt_winters_available())

    @property
    def is_express_history_configured(self) -> bool:
        return self._history_provider is not None and self._history_provider.is_configured

    def get_status(self) -> dict[str, Any]:
        """Return read-only status metadata for GET /api/v1/forecast/status."""
        methods = ["moving_average", "weighted_moving_average", "seasonal_naive"]
        if self.is_holt_winters_available:
            methods.append("holt_winters")
        return {
            "service": "forecasting",
            "status": "ok",
            "supported_methods": methods,
            "holt_winters_available": self.is_holt_winters_available,
            "express_history_configured": self.is_express_history_configured,
            "decision_support_only": True,
            "message": (
                "Demand forecasting module is active (decision-support only). "
                + (
                    "Express historical demand endpoint is configured."
                    if self.is_express_history_configured
                    else "Express historical demand endpoint is not configured yet; "
                    "pass historical_records directly or configure EXPRESS_DEMAND_HISTORY_ENDPOINT."
                )
            ),
        }

    def forecast(
        self,
        request: DemandForecastRequest,
        auth_context: ExpressAuthContext | None = None,
    ) -> DemandForecastResponse:
        """Generate an explainable demand forecast with strict sufficiency and boundary safeguards."""
        now_utc = datetime.now(timezone.utc)
        if request.forecast_horizon > self._settings.forecast_max_horizon:
            raise ForecastValidationError(
                f"forecast_horizon ({request.forecast_horizon}) exceeds configured maximum ({self._settings.forecast_max_horizon})."
            )

        records = request.historical_records
        warnings: list[str] = []
        if records is None:
            if self._history_provider is None:
                return self._express_unavailable_response(
                    request=request,
                    message="Historical demand provider is not configured on this service.",
                    generated_at=now_utc,
                )
            fetch_outcome = self._history_provider.fetch_history(
                product_id=request.product_id,
                granularity=request.granularity,
                auth_context=auth_context or ExpressAuthContext(),
            )
            if not fetch_outcome.available:
                return self._express_unavailable_response(
                    request=request,
                    message=fetch_outcome.message,
                    generated_at=now_utc,
                )
            records = fetch_outcome.records

        aggregated = _validate_and_aggregate(request=request, records=records)
        warnings.extend(aggregated.warnings)

        n_obs = len(aggregated.values)
        season_len = request.season_length or _default_season_length(request.granularity)
        ma_window = request.moving_average_window or self._settings.forecast_default_ma_window
        min_ma = max(self._settings.forecast_min_observations_ma, ma_window)
        min_seasonal = season_len * self._settings.forecast_min_seasonal_cycles
        min_hw = max(min_seasonal, season_len + 4)

        selected_method, required_min, reject_reason = self._select_method(
            requested=request.method,
            n_obs=n_obs,
            min_ma=min_ma,
            min_seasonal=min_seasonal,
            min_hw=min_hw,
            has_missing_gaps=aggregated.has_missing_gaps,
            warnings=warnings,
        )

        if selected_method is None:
            return DemandForecastResponse(
                product_id=request.product_id,
                product_name=aggregated.product_name,
                status="insufficient_data",
                forecast_method=None,
                granularity=request.granularity,
                forecast_horizon=request.forecast_horizon,
                historical_observations=n_obs,
                required_minimum_observations=required_min,
                forecast=[],
                confidence_or_uncertainty=UncertaintySummarySchema(
                    bounds_available=False,
                    method="none",
                    confidence_level=None,
                    residual_std=None,
                    note="Forecast not generated due to insufficient historical data.",
                ),
                explanation=reject_reason,
                warnings=warnings,
                decision_support_only=True,
                generated_at=now_utc,
            )

        raw_preds, residuals, step_scales, actual_method = self._execute_method(
            method=selected_method,
            values=aggregated.values,
            window=ma_window,
            season_length=season_len,
            horizon=request.forecast_horizon,
            warnings=warnings,
        )

        deltas, uncertainty, has_bounds = _compute_uncertainty_from_residuals(
            residuals=residuals,
            horizon=request.forecast_horizon,
            step_scales=step_scales,
            method_label=actual_method,
        )

        future_labels = _future_periods(
            last_bucket=aggregated.buckets[-1],
            granularity=request.granularity,
            horizon=request.forecast_horizon,
        )

        periods_out: list[ForecastPeriodSchema] = []
        any_clipped = False
        for period_label, raw_val, (d_low, d_high) in zip(future_labels, raw_preds, deltas):
            clipped = raw_val < 0.0
            if clipped:
                any_clipped = True
            pred_val = round(max(0.0, raw_val), 4)
            low_val = round(max(0.0, raw_val - d_low), 4) if (has_bounds and d_low is not None) else None
            high_val = round(max(0.0, raw_val + d_high), 4) if (has_bounds and d_high is not None) else None
            periods_out.append(
                ForecastPeriodSchema(
                    period=period_label,
                    predicted_demand=pred_val,
                    lower_bound=low_val,
                    upper_bound=high_val,
                    clipped_from_negative=clipped,
                )
            )

        if any_clipped:
            warnings.append(
                "One or more raw forecast values were negative due to downward trend extrapolation and were clipped to 0.0."
            )

        if all(v == 0.0 for v in aggregated.values):
            warnings.append(
                "All historical demand observations are zero; forecast remains 0.0 with no variance."
            )

        explanation = self._build_explanation(
            method=actual_method,
            n_obs=n_obs,
            granularity=request.granularity,
            horizon=request.forecast_horizon,
            window=ma_window,
            season_length=season_len,
            any_clipped=any_clipped,
        )

        return DemandForecastResponse(
            product_id=request.product_id,
            product_name=aggregated.product_name,
            status="ok",
            forecast_method=actual_method,
            granularity=request.granularity,
            forecast_horizon=request.forecast_horizon,
            historical_observations=n_obs,
            required_minimum_observations=required_min,
            forecast=periods_out,
            confidence_or_uncertainty=uncertainty,
            explanation=explanation,
            warnings=warnings,
            decision_support_only=True,
            generated_at=now_utc,
        )

    def _select_method(
        self,
        requested: str,
        n_obs: int,
        min_ma: int,
        min_seasonal: int,
        min_hw: int,
        has_missing_gaps: bool,
        warnings: list[str],
    ) -> tuple[str | None, int, str]:
        """Select the best defensible method or explain why history is insufficient."""
        if requested == "moving_average":
            if n_obs < min_ma:
                return (
                    None,
                    min_ma,
                    f"Insufficient history for moving_average: {n_obs} observation(s) available, at least {min_ma} required.",
                )
            return "moving_average", min_ma, ""

        if requested == "weighted_moving_average":
            if n_obs < min_ma:
                return (
                    None,
                    min_ma,
                    f"Insufficient history for weighted_moving_average: {n_obs} observation(s) available, at least {min_ma} required.",
                )
            return "weighted_moving_average", min_ma, ""

        if requested == "seasonal_naive":
            if has_missing_gaps:
                return (
                    None,
                    min_seasonal,
                    "Cannot apply seasonal_naive when historical periods contain un-filled gaps; "
                    "seasonal lags require continuous regular periods.",
                )
            if n_obs < min_seasonal:
                return (
                    None,
                    min_seasonal,
                    f"Insufficient history for seasonal_naive: {n_obs} observation(s) available, "
                    f"at least {min_seasonal} required ({self._settings.forecast_min_seasonal_cycles} complete seasonal cycles).",
                )
            return "seasonal_naive", min_seasonal, ""

        if requested == "holt_winters":
            if not self.is_holt_winters_available:
                return (
                    None,
                    min_hw,
                    "Holt-Winters Exponential Smoothing dependency (statsmodels or scipy) is unavailable in this environment.",
                )
            if has_missing_gaps:
                return (
                    None,
                    min_hw,
                    "Cannot apply holt_winters when historical periods contain un-filled gaps.",
                )
            if n_obs < min_hw:
                return (
                    None,
                    min_hw,
                    f"Insufficient history for holt_winters: {n_obs} observation(s) available, "
                    f"at least {min_hw} required.",
                )
            return "holt_winters", min_hw, ""

        # Automatic method selection ("auto")
        if n_obs < min_ma:
            return (
                None,
                min_ma,
                f"Insufficient history for demand forecasting: {n_obs} observation(s) available, "
                f"at least {min_ma} required.",
            )

        if not has_missing_gaps and n_obs >= min_hw and self.is_holt_winters_available:
            return "holt_winters", min_hw, ""

        if not has_missing_gaps and n_obs >= min_seasonal:
            if not self.is_holt_winters_available:
                warnings.append(
                    "Holt-Winters dependency unavailable; selected seasonal_naive over complete seasonal cycles."
                )
            return "seasonal_naive", min_seasonal, ""

        if has_missing_gaps:
            warnings.append(
                "Seasonal methods were skipped because missing periods are present and missing_periods_as_zero=false."
            )

        if n_obs >= max(min_ma, 4):
            return "weighted_moving_average", min_ma, ""

        return "moving_average", min_ma, ""

    def _execute_method(
        self,
        method: str,
        values: list[float],
        window: int,
        season_length: int,
        horizon: int,
        warnings: list[str],
    ) -> tuple[list[float], list[float], list[float], str]:
        if method == "moving_average":
            preds, resids, scales = _moving_average_forecast(values, window, horizon, weighted=False)
            return preds, resids, scales, "moving_average"

        if method == "weighted_moving_average":
            preds, resids, scales = _moving_average_forecast(values, window, horizon, weighted=True)
            return preds, resids, scales, "weighted_moving_average"

        if method == "seasonal_naive":
            preds, resids, scales = _seasonal_naive_forecast(values, season_length, horizon)
            return preds, resids, scales, "seasonal_naive"

        # holt_winters with safe fallback to seasonal_naive if numerical optimization fails
        try:
            preds, resids, scales = _holt_winters_forecast(values, season_length, horizon)
            return preds, resids, scales, "holt_winters"
        except Exception as exc:
            warnings.append(
                f"Holt-Winters smoothing failed to converge ({type(exc).__name__}); fell back to seasonal_naive."
            )
            preds, resids, scales = _seasonal_naive_forecast(values, season_length, horizon)
            return preds, resids, scales, "seasonal_naive"

    @staticmethod
    def _build_explanation(
        method: str,
        n_obs: int,
        granularity: ForecastGranularity,
        horizon: int,
        window: int,
        season_length: int,
        any_clipped: bool,
    ) -> str:
        if method == "moving_average":
            base = (
                f"Generated a {horizon}-period {granularity} forecast using Moving Average "
                f"(window={window}) across {n_obs} historical observations."
            )
        elif method == "weighted_moving_average":
            base = (
                f"Generated a {horizon}-period {granularity} forecast using Weighted Moving Average "
                f"(window={window}, linear recency weights) across {n_obs} historical observations."
            )
        elif method == "seasonal_naive":
            base = (
                f"Generated a {horizon}-period {granularity} forecast using Seasonal Naive "
                f"(season_length={season_length}) across {n_obs} historical observations."
            )
        else:
            base = (
                f"Generated a {horizon}-period {granularity} forecast using Holt-Winters additive "
                f"Exponential Smoothing (season_length={season_length}) across {n_obs} historical observations."
            )
        if any_clipped:
            base += " Negative extrapolated demand values were clipped to 0.0."
        return base + " Decision-support estimate only; no inventory or production orders were modified."

    @staticmethod
    def _express_unavailable_response(
        request: DemandForecastRequest,
        message: str,
        generated_at: datetime,
    ) -> DemandForecastResponse:
        return DemandForecastResponse(
            product_id=request.product_id,
            product_name=request.product_name,
            status="express_unavailable",
            forecast_method=None,
            granularity=request.granularity,
            forecast_horizon=request.forecast_horizon,
            historical_observations=0,
            required_minimum_observations=0,
            forecast=[],
            confidence_or_uncertainty=UncertaintySummarySchema(
                bounds_available=False,
                method="none",
                confidence_level=None,
                residual_std=None,
                note="Forecast unavailable because Express historical demand endpoint is not configured.",
            ),
            explanation=message,
            warnings=[message],
            decision_support_only=True,
            generated_at=generated_at,
        )


def build_forecasting_service(settings: Settings | None = None) -> DemandForecastingService:
    """Construct a DemandForecastingService wired to ExpressApiClient."""
    app_settings = settings or get_settings()
    express_client = ExpressApiClient(settings=app_settings)
    history_provider = ExpressHistoricalDemandProvider(
        express_client=express_client,
        settings=app_settings,
    )
    return DemandForecastingService(
        settings=app_settings,
        history_provider=history_provider,
    )
