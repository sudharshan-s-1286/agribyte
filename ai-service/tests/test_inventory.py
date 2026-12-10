"""Inventory recommendation parity, key, and validation tests."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app

FIXTURE_PATH = Path(__file__).resolve().parents[2] / "contracts" / "inventory-recommendation.fixture.json"


def make_client() -> TestClient:
    return TestClient(create_app())


def fixture() -> dict:
    return json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))


def test_recommendation_requires_key(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("INTERNAL_API_KEY", "correct-secret-key")
    client = make_client()
    response = client.post("/v1/inventory/recommend", json=fixture()["request"])
    assert response.status_code == 401


def test_recommendation_matches_golden_fixture(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("INTERNAL_API_KEY", "correct-secret-key")
    client = make_client()
    response = client.post(
        "/v1/inventory/recommend",
        json=fixture()["request"],
        headers={"X-Internal-Key": "correct-secret-key"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["isMachineLearning"] is False
    assert body["method"] == "RULE_BASED"
    assert "correct-secret-key" not in response.text
    expected = fixture()["expected"]["items"]
    assert len(body["items"]) == len(expected)
    for actual, wanted in zip(body["items"], expected):
        for field in ("materialId", "code", "status"):
            assert actual[field] == wanted[field]
        for field in ("requiredQty", "available", "shortage", "projectedAfter", "recommendedQty"):
            assert abs(float(actual[field]) - float(wanted[field])) < 1e-9


def test_recommendation_rejects_unknown_fields(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("INTERNAL_API_KEY", "correct-secret-key")
    client = make_client()
    payload = fixture()["request"]
    payload = {**payload, "items": [{**payload["items"][0], "password": "nope"}]}
    response = client.post(
        "/v1/inventory/recommend",
        json=payload,
        headers={"X-Internal-Key": "correct-secret-key"},
    )
    assert response.status_code == 422
    assert "nope" not in response.text


def test_recommendation_rejects_non_positive_pack(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("INTERNAL_API_KEY", "correct-secret-key")
    client = make_client()
    payload = fixture()["request"]
    payload = {**payload, "items": [{**payload["items"][0], "packSize": 0}]}
    response = client.post(
        "/v1/inventory/recommend",
        json=payload,
        headers={"X-Internal-Key": "correct-secret-key"},
    )
    assert response.status_code == 422
