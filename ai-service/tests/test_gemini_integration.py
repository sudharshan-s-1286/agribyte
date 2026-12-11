"""Mocked integration tests for Google Gemini OpenAI-compatible configuration."""

import json
from pathlib import Path

from fastapi.testclient import TestClient
import httpx
import pytest

from app.config import Settings
from app.main import create_app
from app.services.chunking_service import TextChunkingService
from app.services.embedding_service import EmbeddingService
from app.services.erp_tools import ErpToolRegistry, ExpressLiveErpProvider
from app.services.express_client import ExpressApiClient
from app.services.ingestion_service import DocumentIngestionService
from app.services.intent_router import IntentRouter
from app.services.llm_service import (
    LLMProviderRequestError,
    OpenAICompatibleLLMProvider,
    UnconfiguredLLMProvider,
    create_llm_provider,
)
from app.services.rag_service import RAGService
from app.services.retrieval_service import RetrievalService
from app.services.vector_store_service import VectorStoreService

GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"
GEMINI_MODEL = "gemini-3.5-flash-lite"


class FakeEmbeddingModel:
    """Deterministic embedding model for fast offline Gemini tests."""

    def encode(
        self,
        texts: list[str],
        batch_size: int = 32,
        normalize_embeddings: bool = True,
        show_progress_bar: bool = False,
    ) -> list[list[float]]:
        vectors: list[list[float]] = []
        for text in texts:
            lowered = text.lower()
            if "weaving" in lowered or "workflow" in lowered or "cotton" in lowered:
                vectors.append([1.0, 0.0, 0.0])
            else:
                vectors.append([0.0, 1.0, 0.0])
        return vectors


def _build_gemini_rag_app(
    tmp_path: Path,
    llm_provider: OpenAICompatibleLLMProvider | UnconfiguredLLMProvider,
    express_client: ExpressApiClient | None = None,
    express_paths: dict[str, str] | None = None,
) -> tuple[TestClient, Settings]:
    settings = Settings(
        _env_file=None,
        internal_api_key="test-internal-key",
        chroma_persist_directory=str(tmp_path / "chroma_gemini"),
        llm_provider="openai_compatible",
        llm_api_base_url=GEMINI_OPENAI_BASE_URL,
        llm_api_key="mock-gemini-key" if llm_provider.is_configured else "",
        llm_model=GEMINI_MODEL,
        retrieval_max_distance=0.5,
        express_api_base_url="http://express.local:5000" if express_client else "",
        express_endpoint_paths=express_paths or {},
    )
    embedder = EmbeddingService(model=FakeEmbeddingModel(), settings=settings)
    store = VectorStoreService(settings=settings)
    retrieval = RetrievalService(
        embedding_service=embedder,
        vector_store_service=store,
        settings=settings,
    )
    client = express_client or ExpressApiClient(base_url="", settings=settings)
    erp_registry = ErpToolRegistry(
        provider=ExpressLiveErpProvider(
            express_client=client,
            endpoint_paths=express_paths or {},
            settings=settings,
        )
    )
    rag_service = RAGService(
        ingestion_service=DocumentIngestionService(settings=settings),
        chunking_service=TextChunkingService(settings=settings),
        embedding_service=embedder,
        vector_store_service=store,
        retrieval_service=retrieval,
        llm_provider=llm_provider,
        settings=settings,
        intent_router=IntentRouter(),
        erp_tool_registry=erp_registry,
    )
    app = create_app(settings)
    app.state.rag_service = rag_service
    return TestClient(app), settings


def test_gemini_missing_api_key_falls_back_gracefully(tmp_path: Path) -> None:
    """Empty LLM_API_KEY must select UnconfiguredLLMProvider without breaking retrieval."""
    settings = Settings(
        _env_file=None,
        internal_api_key="test-internal-key",
        chroma_persist_directory=str(tmp_path / "chroma_missing_key"),
        llm_provider="openai_compatible",
        llm_api_base_url=GEMINI_OPENAI_BASE_URL,
        llm_api_key="",
        llm_model=GEMINI_MODEL,
    )
    provider = create_llm_provider(settings)
    assert isinstance(provider, UnconfiguredLLMProvider)
    assert provider.is_configured is False

    client, _ = _build_gemini_rag_app(tmp_path, llm_provider=provider)
    ingest_resp = client.post(
        "/api/v1/documents/ingest",
        headers={"X-Internal-API-Key": "test-internal-key"},
        files={
            "file": (
                "weaving_sop.txt",
                b"Weaving workflow: inspect cotton warp tension before starting the loom.",
                "text/plain",
            )
        },
    )
    assert ingest_resp.status_code == 200

    ask_resp = client.post(
        "/api/v1/chatbot/ask",
        headers={"X-Internal-API-Key": "test-internal-key"},
        json={"question": "What is the weaving workflow?"},
    )
    assert ask_resp.status_code == 200
    payload = ask_resp.json()
    assert payload["answered"] is False
    assert payload["llm_configured"] is False
    assert len(payload["sources"]) == 1
    assert payload["sources"][0]["source"] == "weaving_sop.txt"


def test_gemini_successful_rag_and_combined_generation(tmp_path: Path) -> None:
    """OpenAICompatibleLLMProvider must call Gemini's endpoint and preserve Phase 3 routing."""
    captured_requests: list[tuple[str, dict, str]] = []

    def gemini_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_requests.append(
            (str(request.url), body, request.headers.get("authorization", ""))
        )
        return httpx.Response(
            200,
            json={
                "model": GEMINI_MODEL,
                "choices": [
                    {
                        "message": {
                            "content": "Per weaving_sop.txt, inspect cotton warp tension before starting the loom."
                        }
                    }
                ],
            },
        )

    provider = OpenAICompatibleLLMProvider(
        api_base_url=GEMINI_OPENAI_BASE_URL,
        api_key="fake-secret-gemini-key",
        model=GEMINI_MODEL,
        temperature=0.1,
        max_tokens=512,
        http_client=httpx.Client(transport=httpx.MockTransport(gemini_handler)),
    )
    assert "fake-secret-gemini-key" not in repr(provider)

    def express_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"raw_cotton_kg": 420})

    express_client = ExpressApiClient(
        base_url="http://express.local:5000",
        http_client=httpx.Client(transport=httpx.MockTransport(express_handler)),
    )

    client, _ = _build_gemini_rag_app(
        tmp_path,
        llm_provider=provider,
        express_client=express_client,
        express_paths={"inventory_summary": "/fixture/inventory"},
    )

    client.post(
        "/api/v1/documents/ingest",
        headers={"X-Internal-API-Key": "test-internal-key"},
        files={
            "file": (
                "weaving_sop.txt",
                b"Weaving workflow: inspect cotton warp tension before starting the loom.",
                "text/plain",
            )
        },
    )

    rag_resp = client.post(
        "/api/v1/chatbot/ask",
        headers={"X-Internal-API-Key": "test-internal-key"},
        json={"question": "What is the weaving workflow?"},
    )
    assert rag_resp.status_code == 200
    rag_data = rag_resp.json()
    assert rag_data["route_type"] == "document_rag"
    assert rag_data["answered"] is True
    assert rag_data["llm_configured"] is True
    assert rag_data["llm_provider"] == "openai_compatible"
    assert "weaving_sop.txt" in rag_data["answer"]
    assert len(rag_data["sources"]) == 1

    url, body, auth_header = captured_requests[0]
    assert url == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    assert auth_header == "Bearer fake-secret-gemini-key"
    assert body["model"] == "gemini-3.5-flash-lite"
    assert body["temperature"] == 0.1
    assert body["max_tokens"] == 512
    assert "weaving_sop.txt" in body["messages"][1]["content"]

    # Verify Phase 3 live ERP routing still works alongside Gemini
    erp_resp = client.post(
        "/api/v1/chatbot/ask",
        headers={"X-Internal-API-Key": "test-internal-key"},
        json={"question": "What is our current raw cotton inventory stock?"},
    )
    assert erp_resp.status_code == 200
    erp_data = erp_resp.json()
    assert erp_data["route_type"] == "live_erp"
    assert erp_data["answered"] is True
    assert erp_data["live_data"][0]["data"] == {"raw_cotton_kg": 420}


@pytest.mark.parametrize(
    ("status_code", "expected_fragment"),
    [
        (401, "authentication failed"),
        (403, "authentication failed"),
        (429, "rate limit"),
    ],
)
def test_gemini_auth_and_rate_limit_errors_never_leak_key(
    tmp_path: Path,
    status_code: int,
    expected_fragment: str,
) -> None:
    """401, 403, and 429 from Gemini must raise clear errors without exposing the API key."""
    secret_key = "AIzaFakeSecretKeyShouldNeverAppear"

    def error_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, json={"error": {"message": "rejected"}})

    provider = OpenAICompatibleLLMProvider(
        api_base_url=GEMINI_OPENAI_BASE_URL,
        api_key=secret_key,
        model=GEMINI_MODEL,
        http_client=httpx.Client(transport=httpx.MockTransport(error_handler)),
    )

    with pytest.raises(LLMProviderRequestError) as exc_info:
        provider.generate("system", "user")
    assert expected_fragment in str(exc_info.value).lower()
    assert secret_key not in str(exc_info.value)

    client, _ = _build_gemini_rag_app(tmp_path, llm_provider=provider)
    client.post(
        "/api/v1/documents/ingest",
        headers={"X-Internal-API-Key": "test-internal-key"},
        files={"file": ("sop.txt", b"Weaving workflow step one.", "text/plain")},
    )
    resp = client.post(
        "/api/v1/chatbot/ask",
        headers={"X-Internal-API-Key": "test-internal-key"},
        json={"question": "What is the weaving workflow?"},
    )
    assert resp.status_code == 502
    assert expected_fragment in resp.json()["detail"].lower()
    assert secret_key not in resp.text


def test_gemini_timeout_error_never_leaks_key(tmp_path: Path) -> None:
    """Timeout from Gemini endpoint must map cleanly to 502 without leaking the API key."""
    secret_key = "AIzaFakeTimeoutKeyShouldNeverAppear"

    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    provider = OpenAICompatibleLLMProvider(
        api_base_url=GEMINI_OPENAI_BASE_URL,
        api_key=secret_key,
        model=GEMINI_MODEL,
        timeout_seconds=30.0,
        http_client=httpx.Client(transport=httpx.MockTransport(timeout_handler)),
    )

    client, _ = _build_gemini_rag_app(tmp_path, llm_provider=provider)
    client.post(
        "/api/v1/documents/ingest",
        headers={"X-Internal-API-Key": "test-internal-key"},
        files={"file": ("sop.txt", b"Weaving workflow step one.", "text/plain")},
    )
    resp = client.post(
        "/api/v1/chatbot/ask",
        headers={"X-Internal-API-Key": "test-internal-key"},
        json={"question": "What is the weaving workflow?"},
    )
    assert resp.status_code == 502
    assert "timed out" in resp.json()["detail"].lower()
    assert secret_key not in resp.text
