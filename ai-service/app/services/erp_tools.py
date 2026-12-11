"""Read-only Live ERP tool interfaces, registry, and Express adapter."""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from app.config import Settings, get_settings
from app.services.express_client import (
    ExpressApiClient,
    ExpressAuthContext,
    ExpressAuthError,
    ExpressClientError,
    ExpressForbiddenError,
    ExpressNotConfiguredError,
)


@dataclass(frozen=True)
class ErpToolDefinition:
    """Metadata describing an explicitly registered read-only ERP query tool."""

    name: str
    domain: str
    description: str
    permission_note: str
    read_only: bool = True


REGISTERED_ERP_TOOLS: tuple[ErpToolDefinition, ...] = (
    ErpToolDefinition(
        name="inventory_summary",
        domain="inventory",
        description="Read-only summary of current raw material and finished goods inventory/stock levels.",
        permission_note="Enforced by Express backend user permissions.",
    ),
    ErpToolDefinition(
        name="customer_orders",
        domain="orders",
        description="Read-only summary of customer orders and fulfillment/order status.",
        permission_note="Enforced by Express backend user permissions.",
    ),
    ErpToolDefinition(
        name="production_status",
        domain="production",
        description="Read-only summary of active manufacturing batches and production status.",
        permission_note="Enforced by Express backend user/supervisor/manager permissions.",
    ),
    ErpToolDefinition(
        name="quality_summary",
        domain="quality",
        description="Read-only summary of fabric quality inspection results and defect counts.",
        permission_note="Enforced by Express backend user permissions.",
    ),
    ErpToolDefinition(
        name="wage_summary",
        domain="wages",
        description="Read-only summary of artisan work logs and wage summaries.",
        permission_note="Artisans may access only their own permitted wage records; broader access enforced by Express.",
    ),
    ErpToolDefinition(
        name="payment_summary",
        domain="payments",
        description="Read-only summary of payments, invoices, and financial settlements.",
        permission_note="Financial data requires Express ACCOUNTANT or authorized manager permissions.",
    ),
)

TOOL_DEFINITIONS_BY_NAME: dict[str, ErpToolDefinition] = {
    tool.name: tool for tool in REGISTERED_ERP_TOOLS
}


@dataclass(frozen=True)
class ToolExecutionResult:
    """Structured outcome of executing a single read-only ERP tool."""

    tool_name: str
    domain: str
    status: str  # "ok", "unavailable", "unauthorized", "forbidden", "error"
    available: bool
    source: str
    message: str
    data: Any = None
    endpoint_configured: bool = False


class BaseLiveErpProvider(ABC):
    """Abstract interface for read-only live ERP data providers.

    Subclasses or adapters bind agreed Express endpoint paths and schemas without
    coupling FastAPI directly to MongoDB.
    """

    @abstractmethod
    def is_tool_configured(self, tool_name: str) -> bool:
        """Return True when both Express base URL and the tool's endpoint path are configured."""

    @abstractmethod
    def query_tool(
        self,
        tool_name: str,
        auth_context: ExpressAuthContext,
        params: dict[str, Any] | None = None,
    ) -> ToolExecutionResult:
        """Execute a registered read-only ERP tool query."""


class ExpressLiveErpProvider(BaseLiveErpProvider):
    """HTTPX-backed read-only ERP provider delegating authorization and data to Express."""

    def __init__(
        self,
        express_client: ExpressApiClient,
        endpoint_paths: dict[str, str] | None = None,
        settings: Settings | None = None,
    ) -> None:
        app_settings = settings or get_settings()
        self._client = express_client
        raw_paths = (
            endpoint_paths
            if endpoint_paths is not None
            else app_settings.express_endpoint_paths
        )
        # Accept only paths keyed by explicitly registered tool names
        self._endpoint_paths: dict[str, str] = {
            name: path
            for name, path in raw_paths.items()
            if name in TOOL_DEFINITIONS_BY_NAME and path and path.strip()
        }

    def is_tool_configured(self, tool_name: str) -> bool:
        """Return True when Express base URL and a registered path exist for tool_name."""
        return self._client.is_configured and tool_name in self._endpoint_paths

    def query_tool(
        self,
        tool_name: str,
        auth_context: ExpressAuthContext,
        params: dict[str, Any] | None = None,
    ) -> ToolExecutionResult:
        """Call the agreed read-only Express endpoint for tool_name if configured."""
        tool_def = TOOL_DEFINITIONS_BY_NAME.get(tool_name)
        if tool_def is None:
            return ToolExecutionResult(
                tool_name=tool_name,
                domain="unknown",
                status="error",
                available=False,
                source="express_erp_api",
                message=f"Tool '{tool_name}' is not a registered ERP tool.",
                endpoint_configured=False,
            )

        if not self._client.is_configured:
            return ToolExecutionResult(
                tool_name=tool_def.name,
                domain=tool_def.domain,
                status="unavailable",
                available=False,
                source="express_erp_api",
                message=(
                    f"Live ERP data for '{tool_def.name}' is unavailable because "
                    "EXPRESS_API_BASE_URL is not configured."
                ),
                endpoint_configured=False,
            )

        endpoint_path = self._endpoint_paths.get(tool_def.name)
        if not endpoint_path:
            return ToolExecutionResult(
                tool_name=tool_def.name,
                domain=tool_def.domain,
                status="unavailable",
                available=False,
                source="express_erp_api",
                message=(
                    f"Live ERP endpoint contract for '{tool_def.name}' is not configured yet. "
                    "Agree on the Express endpoint path and register it in EXPRESS_ENDPOINT_PATHS."
                ),
                endpoint_configured=False,
            )

        try:
            response = self._client.get_json(
                path=endpoint_path,
                auth_context=auth_context,
                params=params,
            )
            payload = response.payload
            is_empty_payload = payload is None or payload == [] or payload == {}
            message = (
                f"Express backend returned an empty {tool_def.domain} dataset (0 records)."
                if is_empty_payload
                else f"Retrieved live {tool_def.domain} data from Express backend."
            )
            return ToolExecutionResult(
                tool_name=tool_def.name,
                domain=tool_def.domain,
                status="ok",
                available=True,
                source="express_erp_api",
                message=message,
                data=payload,
                endpoint_configured=True,
            )
        except ExpressAuthError as exc:
            return ToolExecutionResult(
                tool_name=tool_def.name,
                domain=tool_def.domain,
                status="unauthorized",
                available=False,
                source="express_erp_api",
                message=str(exc),
                endpoint_configured=True,
            )
        except ExpressForbiddenError as exc:
            return ToolExecutionResult(
                tool_name=tool_def.name,
                domain=tool_def.domain,
                status="forbidden",
                available=False,
                source="express_erp_api",
                message=str(exc),
                endpoint_configured=True,
            )
        except ExpressNotConfiguredError as exc:
            return ToolExecutionResult(
                tool_name=tool_def.name,
                domain=tool_def.domain,
                status="unavailable",
                available=False,
                source="express_erp_api",
                message=str(exc),
                endpoint_configured=False,
            )
        except ExpressClientError as exc:
            return ToolExecutionResult(
                tool_name=tool_def.name,
                domain=tool_def.domain,
                status="error",
                available=False,
                source="express_erp_api",
                message=str(exc),
                endpoint_configured=True,
            )


@dataclass
class ErpToolRegistry:
    """Registry enforcing that only registered read-only ERP tools can be invoked."""

    provider: BaseLiveErpProvider
    tools: dict[str, ErpToolDefinition] = field(
        default_factory=lambda: dict(TOOL_DEFINITIONS_BY_NAME)
    )

    def list_tools(self) -> list[dict[str, Any]]:
        """Return registered read-only tool metadata and configuration status."""
        return [
            {
                "name": tool.name,
                "domain": tool.domain,
                "description": tool.description,
                "permission_note": tool.permission_note,
                "read_only": tool.read_only,
                "configured": self.provider.is_tool_configured(tool.name),
            }
            for tool in self.tools.values()
        ]

    def is_registered(self, tool_name: str) -> bool:
        """Return True only if tool_name is explicitly registered."""
        return tool_name in self.tools

    def execute_tools(
        self,
        tool_names: list[str],
        auth_context: ExpressAuthContext | None = None,
        params_by_tool: dict[str, dict[str, Any]] | None = None,
    ) -> list[ToolExecutionResult]:
        """Execute a validated list of registered read-only ERP tools."""
        resolved_auth = auth_context or ExpressAuthContext()
        results: list[ToolExecutionResult] = []
        seen: set[str] = set()

        for tool_name in tool_names:
            if tool_name in seen:
                continue
            seen.add(tool_name)

            if not self.is_registered(tool_name):
                results.append(
                    ToolExecutionResult(
                        tool_name=tool_name,
                        domain="unknown",
                        status="error",
                        available=False,
                        source="express_erp_api",
                        message=f"Rejected unregistered tool '{tool_name}'.",
                        endpoint_configured=False,
                    )
                )
                continue

            tool_params = (params_by_tool or {}).get(tool_name)
            results.append(
                self.provider.query_tool(
                    tool_name=tool_name,
                    auth_context=resolved_auth,
                    params=tool_params,
                )
            )
        return results
