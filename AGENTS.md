# AGENTS.md — AgriByte Rural Manufacturing ERP

Guidance for any AI coding agent (OpenCode sessions, review agents) working in this repository.
**Read this file first.** The complete product specification is `docs/blueprint/` (Parts 1–6, Sections 1–28).
The API contract sync point is `docs/api-contract.md`. Checklists live in `docs/checklists.md`.
**No module may silently redesign the approved blueprint.** If a guideline seems to conflict, follow the blueprint and say so.

---

## 1. Project purpose

AgriByte is a **Rural Manufacturing ERP** for a village artisan cluster (handloom/textile, ~30–50 artisans).
It connects one event chain:

order → BOM explosion → shortage → procurement → stock receipt → production batch → assignment →
attendance → production entries → supervisor verification → quality inspection → piece-rate wages → payment → order completion.

Hackathon scope (24 h). Currently implemented milestones: **M0 (foundation), M1 (authentication + RBAC + first deployment prep), M2 (master data), M3 (inventory ledger + orders)**.
**Do not start M4** or create procurement, production, workforce, quality, wages, payments, dashboard, reporting or later modules.

---

## 2. Locked technology stack

**Frontend:** React + Vite, JavaScript ES modules + JSDoc, Tailwind CSS, React Router, Axios, TanStack Query, react-i18next.
**Backend:** Node.js current LTS (pinned in `backend/.nvmrc`), Express.js, REST API, **Mongoose**, **Zod**, JWT (HS256, `jsonwebtoken`), **bcryptjs** (cost 10), Pino, Helmet, CORS, express-rate-limit. ES modules.
**Database:** MongoDB Atlas M0. No local MongoDB. No Docker (local or otherwise).
**Python AI service:** FastAPI, stateless, optional, **no MongoDB**. **No forecasting or inventory AI in M0/M1.**
**No** Kubernetes, no microservices beyond the one optional FastAPI service, no unnecessary dependencies/infrastructure.
Node.js is the primary backend; Express owns authentication, authorization, database access and business logic.
Python (FastAPI) never connects to MongoDB; it receives everything it needs in request bodies. If FastAPI is down, the ERP keeps working.
**Critical business calculations must eventually remain available in Node.js.**

Repository root is `agribyte`. No nested project directory.

---

## 3. Architecture

Modular monolith. Request pipeline:

```
request → requestId → helmet/cors → rateLimit → json(100kb) → mongoSanitize
        → authenticate → authorize(permission) → validate(zod) → controller(thin) → service → model
        → response envelope { success, data, meta? } → errorHandler (central)
```

- **Only `POST /api/auth/login`, `GET /api/health`, and FastAPI `GET /health` are public.** Every other route requires `authenticate` + `authorize`.
- `authenticate` verifies JWT (HS256), loads user fresh from MongoDB by `sub`, rejects missing / `INACTIVE` users, checks actual DB status on **every** request. Sets `req.user = { id, role, artisanId }`.
- `authorize(permission)` checks the central `PERMISSIONS` map (`backend/src/config/permissions.js`). **No scattered role checks.**
- `scopeToSelf` forces `artisanId` from `req.user`, never from client input. All `/me/*` routes derive artisan identity from the token. An ARTISAN can only see their own records.
- Cross-cutting `auditService.log(...)` called by **services**. `auditLogs` + `stockMovements` are append-only. `auditLogs` never contain passwords, hashes, JWTs or secrets.
- `AppError(code, httpStatus, message, details)`. Central `errorHandler`. `asyncHandler` wraps async routes. No stack traces / secrets in production responses.
- `inventory.service.applyMovement` is the only place inventory changes; eventually **all** inventory updates go through `inventory.service.applyMovement`. (Not implemented in M0/M1; future rule.)

---

## 4. Folder conventions

```
agribyte/
├── AGENTS.md  README.md  render.yaml  .gitignore
├── docs/        blueprint/ api-contract.md checklists.md
├── contracts/   shared golden fixtures (shared Node + Python tests)
├── scripts/     smoke.mjs warmup.mjs (deployment helpers)
├── backend/
│   ├── package.json .env.example .nvmrc vitest.config.js
│   ├── src/
│   │   ├── server.js  app.js
│   │   ├── config/   env.js db.js logger.js constants.js permissions.js
│   │   ├── common/   errors/ middleware/ audit/ utils/
│   │   ├── modules/  auth health (+future modules per Section 21; module list locked)
│   │   └── seed/     seedUsers.js syncIndexes.js
│   └── tests/
├── ai-service/  app/{main,config,security}.py app/routers app/services tests requirements.txt .env.example
└── frontend/
    ├── package.json vite.config.js tailwind.config.js .env.example index.html
    └── src/  main.jsx App.jsx app api auth components features i18n lib
```

**Module boundaries (enforced):**
- Each module owns `routes`, `controller`, `service`, `validator`, `model`. Routes contain no logic. Controllers are thin; **no business logic in controllers**; controllers never touch models. Services hold business rules; services never read `req`/`res`. Models are never imported by other modules. Cross-module calls go **through services only**. Modules call each other's `*.service.js`, never another module's model (C6).
- **Frontend API communication happens only through `src/api`.** Pages/components call hooks / `src/api/*`, not `axios` directly.
- **Constants and enums defined once** in `backend/src/config/constants.js`, mirrored to frontend if needed.
- **FastAPI must not connect to MongoDB.** No knowledge of users, roles, or Mongo.

---

## 5. Coding standards

- JavaScript ES modules, Node.js current LTS. Strict `.strict()` Zod schemas on **every** body, query and param. `sanitizeFilter`. Block `$`-prefixed / dotted keys in untrusted input (custom mongo-sanitize if `express-mongo-sanitize` is incompatible with the installed Express version; document it).
- **ObjectId validation** (24-hex regex + `mongoose.Types.ObjectId.isValid`); reject malformed ids; reject operator-injection objects.
- Add **JSDoc** to non-trivial functions. Descriptive names. Small coherent commits. Keep it lightweight (8 GB RAM laptop); single-worker tests.
- Strict schemas, `timestamps: true`, `toJSON` strips `__v` and `passwordHash`. No hard deletes of business records; use `status`. No `$where`, no server-side JS. Every sorted field indexed.
- **No silent `catch`.** Errors are rethrown, converted to `AppError`, or logged with pino; audit-logging failures are caught + logged, never break business ops.
- Never log passwords, password hashes, JWTs, `Authorization` headers, `X-Internal-Key`, `JWT_SECRET`, `AI_INTERNAL_KEY`, `SEED_DEFAULT_PASSWORD`, or per-person wage amounts at `info`. Pino `redact`. Never put secrets in `VITE_*`.

### Locked future business rules (already binding, even though modules aren't built)

- **All money values use integer paise** (fields named `*Paise`); UI formats ₹. Never floats for money.
- **Quantities use the `roundQty` utility with a maximum of three decimal places.** Money is not a quantity.
- **All inventory updates go through `inventory.service.applyMovement`.** `inventory` is the only code that changes `onHand`/`reserved`, guarded atomic conditional updates + append-only ledger + idempotency keys.
- **Stock movements and audit logs are append-only.** No update/delete; no routes.
- **Controllers must not contain business logic.**
- **Modules must communicate through services, not another module's models.**
- **FastAPI must not connect to MongoDB.**
- **Frontend API communication must happen through `src/api`.**
- No negative stock, `reserved ≥ 0`, `reserved ≤ onHand`, `onHand = Σ onHandDelta`, `reserved = Σ reservedDelta`.
- **No module may silently redesign the approved blueprint.** Do not claim tests passed without running them. Do not commit or push without explicit approval. Do not deploy or create cloud resources without explicit approval. Do not start M4.

---

## 6. API response conventions

**Envelope.** Success: `{ "success": true, "data": {...}, "meta": {...optional} }`. Error:
`{ "success": false, "error": { "code", "message", "details"? } }`.

**Codes:** `VALIDATION_ERROR` 422 · `UNAUTHENTICATED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `INVALID_STATE` 409 ·
`DUPLICATE`/`IDEMPOTENCY*` 409 · `RATE_LIMITED` 429 · `INTERNAL_ERROR` 500. Plus business codes per Section 13 (`INSUFFICIENT_STOCK`, `NO_ATTENDANCE`, `ALREADY_PAID`, …) for future milestones.

**Conventions:** base path `/api`. JWT `Authorization: Bearer`. Phone `^[6-9]\d{9}$`. Money integer paise. Quantities ≤ 3 dp. Pagination `?page&limit&q&status&sort` (default 20, max 100).
**Request `Content-Type: application/json`. Body limit 100 KB.** Request ids on every request (`X-Request-Id`, echoed in logs). CORS allowlist from `CORS_ORIGINS`; no wildcard.
**Role names (exactly):** `ADMIN`, `MANAGER`, `STOREKEEPER`, `SUPERVISOR`, `INSPECTOR`, `ACCOUNTANT`, `ARTISAN`. Status `ACTIVE` / `INACTIVE`.
**Account segregation of duties:** `ADMIN` manages the system and reads financial info but **cannot** run wages (`wages:run`) or record payments (`payments:create`); `ACCOUNTANT` does. `ADMIN` may do what `MANAGER` may **except** wage runs and payments. Artisan data privacy; no ID numbers / bank numbers / photos.

---

## 7. Testing requirements

- **Vitest** (backend + frontend); **Supertest** API tests; **mongodb-memory-server** (replica-set mode) when compatible/feasible; **single worker** (`pool=forks`, `singleFork`, `vitest run`); `NODE_ENV=test`. **pytest + FastAPI TestClient** for `ai-service`.
- Every milestone gate runs tests. Never skip security tests. Never claim a check passed unless it was run and output shown.
- **M0 tests:** app starts; `/api/health`; DB disconnected; DB connected (when configured); transaction probe; FastAPI `/health`; internal-key 401 + acceptance; React production build.
- **M1 tests (table-driven RBAC where appropriate):**
  - valid login × 7 roles; invalid password; unknown identifier; inactive account; JWT expired; JWT tampered; deactivated after issue; password hashing; `passwordHash` not exposed;
  - role authorization; `wages:run` + `payments:create` denied for ADMIN; `payments:create` only `ACCOUNTANT`; `wages:run` only `ACCOUNTANT`; `inspection:create` `INSPECTOR`; `entries:create` `ARTISAN`/`SUPERVISOR`; `po:receive`; `orders:confirm`; etc.
  - `MANAGER` reads users, cannot manage/deactivate; `ADMIN` manages users; other roles denied; no self-role elevation; last active `ADMIN` cannot be deactivated; `ARTISAN` requires `artisanId`; `passwordHash` can never be read/set;
  - `PATCH /api/auth/me` language `en`/`ta`; `POST /api/auth/change-password`; login rate limit (10 per 15 min per IP); malformed login (incl. `{ "$ne": null }`); `scopeToSelf`;
  - audit rows: login, user creation, role change, activation/deactivation, password reset; append-only; no secrets in audit payloads.
- Frontend tests (if run): route guards by role; login form errors; i18n keys; `AuthProvider`. Frontend `npm run build` must succeed.
- Run `npm audit` / `pip-audit` once before freeze where available. Do not report anything as "live/deployed" unless a deployed URL was actually verified.

---

## 8. Security rules

1. **Passwords:** bcryptjs, cost 10, min length 8; `passwordHash` `select:false`, stripped from JSON; never plaintext; never logged; `SEED_DEFAULT_PASSWORD` env for seeds, never committed; seeds are idempotent; no public self-registration; admin-created accounts; admin reset-password returns a temporary password once, never logs it.
2. **JWT:** HS256; `JWT_SECRET` ≥ 32 random bytes (required in production); claims `{ sub, role }`; expiry **8h** (`JWT_EXPIRES_IN=8h`); logout discards token client-side; inactive/deactivated users rejected immediately; `JWT_EXPIRES_IN`, `JWT_SECRET` are secrets; never put secrets in frontend `VITE_*`. `mustChangePassword` tracked. Safe error responses; no stack traces in production; generic authentication failure.
3. **Validation:** Zod `.strict()`, sanitized filters, ObjectId checks, Mongo `$`/`.` key stripping, body limit 100kb, no raw client object spreads into filters/updates, no operator injection, `artisanId` never trusted from client, safe fields only.
4. **Rate limiting:** login 10 / 15 min / IP; general 300 / 15 min / IP. `app.set('trust proxy', 1)`. In-memory store acceptable for hackathon. `RATE_LIMITED` 429.
5. **CORS:** explicit allowlist from `CORS_ORIGINS`; no `*`; no wildcard origin; exact origins, no trailing slash; credentials off (Bearer header). Helmet. HTTPS in production.
6. **Secrets:** `.env` gitignored; `.env.example` names only, no real values; `render` env vars, not repo; rotate anything ever pasted into a chat/prompt; least-privilege Atlas DB user (`readWrite` on app DB only); TLS; no secrets in logs or audit; FastAPI `X-Internal-Key` constant-time compare; FastAPI refuses keyed calls if key unset; FastAPI no CORS.
7. **Audit:** append-only `auditLogs`; fields `actorId actorRole action entityType entityId summary before after requestId at`; sanitize snapshots (changed fields only); actions `LOGIN_SUCCESS USER_CREATED USER_ROLE_CHANGED USER_ACTIVATED USER_DEACTIVATED PASSWORD_RESET PASSWORD_CHANGED`; never record secrets.

---

## 9. Git workflow

- Trunk-based short feature branches `feat/<module>`. Merge to `main` only after milestone tests pass. Conventional commits.
- `.gitignore` excludes `node_modules`, `.env*` (except `.env.example`), `dist`, `__pycache__`, `.venv`, test artifacts.
- **Do not commit, push, deploy, or create hosting resources without explicit user approval.** Blueprint files under `docs/blueprint/` are preserved verbatim. One writer per directory at a time. `docs/api-contract.md` is the FE↔BE contract; contract change comes first. Review passes (Amazon Q / OdysseusAI optional, hackathon) are review-only.
- Do not fabricate success. Report exactly what was run and observed; list unresolved errors and external blockers (e.g. Atlas `MONGODB_URI`, `JWT_SECRET`, Render env vars, live verification).

---

## 10. Development milestones

| Milestone | Content |
|---|---|
| **M0 Foundation** | Repo inspection; root scaffold; `AGENTS.md`; backend (Express, env Zod, Mongoose Atlas, Pino, errors, helmet/CORS/rate-limit/request-id, async, trust proxy, pool 10, serverSelectionTimeoutMS 8000, autoIndex off in production, `GET /api/health` incl. DB + transaction probe + env + missing config); FastAPI skeleton (`GET /health`, `X-Internal-Key`, constant-time, protected test endpoint); React+Vite+Tailwind+Router+Query+i18n shell; env examples; health checks; foundation tests; render.yaml + deployment docs. |
| **M1 Auth + RBAC + first deploy prep** | `users` model (7 roles; `name email phone passwordHash role artisanId status language mustChangePassword lastLoginAt timestamps`; email-or-phone; phone regex; unique partial email/phone; `ARTISAN` requires `artisanId`; status `ACTIVE`/`INACTIVE`; language `en`/`ta`; `passwordHash` `select:false`); login `POST /api/auth/login`; `GET /api/auth/me`; `PATCH /api/auth/me`; `POST /api/auth/change-password`; `authenticate`; `authorize(permission)`; `scopeToSelf`; `PERMISSIONS`; `GET/POST /api/users`, `PATCH /api/users/:id`, `POST /api/users/:id/reset-password`; audit `auditLogs` + `auditService`; `seed:users` (`SEED_DEFAULT_PASSWORD`; 7 accounts + ART-001 Meena reference; idempotent); React `AuthProvider useAuth LoginPage ProtectedRoute AppLayout RoleNavigation UnauthorizedPage AuthLoadingState`; axios interceptors; token persistence (localStorage); logout; role nav per Section 14; role welcome; render.yaml; docs. **Segregation:** `wages:run`, `payments:create` = ACCOUNTANT only; ADMIN excluded. |
| **M2** | Customers; products + versioned BOM + `calculate`; suppliers; raw materials in `inventory`; master-data seed; screens. |
| **M3** | `STOCK_RULES`; `applyMovement`; append-only `stockMovements`; `reconcile`; `computeMaterialPlan`; orders + `check-materials` / `confirm` / `cancel` / `deliver`; opening-stock seed; order + materials screens. |
| **M4+** | Procurement, production, workforce, quality, wages, payments, dashboard, reports, AI tools, Tamil expansion, offline queue, QR, forecasting… **Not in scope.** |

Environment variables (backend): `PORT NODE_ENV MONGODB_URI JWT_SECRET JWT_EXPIRES_IN CORS_ORIGINS USE_TRANSACTIONS LOG_LEVEL SEED_DEFAULT_PASSWORD AI_SERVICE_URL AI_INTERNAL_KEY`. Frontend: `VITE_API_URL`. Python: `PORT INTERNAL_API_KEY LOG_LEVEL`. Production-required vars are validated at boot. See `.env.example` files + README.
