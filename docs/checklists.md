## SECTION 28 — Final Technical Recommendations and Implementation Checklist

### 28.1 Final architecture decisions

| Area | Decision |
|---|---|
| Shape | One Node/Express modular monolith (system of record) plus an optional, stateless FastAPI service with no database. |
| Data | MongoDB Atlas free. 22 collections. Integer paise. Quantities rounded to 3 decimals. Ledger as the source of truth. |
| Consistency | Guarded conditional updates, deterministic idempotency keys and a drift check, with transactions used when the probe confirms support. |
| Wages and payments | Slice-based keyed wage entries, `PENDING→PAID`, a unique multikey index on `wageEntryIds`, forward-recovery. |
| AI | Rule-based recommendation (MVP), a statistical forecast with a fallback (enhancement), a tool-grounded assistant (MVP). No claim of machine learning. |
| Hosting | Render static site, two Render free web services, Atlas M0. No keep-alive pinging. Local fallback and a backup video. |
| Corrections | C1–C7 (top of Part 3) apply to the whole project. |

### 28.2 Checklists

**Essential MVP**
- [ ] Login for all roles, with RBAC.
- [ ] Order → BOM → shortage → recommendation → PO → receipt → batch → assignment → attendance → entry → verification → inspection → wages → payment → delivery, end to end with the exact numbers.
- [ ] Ledger invariants hold. Duplicate payment is impossible.
- [ ] Deployed and smoke-tested. Demo rehearsed. Backup video recorded.

**Backend**
- [ ] Env validation, health with the DB and the transaction probe.
- [ ] Central `PERMISSIONS`, `authenticate`, `scopeToSelf`.
- [ ] Zod `.strict()` on every endpoint.
- [ ] `applyMovement`, `STOCK_RULES`, `reconcile`.
- [ ] Order transitions whitelist. Plan snapshot stored at confirm (C1).
- [ ] PO receive: conditional state change, keyed receipts, auto-reserve.
- [ ] Attendance rule, caps, verify and bulk verify.
- [ ] Inspection invariants, holds, order progress.
- [ ] Wage preview and run with keys. Payment with the 5 layers and reconcile.
- [ ] Audit rows for every transition. Rate limits, helmet, CORS allowlist.

**Frontend**
- [ ] Login, layout, role nav, `ProtectedRoute`, waking banner.
- [ ] Orders with the Materials tab and the source badge.
- [ ] Inventory with ledger, PO and receive, batches, attendance, verification, quality, wages, payments.
- [ ] Artisan "My work" and "My wages" on a 360 px screen.
- [ ] i18n keys everywhere. Tamil for the artisan screens first.
- [ ] Error toasts mapped from error codes. Idempotency keys created per form.

**Database**
- [ ] All indexes built by `db:indexes`, including the unique multikey payment index.
- [ ] Opening-balance and opening-commitment movements in the seed.
- [ ] Reconcile reports zero drift after the E2E.
- [ ] Atlas user with least privilege. Cluster confirmed running the day before.

**AI integration**
- [ ] The golden fixture passes in Node and Python.
- [ ] 3 s timeout, one retry, a 3-failure breaker, the parity guard.
- [ ] `source` and `isMachineLearning` fields shown or returned.
- [ ] Forecast returns `INSUFFICIENT_DATA` correctly (enhancement).
- [ ] The assistant answers only from tool results and respects the role filter.

**Testing**
- [ ] The Section 19.2 calculation tables are implemented and executed.
- [ ] The RBAC matrix and artisan scoping tests.
- [ ] Concurrency tests (reserve, payment) in both transaction modes.
- [ ] The E2E and Variant B executed, with output kept.
- [ ] `smoke.mjs` executed against the live URLs.

**Deployment**
- [ ] The sequence in 20.5 followed. The skeleton deployed early.
- [ ] `CORS_ORIGINS` exact. `VITE_API_URL` set before the build.
- [ ] The warm-up script tested. No continuous pinger.
- [ ] The local fallback verified. The seed reset command verified.

**Demonstration**
- [ ] `seed:demo` ready. Three sessions pre-logged-in.
- [ ] Warm-up run 10 minutes before and just before.
- [ ] The script timed at or under 6:45 on three rehearsals.
- [ ] Backup video and screenshots ready. Answers for each weakness in Section 26.

### 28.3 Implementation order for OpenCode

1. Scaffold the three apps and `AGENTS.md` (P0–P2). Skeleton deploy.
2. Auth, RBAC, audit, error handling (P3).
3. Master data and seed v1 (P4).
4. **Inventory core with tests first** (P5).
5. Orders: check, confirm, cancel, deliver (P6).
6. Procurement: PO and receipt, the AI route with the Node fallback (P7).
7. Workforce and production, through verification (P8).
8. Quality, then wages, then payments (P9).
9. Dashboard, the three reports, the assistant tools, the E2E gate G2 (P11, P12).
10. Frontend screens in the same order, one module per session, against the contract (P10).
11. FastAPI service, parity fixture, the full three-service deployment, smoke tests.
12. Enhancements in order: Tamil, forecast, charts, CSV, notifications, QR, offline queue (P13). Feature freeze at H21.
13. Security pass with Amazon Q, rehearsals, backup video, final warm-up and reset.
