# AgriByte — Rural Manufacturing ERP

A hackathon-stage **Rural Manufacturing ERP** for a village artisan cluster (handloom/textile).
Milestones implemented: **M0–M10** (Foundation, Auth/RBAC, Master Data, Inventory/Orders, Procurement/AI, Production/Workforce, Quality/Wages/Payments, Dashboard/Reports/Assistant, Deployment Readiness, Selective Enhancements & Demo Hardening).

Architecture (locked blueprint, `docs/blueprint/`):

- **Backend:** Node.js current LTS + Express (modular monolith), Mongoose → **MongoDB Atlas M0**, Zod, JWT (HS256, 8 h), bcryptjs (cost 10), Pino, Helmet, CORS allowlist, rate limiting, central `PERMISSIONS` RBAC. ES modules.
- **Frontend:** React + Vite, JavaScript ES modules + JSDoc, Tailwind CSS, React Router, Axios, TanStack Query, react-i18next (English + Tamil).
- **AI service:** optional, stateless **FastAPI** (`GET /health`, `POST /v1/inventory/recommend`). Internal `X-Internal-Key`. **No MongoDB.** Node falls back deterministically (`node-fallback`) if FastAPI is unavailable.
- **No Docker. No Kubernetes.** Three local terminals.

Seven roles: `ADMIN`, `MANAGER`, `STOREKEEPER`, `SUPERVISOR`, `INSPECTOR`, `ACCOUNTANT`, `ARTISAN`.

---

## 1. Prerequisites

- **Node.js current LTS** (see `backend/.nvmrc`; tested on Node 22). npm.
- **Python 3.11+** (3.11 tested).
- **MongoDB Atlas M0** (or no database yet — the app boots; `/api/health` then reports `not_configured`/`disconnected`, and login/user routes cannot reach the DB until `MONGODB_URI` is set). No local MongoDB, no Docker.

---

## 2. Local development (Windows PowerShell)

Create environment files:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
# FastAPI reads process environment variables; see ai-service/.env.example for names.
```

Edit `backend/.env`:

| Variable | What to set |
|---|---|
| `MONGODB_URI` | Atlas connection string, e.g. `mongodb+srv://erp_app:PASSWORD@cluster.example.mongodb.net/erp?retryWrites=true&w=majority`. Least-privilege `readWrite` user on the `erp` DB. **Do not commit.** |
| `JWT_SECRET` | **≥ 32 random bytes.** Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`. In development an ephemeral secret is generated if unset; **required in production.** |
| `SEED_DEFAULT_PASSWORD` | Password used by `npm run seed:users`. Min 8. **Never commit.** |
| `CORS_ORIGINS` | `http://localhost:5173` (+ your frontend origin in production). Comma-separated. No `*`. |

Other backend vars (defaults shown in `.env.example`): `PORT=5000`, `NODE_ENV=development`, `JWT_EXPIRES_IN=8h`,
`USE_TRANSACTIONS=auto`, `LOG_LEVEL=info`, `AI_SERVICE_URL`, `AI_INTERNAL_KEY`.

### Terminal 1 — Backend

```powershell
cd backend
npm install
npm run dev
```

API base: `http://localhost:5000/api`. Health: `GET http://localhost:5000/api/health`.

### Terminal 2 — Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. `VITE_API_URL=http://localhost:5000/api`. **No secrets in `VITE_*`.**

### Terminal 3 — Python (optional FastAPI service)

```powershell
cd ai-service
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Health: `GET http://localhost:8000/health`. `INTERNAL_API_KEY` protects `GET /v1/internal/ping` (send header `X-Internal-Key`).
Without the correct key you get HTTP 401. If `INTERNAL_API_KEY` is unset, keyed calls are refused. `PORT`, `LOG_LEVEL`.
Production start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.

---

## 3. Seed demonstration accounts

```powershell
cd backend
npm run seed:users          # requires SEED_DEFAULT_PASSWORD in backend/.env or environment
```

Requires `MONGODB_URI`, `SEED_DEFAULT_PASSWORD` (min 8). **Passwords are never printed.**
Idempotent: re-running is safe; no duplicate accounts. Fails with an actionable error if `SEED_DEFAULT_PASSWORD` is missing.

| Login identifier | Role | Notes |
|---|---|---|
| `admin@erp.demo` | ADMIN | Cluster administration + user management |
| `manager@erp.demo` | MANAGER | Business + manufacturing management; reads user list |
| `store@erp.demo` | STOREKEEPER | Inventory + procurement operations |
| `supervisor@erp.demo` | SUPERVISOR | Production + artisan workforce |
| `inspector@erp.demo` | INSPECTOR | Quality inspection |
| `accounts@erp.demo` | ACCOUNTANT | Wages + payments + reports |
| `9000030001` | ARTISAN | **ART-001 Meena**; `artisanId` linked; personal work + wages |

Password for all demo accounts: value of `SEED_DEFAULT_PASSWORD`. Log in at `/login`. Login accepts **email or phone**.
The ARTISAN identifier is phone `9000030001`. Language `en` / `ta`. Token expiry **8 h**. Logout discards the token.

Build `syncIndexes` (optional; automatic in development, off in production): `npm run db:indexes`.

M2 master-data seed: `npm run seed:m2`. M3 opening inventory seed: `npm run seed:m3`. Both are idempotent and refuse non-`erp` databases by default. **Atlas safety:** run only when `MONGODB_URI` targets database `erp`, health reports `database.connected=true`, `database.dbName="erp"`, and no unintended existing inventory conflicts are present. Never print connection strings or secrets.

---

## 4. Tests

**Backend** (single worker; in-memory MongoDB replica set if `mongodb-memory-server` can download its binary; otherwise DB tests need `MONGODB_URI`):

```powershell
cd backend
npm test                 # vitest run --pool=forks --poolOptions.forks.singleFork
```

**Python:**

```powershell
cd ai-service
.venv\Scripts\activate
pytest -q
```

**Frontend production build:**

```powershell
cd frontend
npm run build
```

---

## 5. API surface implemented (M0 + M1 + M2 + M3)

Envelope: `{ "success": true, "data": {...} }` / `{ "success": false, "error": { "code", "message", "details"? } }`.
Validation 422 `VALIDATION_ERROR`; 401 `UNAUTHENTICATED`; 403 `FORBIDDEN`; 404 `NOT_FOUND`; 409; 429 `RATE_LIMITED`. Request ids (`X-Request-Id`).

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | App status, DB connectivity, transaction support, environment, missing config |
| POST | `/api/auth/login` | Public (rate-limited 10 / 15 min / IP) | `{identifier,password}`; email or phone; returns `{token,user}` |
| GET | `/api/auth/me` | Authenticated | Current user from database |
| PATCH | `/api/auth/me` | Authenticated | `{language}` `en` / `ta` |
| POST | `/api/auth/change-password` | Authenticated | `{currentPassword,newPassword}` (min 8) |
| GET | `/api/users` | `users:read` (ADMIN, MANAGER) | List users |
| POST | `/api/users` | `users:create` (ADMIN) | `{name,email\|phone,role,artisanId?,tempPassword}`; ARTISAN requires `artisanId` |
| PATCH | `/api/users/:id` | `users:manage` (ADMIN) | `{role?,status?}`; no self role elevation; last active ADMIN protected |
| POST | `/api/users/:id/reset-password` | `users:reset-password` (ADMIN) | Returns temporary password **once**; `mustChangePassword` |

FastAPI (port 8000): `GET /health`; `GET /v1/internal/ping` (`X-Internal-Key`).

### RBAC

Single `PERMISSIONS` map in `backend/src/config/permissions.js`; `authorize(permission)` middleware; `scopeToSelf`.
**Segregation of duties:** `wages:run`, `payments:create` are `ACCOUNTANT`-only; **ADMIN cannot** run wages or record payments (read-only financial visibility). ADMIN may do what MANAGER may, except those two. ARTISAN accesses only own records (`artisanId` from token, never client). Future `/api/me/*` routes follow Section 13.

### Audit logs

Append-only `auditLogs`. Audited: `LOGIN_SUCCESS`, `USER_CREATED`, `USER_ROLE_CHANGED`, `USER_ACTIVATED`, `USER_DEACTIVATED`, `PASSWORD_RESET`, `PASSWORD_CHANGED`. No passwords, hashes, JWTs, secrets. Fields `actorId actorRole action entityType entityId summary before after requestId at`.

### M2 — Master data

- `GET/POST /api/customers`, `GET/PATCH /api/customers/:id`
- `GET/POST /api/products`, `GET /api/products/:id`
- `GET/PUT /api/products/:id/bom`, `GET /api/products/:id/bom/calculate?qty=100`
- `GET/POST /api/suppliers`, `PATCH /api/suppliers/:id`
- `GET/POST /api/materials`, `GET/PATCH /api/materials/:id`
- Customers `CUST-001…`, suppliers `SUP-001…`, generated sequences; product SKU / material code uniqueness; product integer-paise prices; versioned BOM `ACTIVE` + `ARCHIVED`, version+1, no duplicate materials, unit match, `qtyPerUnit>0`, `0≤wastagePercent≤50`.
- BOM formula `requiredQty=roundQty(qtyPerUnit × orderQty × (1 + wastagePercent / 100))`.
- Raw materials in **inventory**; `YARN DYE THREAD PACKAGING OTHER`; `kg g m pc l`; zero on creation; catalogue PATCH rejects `onHand`, `reserved`, `stockVersion`; pack size + reorder validation.
- Frontend: Customers (+detail), Products + BOM editor + calculator, Suppliers, Inventory; role-aware nav; i18n keys; create/edit; search + pagination + status; loading/empty/error; currency `₹` + integer-paise fields.
- Seed: `npm run seed:m2`. Stable keys `CUST-001…003`, `TWL-001`, `TWL-002`, `RM-YARN40`, `RM-DYE-RX`, `RM-BORD`, `RM-BAG`, `SUP-001`, `SUP-002`, Section 24 BOM; idempotent; no overwrites; conflicts reported; **no stock-counter writes**.

### M3 — Inventory ledger + orders

- Append-only `stockMovements`. Types `RECEIPT RESERVE RESERVATION_RELEASE ISSUE RETURN ADJUSTMENT SCRAP`; fields incl `materialId type onHandDelta reservedDelta onHandAfter reservedAfter refType refId orderId batchId reason idempotencyKey actorId`; unique `idempotencyKey`; replay `replayed:true`; no update/delete routes.
- **Only `inventory.service.applyMovement` changes `onHand` / `reserved`.** Guarded atomic native MongoDB pipeline `$add` + `$round(3)`, `stockVersion++`, DB-enforced `onHand≥0`, `reserved≥0`, `reserved≤onHand`, availability guards; `roundQty`; deterministic keys `<REF>:<id>:<TYPE>:<materialId>`; non-transaction restore + keyed recovery; optional session; `withTransaction`.
- `STOCK_RULES`; `ISSUE` reserved + unreserved guards; `ADJUSTMENT` signed + reason; `SCRAP` + reason; `RETURN`; `RESERVATION_RELEASE`; reason mandatory; quantities max 3 dp; permissions.
- `GET /api/inventory/movements` read-only; `GET /api/inventory/reconcile?materialId=`; `storedCounters`, `ledgerTotals`, `driftOnHand`, `driftReserved`, invariants; no silent repair.
- `computeMaterialPlan`; formula `available=onHand-(reserved-reservedForThisOrder)`, `required`, `shortage=max(0,required-available)`, `projectedAfter=available-required`, `recommendedQty=ceil(max(0,required+reorderLevel-available)/packSize)×packSize`, statuses `SHORTAGE BELOW_REORDER OK`; pre-reservation C1; saved snapshot never recomputed after reservation.
- Orders `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`, `PATCH /api/orders/:id`, `POST /:id/check-materials`, `POST /:id/confirm`, `POST /:id/cancel`, `POST /:id/deliver` (full paths under `/api/orders`).
- Order `orderNo ORD-YYYY-0001`; `customerId`; `orderDate`; `deadline`; 1–20 lines; integer `qty`; snapshot `sku productName unitPricePaise bomVersion`; integer `unitPricePaise`, `totalPaise`; `acceptedQty`; `materialPlan`; `planCheckedAt`; `statusHistory`; `cancelReason`; `cancelledAt`; `deliveredAt`; notes; server-generated `orderNo`; no hard delete.
- `DRAFT→CONFIRMED→AWAITING_MATERIALS/READY_FOR_PRODUCTION`, M3 confirm `DRAFT→AWAITING_MATERIALS|READY_FOR_PRODUCTION`; `CONFIRMED` transitional; `AWAITING_MATERIALS→READY_FOR_PRODUCTION`, `READY_FOR_PRODUCTION→IN_PRODUCTION`, `IN_PRODUCTION→QUALITY_CHECK`, `QUALITY_CHECK→IN_PRODUCTION/READY_FOR_DELIVERY`, `READY_FOR_DELIVERY→COMPLETED`; cancellation pre-`IN_PRODUCTION`; `CANCELLED`. Lines frozen after confirmed; PATCH DRAFT only; cancellation blocked after `IN_PRODUCTION`; delivery only `READY_FOR_DELIVERY→COMPLETED`; transitions through `orders.service.transition()`.
- `check-materials` read-only; output `requiredQty available shortage projectedAfter status recommendedQty materialId code name unit`; summary `shortageCount canReserveAll`; no stock change. `CUSTOMER` / product + active versioned BOM; unit price default; customer/product validation.
- Confirm `Idempotency-Key` UUID; pre-reservation plan; `RESERVE` `min(requiredQty,available)`; `reservedQty`; `shortage`; final `AWAITING_MATERIALS` if any shortage else `READY_FOR_PRODUCTION`; `AWAITING_MATERIALS` doesn't mean production ready; only shortages block vs below-reorder.
- Confirm keys `ORDER:<orderId>:RESERVE:<materialId>`; cancellation keys `ORDER:<orderId>:RESERVATION_RELEASE:<materialId>`; replay same key; `IDEMPOTENCY_KEY_REUSED`; `INVALID_STATE`; no double reservation; keyed per-material retry; order-last fallback; transaction atomic; partial recovery.
- Cancellation `RESERVATION_RELEASE` only `reservedQty` for this order; `reservedQty` history + reconciliation; repeated cancellation no repeated release; no `onHand` change on cancel; reservations restored; `cancelReason`.
- Audit `ORDER_CREATED`, `ORDER_UPDATED`, `ORDER_CONFIRMED`, `ORDER_CANCELLED`, `ORDER_DELIVERED`, `ORDER_STATUS_CHANGED`, plus master-data audit; append-only sanitized.
- Frontend Orders list + create + detail **Overview + Materials**; customer + product + multi-line + qty + price + deadline + notes; `formatPaise`; `formatQty`; total; check + confirm; shortage in red; `recommendedQty`; `recommendedQty` from server; shortage vs below reorder; `ConfirmDialog`; cancel reason; status; read-only check + explicit confirmation; disabled upcoming only; no M4 screens.
- Seed: `npm run seed:m3`. Runs idempotent M2 then opening `ADJUSTMENT OPENING_BALANCE` + `RESERVE OPENING_COMMITMENT` **only through `applyMovement`**; no reset; no duplicates; drift/conflict reporting. Opening stock `RM-YARN40 20/5`, `RM-DYE-RX 3/.5`, `RM-BORD 4/1`, `RM-BAG 60/0`. `SEED_ACTOR_ID` system ObjectId.
- `npm run db:indexes` includes customers products BOM suppliers rawMaterials stockMovements orders counters + M1. `docs/api-contract.md` M2/M3 contract.

---

## 6. Security controls

bcryptjs cost 10; `passwordHash` `select:false`, never returned; no plaintext; min length 8; no public registration; DB status rechecked every request; immediate deactivation; JWT HS256; `JWT_SECRET` ≥32 random bytes; 8 h expiry; safe error responses; no stack in production; no secrets in logs (pino redact); Helmet; CORS allowlist (no `*`); body 100 KB; Zod `.strict()`; Mongo `$`/`.` sanitization; `sanitizeFilter`; ObjectId checks; login rate limit 10/15 min; general 300/15 min; trust proxy 1; request ids; no password/token logging.

---

## 7. First deployment preparation (NOT deployed)

`render.yaml` at repo root. Topology: **Render Static Site** (frontend) + **Render Web Service** (Node API); **MongoDB Atlas M0**. Python service local-only for M0/M1; full hosted deployment can follow in M8; **no Python web service in render.yaml**. No cloud resources created; no pushes; no secrets.

### Required environment variables

**API (Render Web Service):** `NODE_ENV=production`, `PORT` (Render sets), `MONGODB_URI`, `JWT_SECRET` (≥32 random bytes), `JWT_EXPIRES_IN=8h`, `CORS_ORIGINS` (exactly the static-site origin; plus localhost for local), `USE_TRANSACTIONS=auto`, `LOG_LEVEL=info`, `AI_SERVICE_URL`, `AI_INTERNAL_KEY`. `SEED_DEFAULT_PASSWORD` only for local/one-off seeding. Render env vars, never repo.

**Frontend (Render Static Site, build-time):** `VITE_API_URL=https://<api-service>.onrender.com/api`. Rebuild after changing. No secrets in `VITE_*`. SPA rewrite `/* → /index.html` (in render.yaml). Health check `/api/health`. Build `npm ci && npm run build`, publish `dist`. 

**Frontend service build:** `npm ci` + `npm run build`. **API build:** `npm ci`. **API start:** `npm start`. `.nvmrc`. `trust proxy`. Ephemeral FS; no uploads/SQLite; no keep-alive pinger; Render free web services sleep after 15 min idle, cold start up to ~1 min; 750 instance-hours/month shared; don't run 24/7 pings; Atlas M0 512 MB / 100 ops/s; `maxPoolSize:10`; `serverSelectionTimeoutMS:8000`. Frontend shows "Waking the server…" style state; `GET /api/health` on load. **App name `agribyte`.** 

### MongoDB Atlas setup (manual, requires user approval + credentials)

1. Create Atlas project + **M0** cluster in a region near India; confirm running.
2. Database user `erp_app`, generated password, `readWrite` on `erp` DB only.
3. Network access `0.0.0.0/0` for the hackathon demo (tighten later); TLS on.
4. Connection string + `retryWrites=true&w=majority`; DB name `erp`.
5. From laptop: `npm run db:indexes`, `npm run seed:users`. Check `GET /api/health` for `transactionsSupported`.
6. Set `MONGODB_URI` in Render; redeploy.

### Deployment verification commands (local equivalents + live checks)

```powershell
# Local health
curl http://localhost:5000/api/health
curl http://localhost:8000/health

# Against a live URL after approval + real env vars are configured:
$API = "https://<api-service>.onrender.com"
$WEB = "https://<static-site>.onrender.com"
curl "$API/api/health"
curl "$WEB"                     # login page
# login check (use a seed account; password from SEED_DEFAULT_PASSWORD; not printed):
$body = @{ identifier = "manager@erp.demo"; password = $env:SEED_DEFAULT_PASSWORD } | ConvertTo-Json
curl -Method POST "$API/api/auth/login" -ContentType application/json -Body $body
# CORS check: login from the static-site origin in a browser; no CORS error.
```

**Blocked until external configuration:** live verification requires a real Atlas `MONGODB_URI`, `JWT_SECRET`, `CORS_ORIGINS`, seeded password, a Render account, and explicit approval to create resources + push. **This repo has not been deployed; no live URL has been verified.**

---

## 8. Blueprint

Authoritative source: `docs/blueprint/part-1-sections-1-6.txt`, `part-2-sections-7-11.txt`, `parts-3-6-sections-12-28.txt`.
Contract: `docs/api-contract.md`. Checklists: `docs/checklists.md`. Rules for agents: `AGENTS.md`.
Blueprint files are preserved verbatim; no module may silently redesign them.

### Free-tier notes

Render free web services sleep after 15 min idle; cold starts up to ~1 min; shared 750 h/month; ephemeral disk; no private networking. Atlas M0 512 MB, 100 ops/sec. No continuous keep-alive. Restrict Atlas `0.0.0.0/0` IP allowlist to a trusted `/32` IP before production freeze.

---

## 9. Hackathon Demo Runbook

1. **Warm up (10 min before demo):** `node scripts/warmup.mjs <apiUrl> <aiUrl>` (or `http://localhost:5000 http://localhost:8000`).
2. **Smoke check (non-destructive):** `SEED_DEFAULT_PASSWORD=<pw> node scripts/smoke.mjs <apiUrl> <webUrl> <aiUrl>`.
3. **11-step walkthrough (handloom cluster `TWL-001` × 100):**
   1) Log in as `manager@erp.demo` → inspect Dashboard KPIs & activity.
   2) Browse Customers (`CUST-001`), Products (`TWL-001` + BOM calculate).
   3) Check Inventory & low-stock / ledger (`/inventory`).
   4) Create order (`ORD-2026-0001`), run read-only material check (shortages: Yarn 16.5 kg, Bag 40 pc), confirm (`AWAITING_MATERIALS`), view AI recommendation (`ai-service` or `node-fallback`).
   5) Create PO prefilled from recommendation, log in as `store@erp.demo` → Receive PO (`READY_FOR_PRODUCTION`).
   6) Log in as `supervisor@erp.demo` → Create batch (`BATCH-0001`), issue materials, assign 5 artisans, mark attendance (`PRESENT`), record & verify outputs (`PENDING_QC`).
   7) Log in as `inspector@erp.demo` → Initial QC: 98 accepted, 2 `COLOUR_BLEED` `REWORK` tagged to Meena (`E-W3`) → Reinspection: 2 accepted (`QC_PASSED`, order `READY_FOR_DELIVERY`).
   8) Log in as `accounts@erp.demo` → Wage preview (**₹6,890** before reinspection, **₹7,000** after), generate wages, record 5 payments (`₹0` pending). Also check `9000030001` (ARTISAN Meena) in Tamil (`/my-work`, `/my-wages`).
   9) Deliver order (`COMPLETED`).
   10) View Dashboard & 3 MVP Reports (`/reports`) + Export CSV.
   11) Ask Assistant (`/ai`): `"What is the status of ORD-2026-0001?"` (`Rule-based, data-grounded`).
4. **Backup if Render/FastAPI is cold:** Run the 3 terminals locally (`backend`, `frontend`, optional `ai-service`). If FastAPI is down, Node automatically serves `node-fallback` recommendations with zero downtime.
