# Express ERP Backend — Required Read-Only API Contract for AI Service Integration

This document lists the exact endpoint details required from the Express backend developer to enable live ERP queries in `E:\ai-service`.

`E:\ai-service` **never connects directly to MongoDB** and **does not invent Express routes or schemas**.

---

## 1. Authentication & Security Contract (Required on All 6 Endpoints)

For every live ERP tool call, FastAPI sends a **read-only `GET`** request to Express with:

- **HTTP Method:** `GET` (read-only; redirects are not followed)
- **Headers Forwarded:**
  - `Accept: application/json`
  - `Authorization: <caller's Bearer JWT / Express auth header>`
  - `X-Internal-API-Key: <shared service-to-service secret matching INTERNAL_API_KEY>`

### Express Enforcement Requirements
1. Validate `X-Internal-API-Key` against the shared service key.
2. Validate the caller's `Authorization` header (return `401 Unauthorized` if missing or invalid).
3. Enforce role-based and record-level permissions (return `403 Forbidden` when unauthorized):
   - **`wage_summary`:** Artisans may only receive their own permitted wage records; supervisors/managers/accountants per Express policy.
   - **`payment_summary`:** Restrict strictly to `ACCOUNTANT` or authorized manager roles.
   - **`inventory_summary`, `customer_orders`, `production_status`, `quality_summary`:** Enforce standard Express user/role scoping.
4. Return `application/json` with HTTP `200 OK` (return `[]` or `{}` cleanly when 0 matching records exist).

---

## 2. Six Registered Tools Awaiting Express Endpoint Paths

Please provide the agreed relative path (and optional supported query parameters / JSON shape) for each of the following 6 registered tool names:

| # | Tool Name (Fixed in FastAPI) | Domain | Purpose | Required Express Role Scope | Express Relative Path (To Fill) |
|---|---|---|---|---|---|
| 1 | `inventory_summary` | `inventory` | Read-only summary of current raw material & finished goods stock levels | Express user/role permissions | *Pending from backend developer* |
| 2 | `customer_orders` | `orders` | Read-only summary of customer orders and fulfillment/dispatch status | Express user/role permissions | *Pending from backend developer* |
| 3 | `production_status` | `production` | Read-only summary of active manufacturing batches and production progress | User/supervisor/manager permissions | *Pending from backend developer* |
| 4 | `quality_summary` | `quality` | Read-only summary of fabric quality inspection results and defect counts | Express user/role permissions | *Pending from backend developer* |
| 5 | `wage_summary` | `wages` | Read-only summary of artisan work logs and wage summaries | Artisan self-scope / authorized roles | *Pending from backend developer* |
| 6 | `payment_summary` | `payments` | Read-only summary of payments, invoices, and financial settlements | `ACCOUNTANT` / authorized manager only | *Pending from backend developer* |

---

## 3. Configuration Required in `E:\ai-service\.env` Once Agreed

Once the Express backend exposes these 6 read-only routes, configure `E:\ai-service\.env` (and keep secrets out of Git):

```ini
INTERNAL_API_KEY=<matching-shared-secret-with-express>
EXPRESS_API_BASE_URL=http://localhost:5000
EXPRESS_API_TIMEOUT_SECONDS=10
EXPRESS_ENDPOINT_PATHS={"inventory_summary":"<path>","customer_orders":"<path>","production_status":"<path>","quality_summary":"<path>","wage_summary":"<path>","payment_summary":"<path>"}
```

After restarting Uvicorn, verify configuration via `GET http://localhost:8000/api/v1/chatbot/tools` (should show `"express_configured": true` and `"configured": true` for all 6 tools).
