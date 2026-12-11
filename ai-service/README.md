# AgriByte AI Service (FastAPI + Vishwa Chatbot)

Stateless, database-free **Python + FastAPI** service for AgriByte Rural Manufacturing ERP.
Never connects directly to MongoDB.

## Endpoints

### AgriByte Core (Preserved)
- `GET /health` — Health check (`status`, `version`, `uptimeSec`).
- `GET /v1/internal/ping` — Internal health ping *(requires `X-Internal-Key`)*.
- `POST /v1/inventory/recommend` — Deterministic rule-based inventory recommendation *(requires `X-Internal-Key`)*.

### Vishwa Chatbot & Document RAG (Integrated)
- `GET /api/v1/chatbot/status` — Chatbot module status.
- `GET /api/v1/chatbot/tools` — List registered read-only ERP query tools and Express configuration status.
- `GET /api/v1/chatbot/llm-health` — Diagnostic check for configured LLM provider connectivity.
- `POST /api/v1/chatbot/ask` — Ask a question routed across Document RAG, read-only Express ERP tools, or both (`{ "question": "..." }`) *(requires `X-Internal-API-Key`; the Node proxy forwards the caller's `Authorization` header for live ERP tools)*.
- `POST /api/v1/documents/ingest` — Upload & index a `.pdf`, `.docx`, or `.txt` document into ChromaDB *(requires `X-Internal-API-Key`)*.
- `GET /api/v1/documents` — List ingested documents and chunk counts *(requires `X-Internal-API-Key`)*.
- `GET /api/v1/quality/status` — Quality vision scaffolding status.
- `GET /api/v1/quality/model-status` — Phase 4/4.1 YOLO11s-seg fabric defect checkpoint readiness & policy.
- `POST /api/v1/quality/inspect` — Upload a fabric image (`.jpg`, `.jpeg`, `.png`, `.bmp`, `.webp`) for defect bounding boxes & polygon masks *(assistant output only; human review required)*.
- `GET /api/v1/forecast/status` — Phase 7 demand forecasting readiness, supported methods, and Express history configuration.
- `POST /api/v1/forecast/demand` — Explainable demand forecasting (`moving_average`, `weighted_moving_average`, `seasonal_naive`, `holt_winters`) with `insufficient_data` safeguards.

## Environment Variables

See `ai-service/.env.example` for all supported variables:
- `PORT` (default `8000`)
- `INTERNAL_API_KEY` (shared secret matching backend `AI_INTERNAL_KEY`)
- `LOG_LEVEL` (default `info`)
- `LLM_PROVIDER` (`none` or `openai_compatible`), `LLM_API_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`
- `EMBEDDING_MODEL_NAME` (default `intfloat/multilingual-e5-small`), `EMBEDDING_DEVICE=cpu`
- `CHROMA_PERSIST_DIRECTORY` (default `./data/chroma`), `CHROMA_COLLECTION_NAME=erp_documents`
- `EXPRESS_API_BASE_URL`, `EXPRESS_ENDPOINT_PATHS`, `ENABLE_LLM_INTENT_ROUTING`
- `FABRIC_DEFECT_MODEL_PATH` (default `app/models/fabric_defect/exp_b_yolo11s_seg/best.pt`), `FABRIC_DEFECT_CONFIDENCE_THRESHOLD`, `FABRIC_DEFECT_DEVICE`
- `EXPRESS_DEMAND_HISTORY_ENDPOINT`, `FORECAST_MIN_OBSERVATIONS_MA`, `FORECAST_MIN_SEASONAL_CYCLES`

## Local Startup (Windows PowerShell)

```powershell
cd ai-service
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

## Render Production Start

```bash
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

## Tests

```powershell
cd ai-service
.\.venv\Scripts\python -m pytest -q
```
