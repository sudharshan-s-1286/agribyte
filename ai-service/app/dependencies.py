"""FastAPI dependencies for internal API key authorization and service injection."""

import secrets

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import APIKeyHeader

from app.config import Settings, get_settings
from app.services.forecasting_service import (
    DemandForecastingService,
    build_forecasting_service,
)
from app.services.llm_service import BaseLLMProvider, create_llm_provider
from app.services.rag_service import RAGService, build_rag_service
from app.services.vision_service import FabricDefectVisionService

_internal_api_key_header = APIKeyHeader(
    name="X-Internal-API-Key",
    auto_error=False,
)


def get_app_settings(request: Request) -> Settings:
    """Resolve active Settings from app state or cached defaults."""
    state_settings = getattr(request.app.state, "settings", None)
    if isinstance(state_settings, Settings):
        return state_settings
    return get_settings()


def verify_internal_api_key(
    request: Request,
    provided_key: str | None = Depends(_internal_api_key_header),
) -> str:
    """Enforce the configured internal API key for internal endpoints."""
    settings = get_app_settings(request)
    expected_key = settings.internal_api_key.strip()

    if not expected_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Internal API key is not configured on the AI service. "
                "Set INTERNAL_API_KEY to enable protected endpoints."
            ),
        )

    if not provided_key or not provided_key.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing X-Internal-API-Key header.",
        )

    if not secrets.compare_digest(provided_key.strip(), expected_key):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid internal API key.",
        )

    return expected_key


def get_rag_service(request: Request) -> RAGService:
    """Return the app-scoped RAGService instance, creating it lazily if absent."""
    rag_service = getattr(request.app.state, "rag_service", None)
    if isinstance(rag_service, RAGService):
        return rag_service

    settings = get_app_settings(request)
    rag_service = build_rag_service(settings)
    request.app.state.rag_service = rag_service
    return rag_service


def get_llm_provider(request: Request) -> BaseLLMProvider:
    """Return the active LLM provider from explicit app-state override or RAGService."""
    state_provider = getattr(request.app.state, "llm_provider", None)
    if isinstance(state_provider, BaseLLMProvider):
        return state_provider

    rag_service = getattr(request.app.state, "rag_service", None)
    if isinstance(rag_service, RAGService):
        return rag_service.llm_provider

    return create_llm_provider(get_app_settings(request))


def get_vision_service(request: Request) -> FabricDefectVisionService:
    """Return the app-scoped FabricDefectVisionService instance, creating it lazily if absent."""
    vision_service = getattr(request.app.state, "vision_service", None)
    if isinstance(vision_service, FabricDefectVisionService):
        return vision_service

    settings = get_app_settings(request)
    vision_service = FabricDefectVisionService(settings=settings)
    request.app.state.vision_service = vision_service
    return vision_service


def get_forecasting_service(request: Request) -> DemandForecastingService:
    """Return the app-scoped DemandForecastingService instance, creating it lazily if absent."""
    forecasting_service = getattr(request.app.state, "forecasting_service", None)
    if isinstance(forecasting_service, DemandForecastingService):
        return forecasting_service

    settings = get_app_settings(request)
    forecasting_service = build_forecasting_service(settings=settings)
    request.app.state.forecasting_service = forecasting_service
    return forecasting_service
