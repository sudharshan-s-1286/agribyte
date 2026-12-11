"""AgriByte FastAPI service. Stateless, optional, database-free.

Endpoints: `GET /health`, protected internal ping, and the protected
deterministic `POST /v1/inventory/recommend` (M4 procurement mirror; **no
forecasting, no machine learning**). No MongoDB. No browser CORS. All keyed
routes require `X-Internal-Key`. Independently runnable:

    uvicorn app.main:app --host 0.0.0.0 --port $PORT
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from . import __version__
from .config import Settings, get_settings
from .routers.health import router as health_router
from .routers.internal import router as internal_router
from .routers.inventory import router as inventory_router
from .routers import chatbot, documents, forecasting, quality
from .services.forecasting_service import build_forecasting_service
from .services.llm_service import create_llm_provider
from .services.rag_service import build_rag_service
from .services.vision_service import FabricDefectVisionService


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    logging.basicConfig(level=settings.log_level.upper(), format="%(levelname)s %(name)s %(message)s")

    app = FastAPI(
        title="AgriByte AI Service",
        version=settings.app_version or __version__,
        docs_url=None,  # don't expose interactive docs; internal service
        redoc_url=None,
        openapi_url=None,
    )
    app.state.settings = settings
    app.state.rag_service = build_rag_service(
        settings,
        llm_provider=create_llm_provider(settings),
    )
    app.state.vision_service = FabricDefectVisionService(settings=settings)
    app.state.forecasting_service = build_forecasting_service(settings=settings)

    app.include_router(health_router)
    app.include_router(internal_router)
    app.include_router(inventory_router)
    app.include_router(chatbot.router)
    app.include_router(documents.router)
    app.include_router(forecasting.router)
    app.include_router(quality.router)

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        # FastAPI's default 422 includes raw `input`; return safe field errors only.
        safe_details = [
            {"loc": [str(part) for part in err.get("loc", [])], "msg": err.get("msg", ""), "type": err.get("type", "")}
            for err in exc.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": safe_details})

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
        # No stack traces / secrets in responses. Log without secrets.
        logging.getLogger("agribyte-ai").error("computation_failed: %s", type(exc).__name__)
        return JSONResponse(status_code=500, content={"error": "computation_failed"})

    return app


app = create_app()
