"""Environment-based configuration. Secrets come from env only; nothing hardcoded.

Settings are read per call so tests and runtime can change environment. The
internal API key is never exposed, printed, or returned. FastAPI has NO
MongoDB connection and NO database credentials.
"""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    internal_api_key: str
    log_level: str
    port: int
    app_version: str


def _int_env(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer") from exc
    if value < 1:
        raise ValueError(f"{name} must be positive")
    return value


def get_settings() -> Settings:
    """Read current environment. `INTERNAL_API_KEY` unset → keyed calls refused."""
    return Settings(
        internal_api_key=os.getenv("INTERNAL_API_KEY", "").strip(),
        log_level=os.getenv("LOG_LEVEL", "info").strip() or "info",
        port=_int_env("PORT", 8000),
        app_version=os.getenv("APP_VERSION", "0.1.0").strip() or "0.1.0",
    )
