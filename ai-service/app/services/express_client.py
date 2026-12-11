"""HTTPX client for read-only communication with the Express ERP backend."""

from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import httpx

from app.config import Settings, get_settings


class ExpressClientError(RuntimeError):
    """Base error for Express backend HTTP communication."""


class ExpressNotConfiguredError(ExpressClientError):
    """Raised when EXPRESS_API_BASE_URL is not configured."""


class ExpressInvalidPathError(ExpressClientError):
    """Raised when a caller attempts to pass an arbitrary or unsafe URL/path."""


class ExpressAuthError(ExpressClientError):
    """Raised when Express rejects authentication (HTTP 401)."""


class ExpressForbiddenError(ExpressClientError):
    """Raised when Express denies role/ownership permission (HTTP 403)."""


class ExpressTimeoutError(ExpressClientError):
    """Raised when an Express API request times out."""


class ExpressConnectionError(ExpressClientError):
    """Raised when FastAPI cannot connect to Express."""


class ExpressHttpError(ExpressClientError):
    """Raised when Express returns an unexpected HTTP error status or invalid JSON."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class ExpressAuthContext:
    """Trusted authorization context forwarded from Express to Express API calls.

    Tokens and API keys are intentionally omitted from repr/str to avoid accidental logging.
    """

    authorization_header: str = ""
    internal_api_key: str = ""

    def __repr__(self) -> str:
        has_auth = bool(self.authorization_header.strip())
        has_key = bool(self.internal_api_key.strip())
        return f"ExpressAuthContext(has_authorization={has_auth}, has_internal_key={has_key})"

    def build_headers(self) -> dict[str, str]:
        """Build outbound HTTP headers without exposing sensitive values in logs."""
        headers: dict[str, str] = {"Accept": "application/json"}
        if self.authorization_header and self.authorization_header.strip():
            headers["Authorization"] = self.authorization_header.strip()
        if self.internal_api_key and self.internal_api_key.strip():
            headers["X-Internal-API-Key"] = self.internal_api_key.strip()
        return headers


@dataclass(frozen=True)
class ExpressResponse:
    """Verified JSON response returned by the Express backend."""

    status_code: int
    path: str
    payload: Any


def validate_relative_api_path(path: str) -> str:
    """Ensure only safe relative endpoint paths are accepted (never arbitrary URLs)."""
    cleaned = (path or "").strip()
    if not cleaned:
        raise ExpressInvalidPathError("Express endpoint path must not be empty.")
    parsed = urlparse(cleaned)
    if parsed.scheme or parsed.netloc or cleaned.startswith("//"):
        raise ExpressInvalidPathError(
            "Arbitrary URLs are not permitted; only registered relative Express paths are allowed."
        )
    if not cleaned.startswith("/"):
        cleaned = f"/{cleaned}"
    return cleaned


class ExpressApiClient:
    """Read-only HTTPX client for calling Express backend APIs."""

    def __init__(
        self,
        base_url: str | None = None,
        timeout_seconds: float | None = None,
        http_client: httpx.Client | None = None,
        settings: Settings | None = None,
    ) -> None:
        app_settings = settings or get_settings()
        resolved_base = base_url if base_url is not None else app_settings.express_api_base_url
        self.base_url = resolved_base.strip().rstrip("/")
        self.timeout_seconds = (
            timeout_seconds
            if timeout_seconds is not None
            else app_settings.express_api_timeout_seconds
        )
        self._http_client = http_client

    @property
    def is_configured(self) -> bool:
        """Return True if an Express base URL has been configured."""
        return bool(self.base_url)

    def __repr__(self) -> str:
        return f"ExpressApiClient(base_url={self.base_url!r}, timeout_seconds={self.timeout_seconds})"

    def get_json(
        self,
        path: str,
        auth_context: ExpressAuthContext | None = None,
        params: dict[str, Any] | None = None,
    ) -> ExpressResponse:
        """Perform a read-only GET request against a registered Express endpoint path."""
        if not self.is_configured:
            raise ExpressNotConfiguredError(
                "EXPRESS_API_BASE_URL is not configured. Live ERP queries are unavailable."
            )

        safe_path = validate_relative_api_path(path)
        url = f"{self.base_url}{safe_path}"
        headers = (auth_context or ExpressAuthContext()).build_headers()
        clean_params = {
            k: v for k, v in (params or {}).items() if v is not None and str(v).strip() != ""
        }

        try:
            if self._http_client is not None:
                response = self._http_client.get(
                    url,
                    headers=headers,
                    params=clean_params or None,
                    timeout=self.timeout_seconds,
                    follow_redirects=False,
                )
            else:
                with httpx.Client(
                    timeout=self.timeout_seconds,
                    follow_redirects=False,
                ) as client:
                    response = client.get(
                        url,
                        headers=headers,
                        params=clean_params or None,
                    )
        except httpx.TimeoutException as exc:
            raise ExpressTimeoutError(
                f"Express backend request timed out after {self.timeout_seconds}s."
            ) from exc
        except httpx.ConnectError as exc:
            raise ExpressConnectionError(
                "Could not connect to the Express backend service."
            ) from exc
        except httpx.HTTPError as exc:
            raise ExpressConnectionError(
                f"Express backend transport error: {type(exc).__name__}."
            ) from exc

        if response.status_code == 401:
            raise ExpressAuthError(
                "Express backend rejected authentication for this live ERP query."
            )
        if response.status_code == 403:
            raise ExpressForbiddenError(
                "Access denied by Express backend permissions for this live ERP query."
            )
        if 300 <= response.status_code < 400:
            raise ExpressHttpError(
                status_code=response.status_code,
                message=f"Express backend returned HTTP {response.status_code} (redirects are not followed).",
            )
        if response.status_code >= 400:
            raise ExpressHttpError(
                status_code=response.status_code,
                message=f"Express backend returned HTTP {response.status_code}.",
            )

        try:
            payload = response.json()
        except Exception as exc:
            raise ExpressHttpError(
                status_code=response.status_code,
                message="Express backend returned invalid JSON.",
            ) from exc

        return ExpressResponse(
            status_code=response.status_code,
            path=safe_path,
            payload=payload,
        )
