# First deployment preparation (M1) — **NOT DEPLOYED**

No cloud resources have been created. No secrets are in repo. No pushes. Live verification is **blocked** until the user provides credentials + explicit approval.

## Topology

| Component | Host | Status in this milestone |
|---|---|---|
| Frontend | Render **Static Site** | `render.yaml`, build `npm ci && npm run build`, publish `dist`, SPA rewrite `/* → /index.html`, `VITE_API_URL` |
| Node API | Render **Web Service** (free, Node) | `render.yaml`, build `npm ci`, start `npm start`, health `/api/health`, `trust proxy`, CORS allowlist |
| Database | **MongoDB Atlas M0** | connection logic + indexes + seed; **`MONGODB_URI` not configured here** |
| Python FastAPI | **local only** | `GET /health`, `X-Internal-Key`; not in `render.yaml`; full hosted deployment M8 |

## Required environment variables

### API
- `NODE_ENV=production`
- `PORT` (Render sets)
- `MONGODB_URI` (secret; Atlas `mongodb+srv://erp_app:PASSWORD@cluster.../erp?retryWrites=true&w=majority`)
- `JWT_SECRET` (secret; **≥32 random bytes**; `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`)
- `JWT_EXPIRES_IN=8h`
- `CORS_ORIGINS` (exact static-site origin; no `*`; no trailing slash; `+ http://localhost:5173` only for local)
- `USE_TRANSACTIONS=auto`
- `LOG_LEVEL=info`
- `AI_SERVICE_URL`, `AI_INTERNAL_KEY` (optional for M0/M1; shared secret `X-Internal-Key` for later FastAPI; never `VITE_*`)
- `SEED_DEFAULT_PASSWORD` (local one-off seeding only; min 8; never printed; don't keep on production)
- `AI_TIMEOUT_MS=3000` (documented; not required in M1)

### Frontend
- `VITE_API_URL=https://<agribyte-api>.onrender.com/api` (build-time; rebuild after changing; **no secrets**)

### Python (local)
- `INTERNAL_API_KEY`, `PORT`, `LOG_LEVEL`. No MongoDB.

## MongoDB Atlas setup (manual — requires user credentials + approval)
1. Create Atlas project + **M0** cluster in a region near India offered by M0; confirm cluster running.
2. DB user `erp_app`, generated password, `readWrite` on `erp` only.
3. Network access `0.0.0.0/0` for hackathon demo; tighten later. TLS. No production data in demo.
4. Connection string + `retryWrites=true&w=majority`; DB `erp`.
5. From laptop:
   ```powershell
   cd backend
   $env:MONGODB_URI = "mongodb+srv://erp_app:PASSWORD@cluster.example.mongodb.net/erp?retryWrites=true&w=majority"
   npm run db:indexes
   ```
6. Seed demonstration users (with `SEED_DEFAULT_PASSWORD` in env; never committed; never printed):
   ```powershell
   $env:SEED_DEFAULT_PASSWORD = "<a-temporary-password-you-choose>"
   npm run seed:users
   ```
   Seeded logins: `admin@erp.demo`, `manager@erp.demo`, `store@erp.demo`, `supervisor@erp.demo`, `inspector@erp.demo`, `accounts@erp.demo`, `9000030001` (ART-001 Meena). Password = `SEED_DEFAULT_PASSWORD`. Rotate after rehearsal; reset via ADMIN reset-password or reseed only on a demo database.
7. First deploy skeleton early; verify health + login.

## Deployment sequence (requires explicit approval)
1. Atlas ready; `db:indexes`; `seed:users` from laptop.
2. Deploy `agribyte-api`. `GET /api/health`. Check `database.connected`, `transactionsSupported`, `environment`, `missingConfiguration`.
3. Deploy `agribyte-web`. Set `VITE_API_URL`. Rebuild.
4. Set `CORS_ORIGINS` on API to `https://<agribyte-web>.onrender.com`; redeploy API.
5. Time-boxed warm-up: `node scripts/warmup.mjs https://<agribyte-api>.onrender.com` (again 10 minutes before + just before judging; **no keep-alive pinger**).
6. `node scripts/smoke.mjs https://<agribyte-api>.onrender.com https://<agribyte-web>.onrender.com` with `SEED_DEFAULT_PASSWORD` + `SEED_IDENTIFIER`.
6. Verify **CORS** login from the static-site origin in a browser; React Router deep-link rewrite; `GET /api/health`.
7. Rehearse; reset demo DB + reseed; rotate anything ever pasted into chat/prompt.

## Local verification commands (no cloud)
```powershell
# backend
cd backend; npm install; npm test; npm run dev      # GET localhost:5000/api/health
# frontend
cd frontend; npm install; npm test; npm run build; npm run dev   # localhost:5173
# python
cd ai-service; .venv\Scripts\activate; pip install -r requirements.txt; pytest -q; uvicorn app.main:app --reload --port 8000
```
Local smoke: `node scripts/smoke.mjs http://localhost:5000 http://localhost:5173` (with `SEED_DEFAULT_PASSWORD`).

## Free-tier + reliability
- Render free web services **sleep after 15 min idle**; cold start up to ~1 min. Frontend shows "Waking the server…". 
- Free instance hours: **750 / month shared** across services. **No continuous keep-alive pinger.** Time-boxed warm-up before judging only (`GET /api/health`, FastAPI `/health`).
- Ephemeral filesystem; no uploads/SQLite; no persistent local state. Render may restart any time.
- Atlas M0: 512 MB, 100 ops/s, 10 GB transfer/week; idle deactivation possible; confirm running day before. `maxPoolSize:10`. Avoid N+1.
- `VITE_API_URL` is baked at build time; rebuild on change. HTTPS on `onrender.com`. No wildcard CORS. No secrets in `VITE_*`. Secret scan before push. `.env` gitignored; `.env.example` names only.
- Local fallback: run three processes on laptop against Atlas (+ phone hotspot); backup video (M10); no Docker.

## Blockers (external)
Real Atlas `MONGODB_URI`, `JWT_SECRET`, `CORS_ORIGINS`, `SEED_DEFAULT_PASSWORD`, Atlas DB user + network allowlist, Render account + created services, `VITE_API_URL`, seeded DB, explicit approval to push/deploy; live URL verification. Whether Atlas M0 in your region permits multi-document transactions is checked by the startup probe (`transactionsSupported`); app has guarded fallback design for later modules; M1 doesn't require transactions. 
