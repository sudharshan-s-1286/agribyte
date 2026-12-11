"""Phase 6 comprehensive tests for all 6 read-only Express ERP tools, security, and edge cases."""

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
from app.services.llm_service import OpenAICompatibleLLMProvider
from app.services.rag_service import RAGService
from app.services.retrieval_service import RetrievalService
from app.services.vector_store_service import VectorStoreService


class _FakeEmbeddingModel:
    """Deterministic embedding model for offline Phase 6 tests."""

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
            if "weaving" in lowered or "quality" in lowered or "policy" in lowered:
                vectors.append([1.0, 0.0, 0.0])
            else:
                vectors.append([0.0, 1.0, 0.0])
        return vectors


FIXTURE_PATHS = {
    "inventory_summary": "/fixture/erp/inventory",
    "customer_orders": "/fixture/erp/orders",
    "production_status": "/fixture/erp/production",
    "quality_summary": "/fixture/erp/quality",
    "wage_summary": "/fixture/erp/wages",
    "payment_summary": "/fixture/erp/payments",
}


def _build_phase6_test_app(
    tmp_path: Path,
    express_handler,
    llm_reply: str = "Verified Express ERP summary returned.",
    endpoint_paths: dict[str, str] | None = None,
    express_base_url: str = "http://express-mock.local:5000",
    internal_api_key: str = "configured-service-secret",
) -> tuple[TestClient, list[dict]]:
    captured_llm_requests: list[dict] = []

    def llm_handler(request: httpx.Request) -> httpx.Response:
        captured_llm_requests.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={
                "model": "mock-gemini",
                "choices": [{"message": {"content": llm_reply}}],
            },
        )

    settings = Settings(
        _env_file=None,
        internal_api_key=internal_api_key,
        chroma_persist_directory=str(tmp_path / "chroma_phase6"),
        express_api_base_url=express_base_url,
        express_endpoint_paths=endpoint_paths if endpoint_paths is not None else FIXTURE_PATHS,
        retrieval_max_distance=0.5,
        llm_provider="openai_compatible",
        llm_api_base_url="https://mock-llm.local/v1",
        llm_api_key="mock-llm-secret",
        llm_model="mock-gemini",
    )

    express_client = ExpressApiClient(
        base_url=express_base_url,
        http_client=httpx.Client(transport=httpx.MockTransport(express_handler)),
        settings=settings,
    )
    llm_provider = OpenAICompatibleLLMProvider(
        api_base_url=settings.llm_api_base_url,
        api_key=settings.llm_api_key,
        model=settings.llm_model,
        http_client=httpx.Client(transport=httpx.MockTransport(llm_handler)),
    )
    embedder = EmbeddingService(model=_FakeEmbeddingModel(), settings=settings)
    store = VectorStoreService(settings=settings)
    retrieval = RetrievalService(
        embedding_service=embedder,
        vector_store_service=store,
        settings=settings,
    )
    erp_registry = ErpToolRegistry(
        provider=ExpressLiveErpProvider(
            express_client=express_client,
            endpoint_paths=settings.express_endpoint_paths,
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
    return TestClient(app), captured_llm_requests


@pytest.mark.parametrize(
    ("question", "expected_tool", "expected_path", "mock_payload"),
    [
        (
            "What is our current raw cotton inventory stock?",
            "inventory_summary",
            "/fixture/erp/inventory",
            {"mock_items": [{"sku": "COT-01", "qty": 120}]},
        ),
        (
            "Show customer order status for pending orders",
            "customer_orders",
            "/fixture/erp/orders",
            {"mock_orders": [{"order_id": "ORD-10", "status": "pending"}]},
        ),
        (
            "What is the current production batch status?",
            "production_status",
            "/fixture/erp/production",
            {"mock_batches": [{"batch": "B-22", "stage": "weaving"}]},
        ),
        (
            "Show today's quality inspection summaries",
            "quality_summary",
            "/fixture/erp/quality",
            {"mock_inspections": [{"passed": 18, "flagged": 2}]},
        ),
        (
            "What is my artisan wage summary this week?",
            "wage_summary",
            "/fixture/erp/wages",
            {"mock_wages": {"artisan": "A-04", "earned": 2400}},
        ),
        (
            "Show payment and invoice summary",
            "payment_summary",
            "/fixture/erp/payments",
            {"mock_payments": {"settled": 3, "pending": 1}},
        ),
    ],
)
def test_all_six_erp_tools_succeed_via_chatbot_ask(
    tmp_path: Path,
    question: str,
    expected_tool: str,
    expected_path: str,
    mock_payload: dict,
) -> None:
    """All six registered ERP tools must route, call Express GET, and return structured data."""
    observed_requests: list[tuple[str, str, dict[str, str]]] = []

    def express_handler(request: httpx.Request) -> httpx.Response:
        observed_requests.append((request.method, request.url.path, dict(request.headers)))
        if request.url.path == expected_path:
            return httpx.Response(200, json=mock_payload)
        return httpx.Response(404, json={"error": "not found"})

    client, llm_calls = _build_phase6_test_app(tmp_path, express_handler=express_handler)
    resp = client.post(
        "/api/v1/chatbot/ask",
        headers={
            "Authorization": "Bearer user-jwt-abc",
            "X-Internal-API-Key": "untrusted-client-spoof-attempt",
        },
        json={"question": question},
    )
    assert resp.status_code == 200
    body = resp.json()

    assert body["route_type"] == "live_erp"
    assert body["answered"] is True
    assert len(body["live_data"]) == 1
    assert body["live_data"][0]["tool_name"] == expected_tool
    assert body["live_data"][0]["status"] == "ok"
    assert body["live_data"][0]["available"] is True
    assert body["live_data"][0]["data"] == mock_payload
    assert body["warnings"] == []
    assert len(llm_calls) == 1

    # Security verification: read-only GET, forwarded Authorization, configured internal key preserved
    method, path, headers = observed_requests[0]
    assert method == "GET"
    assert path == expected_path
    assert headers.get("authorization") == "Bearer user-jwt-abc"
    assert headers.get("x-internal-api-key") == "configured-service-secret"


def test_document_only_and_combined_queries_preserve_citations_and_live_data(tmp_path: Path) -> None:
    """Document-only and combined queries must preserve source citations and live Express data."""
    def express_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/fixture/erp/quality":
            return httpx.Response(200, json={"recent_defects": 3})
        return httpx.Response(404, json={"error": "unexpected"})

    client, llm_calls = _build_phase6_test_app(
        tmp_path,
        express_handler=express_handler,
        llm_reply="SOP sets a 5% limit and live Express shows 3 recent defects.",
    )
    ingest = client.post(
        "/api/v1/documents/ingest",
        headers={"X-Internal-API-Key": "configured-service-secret"},
        files={
            "file": (
                "weaving_quality_policy.txt",
                b"Weaving quality policy: inspect every roll and keep defect rate below 5 percent.",
                "text/plain",
            )
        },
    )
    assert ingest.status_code == 200

    doc_only = client.post(
        "/api/v1/chatbot/ask",
        json={"question": "What is the weaving quality policy?"},
    )
    assert doc_only.status_code == 200
    doc_json = doc_only.json()
    assert doc_json["route_type"] == "document_rag"
    assert doc_json["answered"] is True
    assert doc_json["live_data"] == []
    assert len(doc_json["sources"]) == 1
    assert doc_json["sources"][0]["source"] == "weaving_quality_policy.txt"

    combined = client.post(
        "/api/v1/chatbot/ask",
        headers={"Authorization": "Bearer supervisor-token"},
        json={
            "question": "According to the weaving quality policy, what is the limit and what are today's quality inspection summaries?"
        },
    )
    assert combined.status_code == 200
    comb_json = combined.json()
    assert comb_json["route_type"] == "combined"
    assert comb_json["answered"] is True
    assert len(comb_json["sources"]) == 1
    assert len(comb_json["live_data"]) == 1
    assert comb_json["live_data"][0]["tool_name"] == "quality_summary"
    assert comb_json["live_data"][0]["status"] == "ok"
    assert len(llm_calls) == 2


@pytest.mark.parametrize(
    ("scenario", "expected_status", "expected_substr"),
    [
        ("401", "unauthorized", "authentication"),
        ("403", "forbidden", "Access denied"),
        ("connect_error", "error", "Could not connect"),
        ("timeout", "error", "timed out"),
        ("invalid_json", "error", "invalid JSON"),
        ("redirect", "error", "HTTP 302"),
    ],
)
def test_express_error_and_auth_failures_never_fabricate_or_leak_secrets(
    tmp_path: Path,
    scenario: str,
    expected_status: str,
    expected_substr: str,
) -> None:
    """Unauthorized, forbidden, network, timeout, invalid JSON, and redirect responses fail safely."""
    def express_handler(request: httpx.Request) -> httpx.Response:
        if scenario == "401":
            return httpx.Response(401, json={"error": "jwt required"})
        if scenario == "403":
            return httpx.Response(403, json={"error": "role forbidden"})
        if scenario == "connect_error":
            raise httpx.ConnectError("refused", request=request)
        if scenario == "timeout":
            raise httpx.ReadTimeout("timed out", request=request)
        if scenario == "invalid_json":
            return httpx.Response(200, content=b"<html>Gateway HTML</html>")
        return httpx.Response(302, headers={"Location": "https://external.example.com"})

    client, llm_calls = _build_phase6_test_app(tmp_path, express_handler=express_handler)
    resp = client.post(
        "/api/v1/chatbot/ask",
        headers={"Authorization": "Bearer sensitive-user-token-xyz"},
        json={"question": "Show my artisan wage summary and payment summary"},
    )
    assert resp.status_code == 200
    data = resp.json()

    assert data["route_type"] == "live_erp"
    assert data["answered"] is False
    assert len(llm_calls) == 0
    assert len(data["live_data"]) == 2
    assert all(item["status"] == expected_status for item in data["live_data"])
    assert all(item["available"] is False for item in data["live_data"])
    assert expected_substr in data["answer"]
    assert "sensitive-user-token-xyz" not in json.dumps(data)
    assert "configured-service-secret" not in json.dumps(data)


def test_missing_config_empty_datasets_and_partial_data_availability(tmp_path: Path) -> None:
    """Verify missing Express config, 200 empty datasets, and partial multi-tool results."""
    # 1. Missing configuration
    missing_client, missing_llm = _build_phase6_test_app(
        tmp_path / "missing",
        express_handler=lambda _: httpx.Response(500),
        express_base_url="",
        endpoint_paths={},
    )
    missing_resp = missing_client.post(
        "/api/v1/chatbot/ask",
        json={"question": "What is our current inventory stock?"},
    )
    assert missing_resp.status_code == 200
    missing_data = missing_resp.json()
    assert missing_data["answered"] is False
    assert missing_data["live_data"][0]["status"] == "unavailable"
    assert len(missing_llm) == 0

    # 2. Empty dataset (200 OK with empty list [])
    def empty_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/fixture/erp/orders":
            return httpx.Response(200, json=[])
        return httpx.Response(404)

    empty_client, empty_llm = _build_phase6_test_app(
        tmp_path / "empty",
        express_handler=empty_handler,
        llm_reply="Live Express ERP returned 0 pending customer orders.",
    )
    empty_resp = empty_client.post(
        "/api/v1/chatbot/ask",
        headers={"Authorization": "Bearer manager-token"},
        json={"question": "Show customer order status for pending orders"},
    )
    assert empty_resp.status_code == 200
    empty_data = empty_resp.json()
    assert empty_data["answered"] is True
    assert empty_data["live_data"][0]["status"] == "ok"
    assert empty_data["live_data"][0]["data"] == []
    assert "empty orders dataset" in empty_data["live_data"][0]["message"].lower()
    assert len(empty_llm) == 1

    # 3. Partial availability: inventory_summary succeeds, payment_summary returns 403 Forbidden
    def partial_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/fixture/erp/inventory":
            return httpx.Response(200, json={"yarn_kg": 420})
        if request.url.path == "/fixture/erp/payments":
            return httpx.Response(403, json={"error": "accountant role required"})
        return httpx.Response(404)

    partial_client, partial_llm = _build_phase6_test_app(
        tmp_path / "partial",
        express_handler=partial_handler,
        llm_reply="Inventory shows 420 kg yarn. Payment summary could not be accessed due to permissions.",
    )
    partial_resp = partial_client.post(
        "/api/v1/chatbot/ask",
        headers={"Authorization": "Bearer supervisor-token"},
        json={"question": "What is our current inventory stock and payment summary?"},
    )
    assert partial_resp.status_code == 200
    partial_data = partial_resp.json()
    assert partial_data["route_type"] == "live_erp"
    assert partial_data["answered"] is True
    assert len(partial_data["live_data"]) == 2
    by_tool = {item["tool_name"]: item for item in partial_data["live_data"]}
    assert by_tool["inventory_summary"]["status"] == "ok"
    assert by_tool["inventory_summary"]["available"] is True
    assert by_tool["payment_summary"]["status"] == "forbidden"
    assert by_tool["payment_summary"]["available"] is False
    assert len(partial_data["warnings"]) == 1
    assert "Access denied" in partial_data["warnings"][0]
    assert len(partial_llm) == 1
    assert "Unavailable Information Notices:" in partial_llm[0]["messages"][1]["content"]
