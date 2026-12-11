"""Integrated API tests using FastAPI TestClient."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_endpoint() -> None:
    """GET /health should return AgriByte ok status."""
    response = client.get("/health")
    assert response.status_code == 200

    payload = response.json()
    assert payload["status"] == "ok"
    assert "version" in payload
    assert payload["uptimeSec"] >= 0


def test_chatbot_status_endpoint() -> None:
    """GET /api/v1/chatbot/status should return scaffolding status."""
    response = client.get("/api/v1/chatbot/status")
    assert response.status_code == 200

    payload = response.json()
    assert payload["service"] == "chatbot"
    assert payload["status"] == "ok"
    assert "message" in payload


def test_quality_status_endpoint() -> None:
    """GET /api/v1/quality/status should return scaffolding status."""
    response = client.get("/api/v1/quality/status")
    assert response.status_code == 200

    payload = response.json()
    assert payload["service"] == "quality"
    assert payload["status"] == "ok"
    assert "message" in payload


def test_swagger_docs_disabled() -> None:
    """Interactive docs and OpenAPI schema should be disabled on internal service."""
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404
