"""Demand forecasting API router (Phase 7 decision-support endpoints)."""

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from app.config import Settings
from app.dependencies import (
    get_app_settings,
    get_forecasting_service,
    verify_internal_api_key,
)
from app.schemas.forecasting import (
    DemandForecastRequest,
    DemandForecastResponse,
    ForecastingStatusResponse,
)
from app.services.express_client import ExpressAuthContext
from app.services.forecasting_service import (
    DemandForecastingService,
    ForecastExpressAuthError,
    ForecastExpressForbiddenError,
    ForecastExpressUpstreamError,
    ForecastValidationError,
)

router = APIRouter(
    prefix="/api/v1/forecast",
    tags=["Forecasting"],
)


@router.get(
    "/status",
    response_model=ForecastingStatusResponse,
    summary="Get demand forecasting module readiness status",
    dependencies=[Depends(verify_internal_api_key)],
)
def get_forecasting_status(
    forecasting_service: DemandForecastingService = Depends(get_forecasting_service),
) -> ForecastingStatusResponse:
    """Return read-only status, supported methods, and Express history config state."""
    return ForecastingStatusResponse(**forecasting_service.get_status())


@router.post(
    "/demand",
    response_model=DemandForecastResponse,
    summary="Forecast future product demand from historical sales/order data",
    dependencies=[Depends(verify_internal_api_key)],
)
def forecast_product_demand(
    payload: DemandForecastRequest,
    authorization: str | None = Header(default=None),
    x_internal_api_key: str | None = Header(default=None),
    settings: Settings = Depends(get_app_settings),
    forecasting_service: DemandForecastingService = Depends(get_forecasting_service),
) -> DemandForecastResponse | JSONResponse:
    """Validate historical demand records and produce an explainable decision-support forecast."""
    outbound_internal_key = (settings.internal_api_key or x_internal_api_key or "").strip()
    auth_context = ExpressAuthContext(
        authorization_header=(authorization or "").strip(),
        internal_api_key=outbound_internal_key,
    )

    try:
        result = forecasting_service.forecast(
            request=payload,
            auth_context=auth_context,
        )
    except ForecastValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except ForecastExpressAuthError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc
    except ForecastExpressForbiddenError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except ForecastExpressUpstreamError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    if result.status == "express_unavailable":
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=jsonable_encoder(result),
        )

    return result
