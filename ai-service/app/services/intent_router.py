"""Hybrid intent classification and tool routing for Document RAG vs Live ERP data."""

from dataclasses import dataclass, field
import json
import re
from typing import Literal

from app.services.erp_tools import REGISTERED_ERP_TOOLS, TOOL_DEFINITIONS_BY_NAME
from app.services.llm_service import BaseLLMProvider

IntentRouteType = Literal["document_rag", "live_erp", "combined"]

_DOCUMENT_CUES: tuple[str, ...] = (
    "sop",
    "manual",
    "policy",
    "policies",
    "guideline",
    "guidelines",
    "handbook",
    "procedure",
    "workflow",
    "document",
    "documents",
    "pdf",
    "rule",
    "rules",
    "regulation",
    "instruction",
    "instructions",
    "according to",
    "what does the",
    "how should",
    "how is",
)

_LIVE_TIME_OR_STATE_CUES: tuple[str, ...] = (
    "current",
    "currently",
    "live",
    "today",
    "today's",
    "now",
    "latest",
    "recent",
    "this week",
    "this month",
    "how many",
    "how much",
    "status",
    "summary",
    "summaries",
    "pending",
    "remaining",
    "balance",
    "total",
    "my ",
    "our ",
)

_TOOL_KEYWORD_MAP: dict[str, tuple[str, ...]] = {
    "inventory_summary": (
        "inventory",
        "stock",
        "raw material",
        "raw materials",
        "warehouse",
        "yarn stock",
        "cotton stock",
        "in stock",
    ),
    "customer_orders": (
        "customer order",
        "customer orders",
        "order status",
        "orders",
        "shipment",
        "dispatch",
        "delivery status",
        "pending order",
    ),
    "production_status": (
        "production status",
        "batch status",
        "batches",
        "active batch",
        "manufacturing status",
        "loom status",
        "production progress",
        "output today",
    ),
    "quality_summary": (
        "quality summary",
        "quality summaries",
        "quality inspection summary",
        "quality inspection summaries",
        "quality inspection results",
        "inspection summary",
        "inspection summaries",
        "recent inspections",
        "defect rate",
        "defect summary",
        "defects found",
        "pass rate",
        "failed inspection",
    ),
    "wage_summary": (
        "wage",
        "wages",
        "salary",
        "payroll",
        "artisan work",
        "artisan earnings",
        "payout",
        "piece rate earned",
    ),
    "payment_summary": (
        "payment",
        "payments",
        "invoice",
        "invoices",
        "financial summary",
        "accounts receivable",
        "accounts payable",
        "settlement",
    ),
}

_ROUTER_SYSTEM_PROMPT = """You are an intent and tool router for a Rural Manufacturing ERP AI assistant.
Classify the user's question into exactly one route_type:
- "document_rag": Questions about static manuals, SOPs, policies, procedures, or uploaded documents.
- "live_erp": Questions asking for live/current operational ERP data (inventory, customer orders, production batches, quality inspection summaries, artisan wages, or payments).
- "combined": Questions asking for BOTH policy/document guidance AND live ERP operational data.

You may ONLY select tools from the provided registered tool names. Never invent tool names, URLs, or queries.
Return strict JSON with keys: {"route_type": "...", "tools": ["..."], "reason": "..."}."""


@dataclass(frozen=True)
class RoutingDecision:
    """Result of intent classification and registered tool selection."""

    route_type: IntentRouteType
    selected_tools: list[str] = field(default_factory=list)
    used_llm: bool = False
    reason: str = ""


def _contains_phrase(text: str, phrase: str) -> bool:
    """Match phrase on word boundaries to avoid false substring hits."""
    pattern = r"(?<!\w)" + re.escape(phrase) + r"(?!\w)"
    return bool(re.search(pattern, text))


class IntentRouter:
    """Routes questions between Document RAG, registered Live ERP tools, or both."""

    def __init__(
        self,
        llm_provider: BaseLLMProvider | None = None,
        enable_llm_routing: bool = False,
    ) -> None:
        self._llm_provider = llm_provider
        self._enable_llm_routing = enable_llm_routing

    def classify(self, question: str) -> RoutingDecision:
        """Classify a question deterministically, optionally refined by configured LLM."""
        deterministic = self._classify_deterministically(question)

        if (
            self._enable_llm_routing
            and self._llm_provider is not None
            and self._llm_provider.is_configured
        ):
            llm_decision = self._classify_with_llm(question)
            if llm_decision is not None:
                return llm_decision

        return deterministic

    def _classify_deterministically(self, question: str) -> RoutingDecision:
        """Rule-based intent & registered tool classifier working offline."""
        lowered = (question or "").strip().lower()
        if not lowered:
            return RoutingDecision(
                route_type="document_rag",
                selected_tools=[],
                reason="Empty question defaults to document_rag validation.",
            )

        matched_tools: list[str] = []
        for tool_name, keywords in _TOOL_KEYWORD_MAP.items():
            if any(_contains_phrase(lowered, kw) for kw in keywords):
                matched_tools.append(tool_name)

        has_document_cue = any(_contains_phrase(lowered, cue) for cue in _DOCUMENT_CUES)
        has_live_cue = any(
            _contains_phrase(lowered, cue) for cue in _LIVE_TIME_OR_STATE_CUES
        )

        # Static policy/SOP questions mentioning a domain word without live cues stay document_rag
        # unless multiple live cues or unambiguous live-state keywords match.
        if not matched_tools:
            return RoutingDecision(
                route_type="document_rag",
                selected_tools=[],
                reason="No live ERP domain keywords matched; routing to Document RAG.",
            )

        if has_document_cue and not has_live_cue:
            # Static policy/SOP questions without live-state cues stay document_rag
            # unless the user explicitly asked for live status/summaries.
            if not any(
                _contains_phrase(lowered, kw)
                for kw in ("summary", "summaries", "status")
            ):
                return RoutingDecision(
                    route_type="document_rag",
                    selected_tools=[],
                    reason="Question asks about static policy/manual guidance; routing to Document RAG.",
                )

        if has_document_cue:
            return RoutingDecision(
                route_type="combined",
                selected_tools=matched_tools,
                reason="Question asks for both document guidance and live ERP operational data.",
            )

        return RoutingDecision(
            route_type="live_erp",
            selected_tools=matched_tools,
            reason="Question asks for live ERP operational data.",
        )

    def _classify_with_llm(self, question: str) -> RoutingDecision | None:
        """Use configured LLM to classify intent over registered tools, with strict allowlist."""
        if self._llm_provider is None or not self._llm_provider.is_configured:
            return None

        tools_catalog = "\n".join(
            f"- {tool.name} ({tool.domain}): {tool.description}"
            for tool in REGISTERED_ERP_TOOLS
        )
        user_prompt = (
            f"Registered ERP Tools:\n{tools_catalog}\n\n"
            f"User Question: {question.strip()}\n\n"
            "Respond with JSON only."
        )

        try:
            response = self._llm_provider.generate(
                system_prompt=_ROUTER_SYSTEM_PROMPT,
                user_prompt=user_prompt,
            )
            raw_text = response.content.strip()
            if raw_text.startswith("```"):
                raw_text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text).strip()
            parsed = json.loads(raw_text)
        except Exception:
            return None

        route_type = str(parsed.get("route_type", "")).strip()
        if route_type not in ("document_rag", "live_erp", "combined"):
            return None

        raw_tools = parsed.get("tools") or []
        if not isinstance(raw_tools, list):
            return None

        validated_tools = [
            str(name).strip()
            for name in raw_tools
            if str(name).strip() in TOOL_DEFINITIONS_BY_NAME
        ]

        if route_type == "document_rag":
            validated_tools = []
        elif not validated_tools:
            # Cannot route to live_erp or combined without at least one registered tool
            return None

        return RoutingDecision(
            route_type=route_type,  # type: ignore[arg-type]
            selected_tools=list(dict.fromkeys(validated_tools)),
            used_llm=True,
            reason=str(parsed.get("reason") or "Classified by configured LLM router."),
        )
