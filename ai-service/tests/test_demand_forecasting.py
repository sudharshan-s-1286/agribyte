"""Comprehensive Phase 7 tests for Demand Forecasting algorithms, validation, and FastAPI endpoints."""

from datetime import date, timedelta
import json
from pathlib import Path

from fastapi.testclient import TestClient
import httpx
import pytest

from app.config import Settings
from app.main import create_app
from app.schemas.forecasting import DemandForecastRequest, DemandRecordInput
from app.services.express_client import ExpressApiClient
from app.services.forecasting_service import (
    DemandForecastingService,
    ExpressHistoricalDemandProvider,
)


def _monthly_records(
    quantities: list[float],
    start_year: int = 2025,
    start_month: int = 1,
    product_id: str = "PROD-COTTON-01",
    product_name: str = "Handloom Cotton Fabric",
) -> list[dict]:
    records = []
    y, m = start_year, start_month
    for qty in quantities:
        records.append(
            {
                "product_id": product_id,
                "product_name": product_name,
                "date": f"{y:04d}-{m:02d}",
                "quantity": qty,
                "category": "cotton",
            }
        )
        m += 1
        if m > 12:
            m = 1
            y += 1
    return records


def _daily_records(
    quantities: list[float],
    start: date = date(2026, 1, 1),
    product_id: str = "PROD-SILK-02",
) -> list[dict]:
    return [
        {
            "product_id": product_id,
            "date": (start + timedelta(days=i)).isoformat(),
            "quantity": qty,
        }
        for i, qty in enumerate(quantities)
    ]


def test_moving_average_and_weighted_moving_average_math() -> None:
    """Moving Average and Weighted Moving Average must compute exact deterministic forecasts."""
    client = TestClient(create_app(Settings(_env_file=None, internal_api_key="test-internal-key")), headers={"X-Internal-API-Key": "test-internal-key"})
    # History with 8 points so rolling residuals >= 4 and uncertainty bounds are defensible
    history = _monthly_records([10, 12, 14, 16, 18, 20, 22, 24])

    ma_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "forecast_horizon": 2,
            "method": "moving_average",
            "moving_average_window": 3,
            "historical_records": history,
        },
    )
    assert ma_resp.status_code == 200
    ma = ma_resp.json()
    assert ma["status"] == "ok"
    assert ma["forecast_method"] == "moving_average"
    assert ma["product_name"] == "Handloom Cotton Fabric"
    assert ma["historical_observations"] == 8
    assert ma["decision_support_only"] is True
    assert "generated_at" in ma
    # Last 3 values: (20 + 22 + 24) / 3 = 22.0
    assert [p["predicted_demand"] for p in ma["forecast"]] == [22.0, 22.0]
    assert [p["period"] for p in ma["forecast"]] == ["2025-09", "2025-10"]
    # Constant residuals (error=4.0 every step) -> std = 0 -> bounds honestly omitted
    assert ma["confidence_or_uncertainty"]["bounds_available"] is False

    wma_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "forecast_horizon": 2,
            "method": "weighted_moving_average",
            "moving_average_window": 3,
            "historical_records": _monthly_records([10, 15, 12, 20, 18, 26, 20, 30]),
        },
    )
    assert wma_resp.status_code == 200
    wma = wma_resp.json()
    assert wma["forecast_method"] == "weighted_moving_average"
    # Last 3: (1*26 + 2*20 + 3*30) / 6 = (26 + 40 + 90) / 6 = 26.0
    assert wma["forecast"][0]["predicted_demand"] == 26.0
    assert wma["confidence_or_uncertainty"]["bounds_available"] is True
    assert wma["forecast"][0]["lower_bound"] is not None
    assert wma["forecast"][0]["upper_bound"] > wma["forecast"][0]["predicted_demand"]


def test_seasonal_naive_weekly_and_monthly_aggregation() -> None:
    """Seasonal Naive must repeat seasonal cycles and support weekly/monthly aggregation."""
    client = TestClient(create_app(Settings(_env_file=None, internal_api_key="test-internal-key")), headers={"X-Internal-API-Key": "test-internal-key"})
    # 8 weekly observations (2 complete 4-week cycles)
    weekly_data = []
    start = date(2026, 1, 5)  # Monday
    cycle = [40.0, 55.0, 70.0, 45.0]
    for week_idx in range(8):
        # Provide 2 distinct days inside each week to verify weekly aggregation
        d1 = start + timedelta(days=week_idx * 7)
        d2 = d1 + timedelta(days=2)
        val = cycle[week_idx % 4]
        weekly_data.append({"product_id": "PROD-SAREE-01", "date": d1.isoformat(), "quantity": val * 0.4})
        weekly_data.append({"product_id": "PROD-SAREE-01", "date": d2.isoformat(), "quantity": val * 0.6})

    resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-SAREE-01",
            "granularity": "weekly",
            "forecast_horizon": 4,
            "method": "seasonal_naive",
            "season_length": 4,
            "historical_records": weekly_data,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["forecast_method"] == "seasonal_naive"
    assert data["historical_observations"] == 8
    assert [p["predicted_demand"] for p in data["forecast"]] == [40.0, 55.0, 70.0, 45.0]


def test_holt_winters_and_negative_prediction_clipping() -> None:
    """Holt-Winters must fit seasonal+trend series and clip negative extrapolations to 0.0."""
    client = TestClient(create_app(Settings(_env_file=None, internal_api_key="test-internal-key")), headers={"X-Internal-API-Key": "test-internal-key"})
    # 24 monthly points (2 complete 12-month cycles) with clear seasonal peaks + upward trend
    base_season = [20, 22, 25, 30, 40, 50, 45, 35, 28, 60, 75, 40]
    series = [float(v + idx * 1.5) for idx, v in enumerate(base_season * 2)]

    hw_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-FESTIVE-01",
            "granularity": "monthly",
            "forecast_horizon": 6,
            "method": "auto",
            "historical_records": _monthly_records(series, start_year=2024, product_id="PROD-FESTIVE-01"),
        },
    )
    assert hw_resp.status_code == 200
    hw = hw_resp.json()
    assert hw["status"] == "ok"
    assert hw["forecast_method"] == "holt_winters"
    assert len(hw["forecast"]) == 6
    assert all(p["predicted_demand"] >= 0.0 for p in hw["forecast"])
    assert hw["confidence_or_uncertainty"]["bounds_available"] is True

    # Steep downward daily trend pushing raw Holt-Winters extrapolation below 0 -> must clip to 0.0
    declining_daily = [
        float(max(0.0, 60.0 - i * 3.5 + (4.0 if i % 7 in (5, 6) else 0.0)))
        for i in range(21)
    ]
    clip_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-SILK-02",
            "granularity": "daily",
            "forecast_horizon": 10,
            "method": "holt_winters",
            "season_length": 7,
            "historical_records": _daily_records(declining_daily),
        },
    )
    assert clip_resp.status_code == 200
    clip_data = clip_resp.json()
    assert clip_data["status"] == "ok"
    assert all(p["predicted_demand"] >= 0.0 for p in clip_data["forecast"])
    assert any(p["clipped_from_negative"] for p in clip_data["forecast"])
    assert any("clipped to 0.0" in w.lower() for w in clip_data["warnings"])


def test_insufficient_data_and_missing_holt_winters_dependency_safeguards() -> None:
    """Insufficient history must return insufficient_data cleanly without fabricating predictions."""
    client = TestClient(create_app(Settings(_env_file=None, internal_api_key="test-internal-key")), headers={"X-Internal-API-Key": "test-internal-key"})

    # Too few observations for any forecast (< 3)
    too_short = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "forecast_horizon": 3,
            "method": "auto",
            "historical_records": _monthly_records([10.0, 14.0]),
        },
    )
    assert too_short.status_code == 200
    short_json = too_short.json()
    assert short_json["status"] == "insufficient_data"
    assert short_json["forecast"] == []
    assert short_json["forecast_method"] is None
    assert short_json["historical_observations"] == 2
    assert short_json["required_minimum_observations"] == 3
    assert "insufficient" in short_json["explanation"].lower()

    # Too few cycles for seasonal_naive (needs 24 for monthly, only 12 provided)
    not_enough_seasons = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "forecast_horizon": 3,
            "method": "seasonal_naive",
            "historical_records": _monthly_records([10.0] * 12),
        },
    )
    assert not_enough_seasons.status_code == 200
    ns_json = not_enough_seasons.json()
    assert ns_json["status"] == "insufficient_data"
    assert ns_json["required_minimum_observations"] == 24

    # When Holt-Winters dependency is unavailable, auto falls back to seasonal_naive
    svc_no_hw = DemandForecastingService(
        settings=Settings(_env_file=None),
        holt_winters_checker=lambda: False,
    )
    assert svc_no_hw.get_status()["holt_winters_available"] is False
    fallback = svc_no_hw.forecast(
        DemandForecastRequest(
            product_id="PROD-COTTON-01",
            granularity="monthly",
            forecast_horizon=3,
            method="auto",
            historical_records=[
                DemandRecordInput(**r) for r in _monthly_records([10.0, 20.0] * 12)
            ],
        )
    )
    assert fallback.status == "ok"
    assert fallback.forecast_method == "seasonal_naive"
    assert any("unavailable" in w.lower() for w in fallback.warnings)


def test_missing_periods_duplicates_negative_invalid_zero_and_horizon_validation() -> None:
    """Validate missing period rules, duplicate periods, negative quantities, zero history, and bounds."""
    client = TestClient(create_app(Settings(_env_file=None, internal_api_key="test-internal-key")), headers={"X-Internal-API-Key": "test-internal-key"})

    # Missing period (Feb skipped): must NOT silently fill zero when missing_periods_as_zero=False
    gap_records = [
        {"product_id": "PROD-COTTON-01", "date": "2025-01", "quantity": 10},
        {"product_id": "PROD-COTTON-01", "date": "2025-03", "quantity": 20},
        {"product_id": "PROD-COTTON-01", "date": "2025-04", "quantity": 30},
    ]
    gap_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "method": "auto",
            "historical_records": gap_records,
        },
    )
    assert gap_resp.status_code == 200
    gap_json = gap_resp.json()
    assert gap_json["status"] == "ok"
    assert gap_json["historical_observations"] == 3
    assert gap_json["forecast"][0]["predicted_demand"] == 20.0
    assert any("not assumed to be zero" in w.lower() for w in gap_json["warnings"])

    # Explicit missing_periods_as_zero=True fills Feb with 0.0 (4 observations)
    zero_fill_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "method": "moving_average",
            "moving_average_window": 3,
            "missing_periods_as_zero": True,
            "historical_records": gap_records,
        },
    )
    assert zero_fill_resp.status_code == 200
    zf_json = zero_fill_resp.json()
    assert zf_json["historical_observations"] == 4
    # Last 3 periods: Feb=0, Mar=20, Apr=30 -> 50/3 = 16.6667
    assert zf_json["forecast"][0]["predicted_demand"] == 16.6667

    # Duplicate period rejection (422)
    dup_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "historical_records": [
                {"product_id": "PROD-COTTON-01", "date": "2025-01", "quantity": 10},
                {"product_id": "PROD-COTTON-01", "date": "2025-01", "quantity": 15},
                {"product_id": "PROD-COTTON-01", "date": "2025-02", "quantity": 20},
            ],
        },
    )
    assert dup_resp.status_code == 422
    assert "duplicate" in dup_resp.json()["detail"].lower()

    # Negative demand rejection (422)
    neg_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "historical_records": _monthly_records([10.0, -5.0, 20.0]),
        },
    )
    assert neg_resp.status_code == 422
    assert "negative" in neg_resp.json()["detail"].lower()

    # Invalid date & mismatched product_id (422)
    bad_date_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "daily",
            "historical_records": [{"product_id": "PROD-COTTON-01", "date": "2025-01", "quantity": 10}],
        },
    )
    assert bad_date_resp.status_code == 422

    mismatch_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-COTTON-01",
            "granularity": "monthly",
            "historical_records": [{"product_id": "OTHER-SKU", "date": "2025-01", "quantity": 10}],
        },
    )
    assert mismatch_resp.status_code == 422

    # Horizon validation (0 and > 36)
    bad_horizon = client.post(
        "/api/v1/forecast/demand",
        json={"product_id": "PROD-COTTON-01", "forecast_horizon": 0, "historical_records": _monthly_records([1, 2, 3])},
    )
    assert bad_horizon.status_code == 422

    # All-zero demand history
    zero_resp = client.post(
        "/api/v1/forecast/demand",
        json={
            "product_id": "PROD-ZERO",
            "granularity": "monthly",
            "forecast_horizon": 2,
            "historical_records": _monthly_records([0.0, 0.0, 0.0, 0.0, 0.0], product_id="PROD-ZERO"),
        },
    )
    assert zero_resp.status_code == 200
    z_json = zero_resp.json()
    assert [p["predicted_demand"] for p in z_json["forecast"]] == [0.0, 0.0]
    assert z_json["confidence_or_uncertainty"]["bounds_available"] is False


def test_forecast_status_and_express_history_integration_paths() -> None:
    """Verify GET /api/v1/forecast/status, unconfigured 503, and mocked Express fetch."""
    # Unconfigured Express endpoint -> 503 express_unavailable when historical_records omitted
    unconf_client = TestClient(create_app(Settings(_env_file=None, internal_api_key="test-internal-key")), headers={"X-Internal-API-Key": "test-internal-key"})
    status_resp = unconf_client.get("/api/v1/forecast/status")
    assert status_resp.status_code == 200
    status_data = status_resp.json()
    assert status_data["service"] == "forecasting"
    assert status_data["express_history_configured"] is False
    assert status_data["decision_support_only"] is True

    unavail_resp = unconf_client.post(
        "/api/v1/forecast/demand",
        json={"product_id": "PROD-COTTON-01", "granularity": "monthly", "forecast_horizon": 2},
    )
    assert unavail_resp.status_code == 503
    assert unavail_resp.json()["status"] == "express_unavailable"

    # Mocked Express historical demand fetch with auth forwarding & error handling
    captured_headers: list[dict[str, str]] = []

    def express_handler(request: httpx.Request) -> httpx.Response:
        captured_headers.append(dict(request.headers))
        auth = request.headers.get("authorization", "")
        if auth == "Bearer bad-token":
            return httpx.Response(401, json={"error": "unauthorized"})
        if auth == "Bearer forbidden-token":
            return httpx.Response(403, json={"error": "forbidden"})
        if request.url.params.get("product_id") == "ERR-500":
            return httpx.Response(500, json={"error": "server error"})
        return httpx.Response(
            200,
            json={"records": _monthly_records([10.0, 12.0, 14.0, 16.0], product_id="PROD-EXP-1")},
        )

    settings = Settings(
        _env_file=None,
        internal_api_key="service-secret",
        express_api_base_url="http://express-mock.local:5000",
        express_demand_history_endpoint="/fixture/demand-history",
    )
    app = create_app(settings)
    app.state.forecasting_service = DemandForecastingService(
        settings=settings,
        history_provider=ExpressHistoricalDemandProvider(
            express_client=ExpressApiClient(
                base_url=settings.express_api_base_url,
                http_client=httpx.Client(transport=httpx.MockTransport(express_handler)),
                settings=settings,
            ),
            settings=settings,
        ),
    )
    client = TestClient(app, headers={"X-Internal-API-Key": "service-secret"})

    assert client.get("/api/v1/forecast/status").json()["express_history_configured"] is True

    ok_resp = client.post(
        "/api/v1/forecast/demand",
        headers={"Authorization": "Bearer manager-jwt"},
        json={"product_id": "PROD-EXP-1", "granularity": "monthly", "forecast_horizon": 2},
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json()["status"] == "ok"
    assert captured_headers[0]["authorization"] == "Bearer manager-jwt"
    assert captured_headers[0]["x-internal-api-key"] == "service-secret"

    assert (
        client.post(
            "/api/v1/forecast/demand",
            headers={"Authorization": "Bearer bad-token"},
            json={"product_id": "PROD-EXP-1"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/v1/forecast/demand",
            headers={"Authorization": "Bearer forbidden-token"},
            json={"product_id": "PROD-EXP-1"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/forecast/demand",
            headers={"Authorization": "Bearer manager-jwt"},
            json={"product_id": "ERR-500"},
        ).status_code
        == 502
    )
