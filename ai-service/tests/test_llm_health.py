"""Mocked HTTP and configuration-lifecycle tests for GET /api/v1/chatbot/llm-health."""

import json
from pathlib import Path

from fastapi.testclient import TestClient
import httpx
import pytest

from app.config import ENV_FILE_PATH, Settings, get_settings
from app.main import create_app
from app.services.llm_service import (
    OpenAICompatibleLLMProvider,
    UnconfiguredLLMProvider,
    create_llm_provider,
)

GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"


def _build_client_with_provider(
    provider: OpenAICompatibleLLMProvider | UnconfiguredLLMProvider,
    model_name: str = "gemini-3.5-flash-lite",
) -> TestClient:
    settings = Settings(
        _env_file=None,
        internal_api_key="test-internal-key",
        llm_provider="openai_compatible" if provider.is_configured else "none",
        llm_api_base_url=GEMINI_BASE_URL,
        llm_api_key="mock-secret-key" if provider.is_configured else "",
        llm_model=model_name,
    )
    app = create_app(settings)
    app.state.llm_provider = provider
    return TestClient(app, headers={"X-Internal-API-Key": "test-internal-key"})


def test_settings_loads_project_env_regardless_of_cwd(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Settings must resolve the project root .env even when CWD is another directory."""
    env_file = tmp_path / "custom.env"
    env_file.write_text(
        "LLM_PROVIDER=openai_compatible\n"
        "LLM_API_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/\n"
        "LLM_MODEL=gemini-3.5-flash-lite\n",
        encoding="utf-8",
    )
    assert ENV_FILE_PATH.name == ".env"
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("LLM_MODEL", raising=False)

    loaded_from_custom = Settings(_env_file=env_file)
    assert loaded_from_custom.llm_model == "gemini-3.5-flash-lite"

    # Also verify default ENV_FILE_PATH points to the project root, not tmp_path
    assert ENV_FILE_PATH.parent == Path(__file__).resolve().parents[1]
    assert ENV_FILE_PATH.parent != tmp_path
    project_settings = Settings()
    assert project_settings.llm_api_base_url.startswith("http")


def test_create_app_uses_authoritative_settings_without_stale_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """create_app() must construct RAGService and llm_provider from the active Settings."""
    get_settings.cache_clear()
    monkeypatch.setenv("LLM_PROVIDER", "openai_compatible")
    monkeypatch.setenv("LLM_API_KEY", "test-key-from-env")
    monkeypatch.setenv("LLM_MODEL", "gemini-model-first")
    first_app = create_app()
    assert first_app.state.settings.llm_model == "gemini-model-first"
    assert first_app.state.rag_service.llm_provider.model_name == "gemini-model-first"

    # Changing environment without calling get_settings.cache_clear() must not leave
    # create_app() stuck on a stale cached model.
    monkeypatch.setenv("LLM_MODEL", "gemini-model-second")
    second_app = create_app()
    assert second_app.state.settings.llm_model == "gemini-model-second"
    assert second_app.state.rag_service.llm_provider.model_name == "gemini-model-second"

    explicit_settings = Settings(
        _env_file=None,
        llm_provider="openai_compatible",
        llm_api_base_url=GEMINI_BASE_URL,
        llm_api_key="explicit-key",
        llm_model="gemini-3.5-flash-lite",
    )
    provider = create_llm_provider(explicit_settings)
    assert provider.model_name == "gemini-3.5-flash-lite"
    assert provider.api_base_url == "https://generativelanguage.googleapis.com/v1beta/openai"


def test_llm_health_unconfigured_provider() -> None:
    """Endpoint must report unconfigured cleanly when no API key is set."""
    client = _build_client_with_provider(UnconfiguredLLMProvider(), model_name="gemini-3.5-flash-lite")
    resp = client.get("/api/v1/chatbot/llm-health")
    assert resp.status_code == 200

    data = resp.json()
    assert data["status"] == "unconfigured"
    assert data["configured"] is False
    assert data["api_key_configured"] is False
    assert data["success"] is False
    assert data["provider"] == "none"
    assert data["model"] == "gemini-3.5-flash-lite"
    assert data["api_base_url"] == "https://generativelanguage.googleapis.com/v1beta/openai"
    assert data["response"] is None
    assert "no llm provider" in data["error"].lower()


def test_llm_health_success_with_mocked_http() -> None:
    """Endpoint must perform a minimal LLM call and report actual provider model & base URL."""
    secret_key = "AQ.MockSuccessKeyNeverExpose"
    captured_requests: list[tuple[str, dict, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(
            (
                str(request.url),
                json.loads(request.content.decode("utf-8")),
                request.headers.get("authorization", ""),
            )
        )
        return httpx.Response(
            200,
            json={
                "model": "gemini-3.5-flash-lite",
                "choices": [{"message": {"content": "OK"}}],
            },
        )

    provider = OpenAICompatibleLLMProvider(
        api_base_url=GEMINI_BASE_URL,
        api_key=secret_key,
        model="gemini-3.5-flash-lite",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    client = _build_client_with_provider(provider, model_name="gemini-3.5-flash-lite")

    resp = client.get("/api/v1/chatbot/llm-health")
    assert resp.status_code == 200

    data = resp.json()
    assert data["status"] == "ok"
    assert data["configured"] is True
    assert data["api_key_configured"] is True
    assert data["success"] is True
    assert data["provider"] == "openai_compatible"
    assert data["model"] == "gemini-3.5-flash-lite"
    assert data["api_base_url"] == "https://generativelanguage.googleapis.com/v1beta/openai"
    assert data["response"] == "OK"
    assert data["error"] is None
    assert secret_key not in resp.text

    assert len(captured_requests) == 1
    url, body, auth_header = captured_requests[0]
    assert url == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    assert auth_header == f"Bearer {secret_key}"
    assert body["model"] == "gemini-3.5-flash-lite"
    assert "OK" in body["messages"][1]["content"]


@pytest.mark.parametrize(
    ("http_status", "response_json", "expected_status", "expected_error_fragment"),
    [
        (401, {"error": {"message": "API key invalid"}}, "auth_error", "authentication failed"),
        (403, {"error": {"message": "Permission denied"}}, "auth_error", "authentication failed"),
        (404, {"error": {"message": "Model not found"}}, "invalid_model", "not found"),
        (400, {"error": {"message": "Invalid model name"}}, "invalid_model", "rejected"),
        (400, {"error": {"message": "Malformed payload"}}, "bad_request", "rejected"),
        (429, {"error": {"message": "Quota exceeded"}}, "rate_limit", "rate limit"),
        (500, {"error": {"message": "Internal error"}}, "provider_error", "http 500"),
    ],
)
def test_llm_health_handles_http_errors_without_exposing_key(
    http_status: int,
    response_json: dict,
    expected_status: str,
    expected_error_fragment: str,
) -> None:
    """Authentication, invalid model, bad request, rate limit, and 5xx errors return safe messages."""
    secret_key = "AQ.MockErrorKeyNeverExpose"

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(http_status, json=response_json)

    provider = OpenAICompatibleLLMProvider(
        api_base_url=GEMINI_BASE_URL,
        api_key=secret_key,
        model="gemini-3.5-flash-lite",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    client = _build_client_with_provider(provider, model_name="gemini-3.5-flash-lite")

    resp = client.get("/api/v1/chatbot/llm-health")
    assert resp.status_code == 200

    data = resp.json()
    assert data["status"] == expected_status
    assert data["configured"] is True
    assert data["api_key_configured"] is True
    assert data["success"] is False
    assert data["model"] == "gemini-3.5-flash-lite"
    assert data["response"] is None
    assert expected_error_fragment in data["error"].lower()
    assert secret_key not in resp.text


def test_llm_health_handles_timeout_and_network_errors_without_exposing_key() -> None:
    """Timeouts and network failures must return safe diagnostic statuses without leaking keys."""
    timeout_key = "AQ.MockTimeoutKeyNeverExpose"

    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    timeout_provider = OpenAICompatibleLLMProvider(
        api_base_url=GEMINI_BASE_URL,
        api_key=timeout_key,
        model="gemini-3.5-flash-lite",
        timeout_seconds=60.0,
        http_client=httpx.Client(transport=httpx.MockTransport(timeout_handler)),
    )
    timeout_client = _build_client_with_provider(timeout_provider, model_name="gemini-3.5-flash-lite")
    timeout_resp = timeout_client.get("/api/v1/chatbot/llm-health")
    assert timeout_resp.status_code == 200
    assert timeout_resp.json()["status"] == "timeout"
    assert timeout_resp.json()["success"] is False
    assert timeout_key not in timeout_resp.text

    network_key = "AQ.MockNetworkKeyNeverExpose"

    def network_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    network_provider = OpenAICompatibleLLMProvider(
        api_base_url=GEMINI_BASE_URL,
        api_key=network_key,
        model="gemini-3.5-flash-lite",
        http_client=httpx.Client(transport=httpx.MockTransport(network_handler)),
    )
    network_client = _build_client_with_provider(network_provider, model_name="gemini-3.5-flash-lite")
    network_resp = network_client.get("/api/v1/chatbot/llm-health")
    assert network_resp.status_code == 200
    assert network_resp.json()["status"] == "network_error"
    assert network_resp.json()["success"] is False
    assert network_key not in network_resp.text
