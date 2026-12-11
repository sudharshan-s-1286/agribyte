"""Chatbot API router for Phase 1 status, Phase 2 Document RAG, and Phase 3 Live ERP routing."""

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel

from app.config import Settings
from app.dependencies import (
    get_app_settings,
    get_llm_provider,
    get_rag_service,
    verify_internal_api_key,
)
from app.schemas.rag import (
    ChatbotAskRequest,
    ChatbotAskResponse,
    ErpToolInfoSchema,
    ErpToolsListResponse,
    LiveErpToolResultSchema,
    LlmHealthResponse,
    RetrievalInfo,
    SourceReference,
)
from app.services.embedding_service import EmbeddingModelError
from app.services.express_client import ExpressAuthContext
from app.services.llm_service import (
    BaseLLMProvider,
    LLMProviderRequestError,
    LLMServiceError,
    sanitize_api_base_url,
)
from app.services.rag_service import RAGService
from app.services.vector_store_service import VectorStoreError

router = APIRouter(
    prefix="/api/v1/chatbot",
    tags=["Chatbot"],
)


class ChatbotStatusResponse(BaseModel):
    """Response schema for the temporary chatbot status endpoint."""

    service: str
    status: str
    phase: str
    implemented: bool
    message: str


@router.get(
    "/status",
    response_model=ChatbotStatusResponse,
    summary="Get chatbot module status",
)
def get_chatbot_status() -> ChatbotStatusResponse:
    """Return current Phase 1 readiness status for the chatbot module."""
    return ChatbotStatusResponse(
        service="chatbot",
        status="ok",
        phase="phase-1",
        implemented=False,
        message=(
            "Chatbot router is active. RAG and LLM endpoints are not implemented yet."
        ),
    )


@router.get(
    "/tools",
    response_model=ErpToolsListResponse,
    summary="List registered read-only live ERP query tools",
    dependencies=[Depends(verify_internal_api_key)],
)
def list_registered_tools(
    settings: Settings = Depends(get_app_settings),
    rag_service: RAGService = Depends(get_rag_service),
) -> ErpToolsListResponse:
    """Return metadata and configuration state for registered read-only ERP tools."""
    tools = [ErpToolInfoSchema(**item) for item in rag_service.list_registered_erp_tools()]
    return ErpToolsListResponse(
        express_configured=bool(settings.express_api_base_url),
        tools=tools,
    )


@router.get(
    "/llm-health",
    response_model=LlmHealthResponse,
    summary="Temporary diagnostic check for configured LLM provider connectivity",
    dependencies=[Depends(verify_internal_api_key)],
)
def check_llm_health(
    settings: Settings = Depends(get_app_settings),
    llm_provider: BaseLLMProvider = Depends(get_llm_provider),
) -> LlmHealthResponse:
    """Execute a minimal LLM call to verify connectivity without exposing secrets."""
    model_name = llm_provider.model_name or settings.llm_model
    safe_base_url = llm_provider.api_base_url or sanitize_api_base_url(
        settings.llm_api_base_url
    )
    api_key_configured = (
        llm_provider.is_configured
        if llm_provider.provider_name != "none"
        else bool(settings.llm_api_key.strip())
    )

    if not llm_provider.is_configured:
        return LlmHealthResponse(
            status="unconfigured",
            configured=False,
            api_key_configured=api_key_configured,
            success=False,
            provider=llm_provider.provider_name,
            model=model_name,
            api_base_url=safe_base_url,
            error="No LLM provider or API key is configured.",
        )

    try:
        result = llm_provider.generate(
            system_prompt="You are a connectivity diagnostic probe. Reply concisely.",
            user_prompt="Reply with OK.",
        )
    except LLMProviderRequestError as exc:
        return LlmHealthResponse(
            status=exc.error_code,
            configured=True,
            api_key_configured=api_key_configured,
            success=False,
            provider=llm_provider.provider_name,
            model=model_name,
            api_base_url=safe_base_url,
            error=str(exc),
        )
    except LLMServiceError as exc:
        return LlmHealthResponse(
            status="provider_error",
            configured=True,
            api_key_configured=api_key_configured,
            success=False,
            provider=llm_provider.provider_name,
            model=model_name,
            api_base_url=safe_base_url,
            error=str(exc),
        )

    short_reply = result.content.strip()[:200]
    return LlmHealthResponse(
        status="ok",
        configured=True,
        api_key_configured=api_key_configured,
        success=True,
        provider=result.provider,
        model=result.model,
        api_base_url=safe_base_url,
        response=short_reply,
    )


@router.post(
    "/ask",
    response_model=ChatbotAskResponse,
    summary="Ask the Document RAG & Live ERP chatbot",
    dependencies=[Depends(verify_internal_api_key)],
)
def ask_chatbot(
    payload: ChatbotAskRequest,
    authorization: str | None = Header(default=None),
    x_internal_api_key: str | None = Header(default=None),
    settings: Settings = Depends(get_app_settings),
    rag_service: RAGService = Depends(get_rag_service),
) -> ChatbotAskResponse:
    """Route question across uploaded Document RAG, read-only Express ERP tools, or both."""
    # Forward trusted authorization context to Express without interpreting/granting roles locally.
    # Always prefer the configured service internal key over untrusted inbound headers.
    outbound_internal_key = (settings.internal_api_key or x_internal_api_key or "").strip()
    auth_context = ExpressAuthContext(
        authorization_header=(authorization or "").strip(),
        internal_api_key=outbound_internal_key,
    )

    try:
        result = rag_service.ask(
            question=payload.question,
            top_k=payload.top_k,
            source=payload.source,
            document_id=payload.document_id,
            auth_context=auth_context,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except (EmbeddingModelError, VectorStoreError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except (LLMProviderRequestError, LLMServiceError) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    sources = [
        SourceReference(
            document_id=chunk.document_id,
            source=chunk.source,
            page_number=chunk.page_number,
            chunk_id=chunk.chunk_id,
            excerpt=chunk.text,
            distance=chunk.distance,
            similarity=chunk.similarity,
        )
        for chunk in result.sources
    ]

    live_data = [
        LiveErpToolResultSchema(
            tool_name=item.tool_name,
            domain=item.domain,
            status=item.status,
            available=item.available,
            source=item.source,
            message=item.message,
            data=item.data,
            endpoint_configured=item.endpoint_configured,
        )
        for item in result.live_data
    ]

    return ChatbotAskResponse(
        question=result.question,
        answer=result.answer,
        answered=result.answered,
        llm_configured=result.llm_configured,
        llm_provider=result.llm_provider,
        sources=sources,
        retrieval=RetrievalInfo(
            top_k=result.retrieval.top_k,
            total_matches=len(result.retrieval.chunks),
            has_context=bool(result.retrieval.chunks),
            filters_applied=result.retrieval.filters_applied,
        ),
        route_type=result.route_type,
        live_data=live_data,
        warnings=result.warnings,
    )
