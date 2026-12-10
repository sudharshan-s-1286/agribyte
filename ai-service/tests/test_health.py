"""M0 FastAPI health + internal-key tests."""

from fastapi.testclient import TestClient

from app.main import create_app


def make_client() -> TestClient:
    return TestClient(create_app(), raise_server_exceptions=False)


def test_health_ok() -> None:
    client = make_client()
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"]
    assert isinstance(body["uptimeSec"], int)
    assert body["uptimeSec"] >= 0


def test_internal_key_rejection_without_key(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("INTERNAL_API_KEY", "correct-secret-key")
    client = make_client()
    response = client.get("/v1/internal/ping")
    assert response.status_code == 401
    assert "correct-secret-key" not in response.text


def test_internal_key_rejection_with_wrong_key(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("INTERNAL_API_KEY", "correct-secret-key")
    client = make_client()
    response = client.get("/v1/internal/ping", headers={"X-Internal-Key": "wrong"})
    assert response.status_code == 401
    assert "correct-secret-key" not in response.text


def test_internal_key_acceptance(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("INTERNAL_API_KEY", "correct-secret-key")
    client = make_client()
    response = client.get("/v1/internal/ping", headers={"X-Internal-Key": "correct-secret-key"})
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert "correct-secret-key" not in response.text


def test_internal_key_refuses_when_unset(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.delenv("INTERNAL_API_KEY", raising=False)
    client = make_client()
    response = client.get("/v1/internal/ping", headers={"X-Internal-Key": "anything"})
    assert response.status_code == 401


def test_internal_key_rejection_with_non_ascii_key(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    import anyio
    from fastapi import HTTPException

    from app.security import require_key

    monkeypatch.setenv("INTERNAL_API_KEY", "correct-secret-key")

    async def run() -> None:
        try:
            await require_key("wr\u00f6ng")
        except HTTPException as exc:
            assert exc.status_code == 401
            return
        raise AssertionError("non-ASCII wrong key must be rejected")

    anyio.run(run)


def test_no_mongodb_connection() -> None:
    # The service has no database configuration at all.
    import app.config as config

    settings_fields = set(config.Settings.__dataclass_fields__.keys())
    assert not any("mongo" in field.lower() or "database" in field.lower() for field in settings_fields)
