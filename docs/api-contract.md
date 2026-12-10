## SECTION 13 — Complete REST API Specification

### 13.1 Conventions

- **Base** `/api`. JWT in `Authorization: Bearer`. The envelope is as in Part 2 §11.1. Lists take `?page&limit&q&status&sort`.
- **Roles:** ADM, MGR, STO, SUP, INS, ACC, ART. *Rule:* ADM may do whatever MGR may, **except** wage runs and payments (read-only for ADM, segregation of duties per Part 1's matrix).
- **Idempotency-Key** (UUID header) is required on: confirm, PO receive, issue-materials, inspections, payments.
- **Error codes:** `VALIDATION_ERROR` 422 · `UNAUTHENTICATED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `INVALID_STATE` 409 · `INSUFFICIENT_STOCK` 409 · `NO_ATTENDANCE` 409 · `ALREADY_PAID` 409 · `IDEMPOTENCY_KEY_REUSED` 409 · `RATE_LIMITED` 429.
- `/api/me/*` endpoints derive the artisan from the token and never accept an `artisanId`.

### 13.2 Endpoints by module

**Auth and users**

| Method | Endpoint | Purpose | Roles | Body / params | Rules |
|---|---|---|---|---|---|
| POST | `/auth/login` | Sign in | Public | `{identifier,password}` | Phone or email. A generic error on failure. Limit 10 per 15 min. Inactive users are rejected. |
| GET | `/auth/me` | Current user | Any | — | Re-reads the user each time. |
| PATCH | `/auth/me` | Set language | Any | `{language}` | `en`\|`ta`. |
| POST | `/auth/change-password` | Change password | Any | `{currentPassword,newPassword}` | Min 8 characters. |
| GET/POST | `/users` | List / create | ADM (MGR read) | `{name,phone\|email,role,artisanId?,tempPassword}` | `ARTISAN` requires `artisanId`. The hash is never returned. |
| PATCH | `/users/:id` | Role / status | ADM | `{role?,status?}` | Cannot deactivate the last ADM. |
| POST | `/users/:id/reset-password` | Reset | ADM | — | The temporary password is shown once. |

**Customers, products, BOM, suppliers, materials**

| Method | Endpoint | Purpose | Roles | Body / params | Rules |
|---|---|---|---|---|---|
| GET/POST | `/customers` | List / create | MGR, ADM (SUP, ACC read) | `{name,phone,type,address}` | Unique phone warning. |
| GET/PATCH | `/customers/:id` | Detail + order history / edit | MGR, ADM | — | — |
| GET/POST | `/products` | Catalogue | MGR, ADM (others read) | `{sku,name,sellingPricePaise,routing[]}` | Unique SKU. |
| GET | `/products/:id/bom` | Active BOM | Staff | — | — |
| PUT | `/products/:id/bom` | Replace BOM | MGR, ADM | `{lines[]}` | Creates version+1 and archives the old one. Validations as in 12.2. |
| GET | `/products/:id/bom/calculate?qty=100` | Read-only BOM explosion and cost estimate | Staff | `qty` | Uses `required = qtyPerUnit × qty × (1+w%)`, no stock. |
| GET/POST | `/materials` | Materials with `available` | STO, MGR, ADM (others read) | `{code,name,unit,reorderLevel,packSize,unitCostPaise}` | Creating sets onHand to 0. Counters are not editable here. `?lowStock=true`. |
| GET/PATCH | `/materials/:id` | Detail / edit catalogue fields | STO, MGR | — | The counters are rejected in the PATCH body. |
| GET/POST/PATCH | `/suppliers` | Suppliers | MGR, STO (ACC read) | `{name,phone,materialIds}` | — |

**Orders**

| Method | Endpoint | Purpose | Roles | Body / params | Rules |
|---|---|---|---|---|---|
| POST | `/orders` | Create DRAFT | MGR, ADM | `{customerId,deadline,lines[{productId,qty,unitPricePaise?}]}` | Requires an ACTIVE BOM. Snapshots the SKU, name, price and `bomVersion`. |
| GET | `/orders`, `/orders/:id` | List / detail with plan, batches and progress | Staff | filters | — |
| PATCH | `/orders/:id` | Edit | MGR | lines, deadline | `DRAFT` only. |
| POST | `/orders/:id/check-materials` | **Read-only** plan + recommendation | MGR, STO, ADM | — | No stock changes. Shown in 13.3. |
| POST | `/orders/:id/confirm` | Confirm and reserve | MGR | `Idempotency-Key` | `DRAFT→CONFIRMED`. Computes and stores `materialPlan` (C1). Reserves `min(required, available)` per material. `AWAITING_MATERIALS` if any shortage, else `READY_FOR_PRODUCTION`. |
| POST | `/orders/:id/cancel` | Cancel | MGR | `{reason}` | Blocked from `IN_PRODUCTION`. Writes `RESERVATION_RELEASE` for reserved quantities. |
| POST | `/orders/:id/deliver` | Mark delivered | MGR | `{note?}` | Only `READY_FOR_DELIVERY→COMPLETED`. |

**Inventory and procurement**

| Method | Endpoint | Purpose | Roles | Body / params | Rules |
|---|---|---|---|---|---|
| GET | `/inventory/movements` | Ledger | STO, MGR, ADM, ACC, SUP | `materialId,type,from,to` | Read-only. |
| POST | `/inventory/movements` | Manual `ADJUSTMENT`, `SCRAP`, `RETURN` | STO (SCRAP, RETURN); MGR, ADM (all) | `{materialId,type,qty,reason}` | The reason is mandatory. Cannot break the invariants. |
| GET | `/inventory/reconcile?materialId=` | Drift check | MGR, ADM | — | Returns the counters vs the ledger sums. |
| POST | `/purchase-orders` | Create PO (status `APPROVED`) | MGR, ADM | `{supplierId,orderId?,expectedDate,lines[{materialId,qty,unitCostPaise}]}` | Lines can be prefilled from `order.materialPlan.recommendedQty`. |
| GET | `/purchase-orders`, `/:id` | List / detail | MGR, STO, ACC, ADM | — | — |
| POST | `/purchase-orders/:id/receive` | Goods receipt | STO, MGR | `{supplierInvoiceNo?,note?}` + `Idempotency-Key` | Full receipt only. The conditional update `APPROVED→RECEIVED` has one winner. Writes `RECEIPT`s. If `orderId` is set and the order is `AWAITING_MATERIALS`, it reserves the shortage and may move the order to `READY_FOR_PRODUCTION`. |
| POST | `/purchase-orders/:id/cancel` | Cancel | MGR | `{reason}` | `APPROVED` only. |

**Production, artisans, attendance, entries**

| Method | Endpoint | Purpose | Roles | Body / params | Rules |
|---|---|---|---|---|---|
| POST | `/batches` | Create batch | MGR, SUP, ADM | `{orderId,lineNo,plannedQty,plannedStart,supervisorId}` | Order must be `READY_FOR_PRODUCTION` or `IN_PRODUCTION`. `plannedQty ≤` the remaining line qty. |
| GET | `/batches`, `/batches/:id` | List / detail with assignments, entries, inspections | Staff (ART: own) | — | — |
| POST | `/batches/:id/issue-materials` | Issue BOM materials | STO, MGR | `Idempotency-Key` | `ISSUE` per material for `plannedQty`, consuming the order's reservation. Batch `MATERIAL_ISSUED`, order `IN_PRODUCTION`. |
| POST/GET | `/batches/:id/assignments` | Assign / list tasks | SUP, MGR | `{artisanId,taskCode,assignedQty}` | Skill match. Caps from 12.2. The first assignment sets the batch to `IN_PROGRESS`. |
| POST | `/batches/:id/close` | Close | MGR, SUP | — | `QC_PASSED→CLOSED`. |
| GET/POST/PATCH | `/artisans`, `/artisans/:id` | Roster | MGR, ADM (SUP read) | `{name,nameTa,phone,skills,village,createLogin?}` | `createLogin` is ADM only. |
| POST | `/attendance/bulk` | Mark attendance | SUP | `{dateKey,batchId?,records[{artisanId,status,clientRequestId?}]}` | Upsert on (artisan, day). A future date is rejected. |
| GET | `/attendance` | List | SUP, MGR, ACC, ADM | `dateKey,artisanId` | — |
| POST | `/production-entries` | Submit output | ART (own), SUP (on behalf: `artisanId` required) | `{assignmentId,qty,workDate,clientRequestId?}` | `NO_ATTENDANCE` if not present that day. Cumulative ≤ `assignedQty`. Status `SUBMITTED`. |
| GET | `/production-entries` | List / verification queue | SUP, MGR, INS, ACC, ADM | `batchId,status` | — |
| POST | `/production-entries/:id/verify` | Verify | SUP, MGR | `{verifiedQty?}` | Defaults to `qty`. Updates the batch counters. When every routing task is fully verified: batch `PENDING_QC`, order `QUALITY_CHECK`. |
| POST | `/production-entries/verify-bulk` | Verify many | SUP, MGR | `{ids[]}` | Same rules, partial success reported. |
| POST | `/production-entries/:id/reject` | Reject | SUP, MGR | `{reason}` | The artisan can resubmit. |

**Quality**

| Method | Endpoint | Purpose | Roles | Body / params | Rules |
|---|---|---|---|---|---|
| GET | `/quality/queue` | Batches awaiting inspection or rework | INS, MGR, SUP | — | `PENDING_QC` and `REWORK`. |
| POST | `/batches/:id/inspections` | Record inspection | INS | See 13.3 + `Idempotency-Key` | The 12.2 invariants. `INITIAL` only from `PENDING_QC`. `REINSPECTION` only from `REWORK`. Tagged `REWORK` defects set `entry.heldQty += qty`. Tagged `SCRAP` sets `scrappedQty += qty`. Untagged defects deduct nothing. Updates `order.lines[].acceptedQty`. |
| GET | `/inspections` | History | INS, MGR, SUP, ACC | `batchId` | — |

**Wages and payments**

| Method | Endpoint | Purpose | Roles | Body / params | Rules |
|---|---|---|---|---|---|
| GET/POST | `/wage-rates` | Rates | ACC, ADM (ART/SUP/MGR read) | `{productId,taskCode,ratePaise,effectiveFromKey}` | Immutable. A new row replaces the old rate for later dates. |
| GET | `/wages/preview?from&to&artisanId?` | Read-only calculation | ACC, MGR, SUP, ADM | dates | Returns the per-entry breakdown. |
| POST | `/wages/run` | Generate wage entries | ACC | `{from,to,artisanIds?}` | Eligible entries only (12.2). Inserts are keyed. Returns `created`/`skipped`. Re-running creates nothing new. |
| GET | `/wages` | List | ACC, MGR, SUP, ADM | `status,artisanId` | — |
| POST | `/payments` | Record payment | ACC | `{artisanId,wageEntryIds[],method,referenceNo?,paidAt?}` + **required** `Idempotency-Key` | Entries must be the artisan's and `PENDING`, else `ALREADY_PAID`. Total is re-read on the server. |
| GET | `/payments`, `/payments/:id` | Register | ACC, MGR, ADM | — | — |
| POST | `/payments/:id/reconcile` | Complete an `INITIATED` payment | ACC, ADM | — | Idempotent. |
| GET | `/me/assignments`, `/me/attendance`, `/me/entries`, `/me/wages`, `/me/payments` | Own data | ART | — | Always filtered by the token's `artisanId`. |

**Dashboard, reports, notifications, audit, AI, health**

| Method | Endpoint | Purpose | Roles | Notes |
|---|---|---|---|---|
| GET | `/dashboard/summary` | Cards | Staff (cards filtered by role) | One aggregation, 30 s cache. |
| GET | `/dashboard/activity` | Recent activity | MGR, ADM | Latest 20 `auditLogs`. |
| GET | `/reports/inventory-status` | MVP report | STO, MGR, ACC, ADM | `from,to` where relevant. |
| GET | `/reports/production-summary` | MVP report (production and quality) | SUP, INS, MGR, ADM | — |
| GET | `/reports/wage-payment-statement` | MVP report | ACC, MGR, ADM | Per artisan. |
| GET | `/reports/order-status`, `/stock-movements`, `/quality-defects`, `/payment-register` | Enhancements | By module | CSV is generated client-side (B5). |
| GET / PATCH | `/notifications`, `/notifications/:id/read` | Enhancement B6 | Own | — |
| GET | `/audit-logs` | Viewer | ADM | Enhancement B8. |
| POST | `/ai/inventory-recommendation` | Recommendation | MGR, STO, ADM | `{orderId}` → `source` is `ai-service` or `node-fallback`. |
| GET | `/ai/forecast?productId&horizonWeeks=4` | Forecast (enhancement B4) | MGR, ADM | Returns `INSUFFICIENT_DATA` when applicable. |
| POST | `/ai/ask` | Insights assistant | Staff except ART | `{question}`; tools are filtered by role. |
| GET | `/ai/tools` | Approved tools and suggested questions | Staff except ART | — |
| GET | `/health` (public) | Liveness, DB and transaction probe | — | `?deep=1` also wakes and pings the AI service (long timeout). |

### 13.3 Representative requests and responses

**Login**
```json
// POST /api/auth/login  {"identifier":"manager@erp.demo","password":"<seed password>"}
{"success":true,"data":{"token":"<jwt>","user":{"id":"usr_mgr","name":"Cluster Manager","role":"MANAGER","artisanId":null,"language":"en"}}}
```

**Check materials** (`POST /orders/ord_001/check-materials`, 100 towels)
```json
{"success":true,"data":{"orderId":"ord_001","plan":[
 {"code":"RM-YARN40","unit":"kg","requiredQty":31.5,"available":15,"shortage":16.5,"projectedAfter":-16.5,"status":"SHORTAGE","recommendedQty":30},
 {"code":"RM-DYE-RX","unit":"kg","requiredQty":1.32,"available":2.5,"shortage":0,"projectedAfter":1.18,"status":"BELOW_REORDER","recommendedQty":1},
 {"code":"RM-BORD","unit":"kg","requiredQty":2.1,"available":3,"shortage":0,"projectedAfter":0.9,"status":"BELOW_REORDER","recommendedQty":0.5},
 {"code":"RM-BAG","unit":"pc","requiredQty":100,"available":60,"shortage":40,"projectedAfter":-40,"status":"SHORTAGE","recommendedQty":100}],
 "summary":{"shortageCount":2,"canReserveAll":false},
 "recommendation":{"source":"ai-service","method":"RULE_BASED","isMachineLearning":false}}}
```

**Confirm** (`POST /orders/ord_001/confirm`)
```json
{"success":true,"data":{"orderNo":"ORD-2026-0001","status":"AWAITING_MATERIALS",
 "reserved":[{"code":"RM-YARN40","qty":15},{"code":"RM-DYE-RX","qty":1.32},{"code":"RM-BORD","qty":2.1},{"code":"RM-BAG","qty":60}],
 "shortages":[{"code":"RM-YARN40","qty":16.5},{"code":"RM-BAG","qty":40}]}}
```

**Receive PO** (`POST /purchase-orders/po_001/receive`)
```json
{"success":true,"data":{"poNo":"PO-0001","status":"RECEIVED",
 "receipts":[{"code":"RM-YARN40","qty":30,"onHandAfter":50},{"code":"RM-DYE-RX","qty":1,"onHandAfter":4},{"code":"RM-BORD","qty":0.5,"onHandAfter":4.5},{"code":"RM-BAG","qty":100,"onHandAfter":160}],
 "autoReserved":[{"code":"RM-YARN40","qty":16.5},{"code":"RM-BAG","qty":40}],"orderStatus":"READY_FOR_PRODUCTION"},"meta":{"replayed":false}}
```

**Verify entry** (`POST /production-entries/ent_W3/verify`)
```json
{"success":true,"data":{"entryNo":"E-W3","status":"VERIFIED","verifiedQty":40,"batch":{"batchNo":"BATCH-0001","status":"PENDING_QC","verifiedByTask":{"WEAVING":100,"DYEING":100,"FINISHING":100}},"orderStatus":"QUALITY_CHECK"}}
```

**Inspection 1** (`POST /batches/bat_001/inspections`)
```json
// request
{"type":"INITIAL","inspectedQty":100,"acceptedQty":98,"defects":[{"category":"COLOUR_BLEED","qty":2,"disposition":"REWORK","productionEntryId":"ent_W3"}]}
// response
{"success":true,"data":{"inspectionNo":"QI-0001","acceptedQty":98,"rejectedQty":2,"reworkQty":2,"scrapQty":0,
 "batch":{"status":"REWORK","reworkOutstandingQty":2},"order":{"acceptedQty":98,"status":"IN_PRODUCTION"},"entryHolds":[{"entryNo":"E-W3","heldQty":2}]}}
```
Re-inspection request: `{"type":"REINSPECTION","inspectedQty":2,"acceptedQty":2,"reinspectionItems":[{"productionEntryId":"ent_W3","acceptedQty":2,"scrapQty":0}]}`. The result is batch `QC_PASSED` and order `READY_FOR_DELIVERY` with accepted 100.

**Wage preview** (after inspection 1, before re-inspection)
```json
{"success":true,"data":{"lines":[
 {"entryNo":"E-W3","artisan":"Meena","taskCode":"WEAVING","verifiedQty":40,"heldQty":2,"scrappedQty":0,"alreadyGeneratedQty":0,"payableQty":38,"ratePaise":5500,"amountPaise":209000},
 {"entryNo":"E-W1","artisan":"Lakshmi","payableQty":30,"ratePaise":5500,"amountPaise":165000}],"totalPaise":689000}}
```
(The full list has 5 lines. The total is ₹6,890: 2,090 + 1,650 + 1,650 + 800 + 700.)

**Payment**
```json
// POST /payments (Idempotency-Key: 7c1e…)  {"artisanId":"art_001","wageEntryIds":["wg_3"],"method":"CASH"}
{"success":true,"data":{"paymentNo":"PAY-0001","totalPaise":220000,"status":"RECORDED"},"meta":{"replayed":false}}
// same key again          → 200, same body, "meta":{"replayed":true}
// new key, same entries   → 409 {"error":{"code":"ALREADY_PAID","message":"WG-0003 is already paid (PAY-0001)"}}
```

**Dashboard summary (after the demo)**
```json
{"data":{"orders":{"total":14,"pending":0,"completed":13},"batches":{"active":0},"lowStockCount":0,"productionCompletionPct":100,
 "defects":{"rejected":2,"reworked":2,"scrapped":0},"attendanceToday":{"present":3,"total":8},"pendingWagesPaise":0,"generatedAt":"2026-12-19T10:00:00Z"}}
```

**AI ask**
```json
// POST /ai/ask {"question":"What is short for ORD-2026-0001?"}
{"data":{"answer":"ORD-2026-0001 is short of 2 materials: Cotton yarn 40s is short by 16.5 kg and Packaging bag is short by 40 pc.","toolsUsed":["get_material_shortages"],"source":"node-template","isGenerative":false}}
```

---

# M2 + M3 Implemented Contract (Master Data, Inventory, Orders)

The original Section 13 contract above remains authoritative. This section pins the shapes implemented for M2/M3; no later-milestone routes are added.

## Conventions

- Base `/api`; response `{success,data,meta?}` / `{success:false,error:{code,message,details?}}`.
- Strict unknown-key rejection; validated ObjectIds; `VALIDATION_ERROR` 422; `UNAUTHENTICATED` 401; `FORBIDDEN` 403; `NOT_FOUND` 404; `INVALID_STATE` 409; `DUPLICATE` 409; `INSUFFICIENT_STOCK` 409; `IDEMPOTENCY_KEY_REUSED` 409; `RATE_LIMITED` 429.
- Pagination query `page` (default 1), `limit` (default 20, max 100), `q`, `status`, `sort`. Sort supports `-field`; allowed fields are per endpoint.
- Money integer paise (`*Paise`). Quantities number, max 3 decimal places. Dates `YYYY-MM-DD`. Strings trimmed. No hard delete.
- Roles are exactly `ADMIN MANAGER STOREKEEPER SUPERVISOR INSPECTOR ACCOUNTANT ARTISAN`.

## Customers — `/api/customers`

`GET /api/customers`, `POST /api/customers`, `GET /api/customers/:id`, `PATCH /api/customers/:id`.

- Roles: read `ADMIN MANAGER SUPERVISOR ACCOUNTANT`; create/update `ADMIN MANAGER`.
- `POST` body `{name,phone,type,address?,email?,notes?}`. `type` `RETAIL|WHOLESALE|INSTITUTION`. `address` `{line1?,village?,district?,state?,pincode?}`; pincode six digits. `customerNo` server-generated `CUST-001`. `status` `ACTIVE|INACTIVE`.
- `PATCH` body `{name?,phone?,type?,address?,email?,notes?,status?}`.
- `customerNo` unique; phone format `^[6-9]\d{9}$`; email format; no hard delete.

## Products + BOM — `/api/products`

`GET /api/products`, `POST /api/products`, `GET /api/products/:id`, `GET /api/products/:id/bom`, `PUT /api/products/:id/bom`, `GET /api/products/:id/bom/calculate?qty=100`.

- Product read all staff; create/update BOM `ADMIN MANAGER`; create `ADMIN MANAGER`.
- `POST` `{sku,name,nameTa?,category?,unit?,sellingPricePaise,routing[{taskCode,sequence}],status?}`. `sku` unique. `unit="pc"`. Price integer ≥0. Routing ≥1; unique positive integer sequences; task codes non-empty. `sellingPricePaise`. `status`.
- Active BOM `billsOfMaterials{productId,version,status:ACTIVE|ARCHIVED,lines}`; lines `{materialId,qtyPerUnit,unit,wastagePercent}`. `qtyPerUnit>0`, `0≤wastagePercent≤50`, no duplicate material, `unit` equals raw material unit.
- `PUT` body `{lines}`. Creates `version+1`; previous `ACTIVE` becomes `ARCHIVED`; history retained. `GET` returns active. `GET .../versioned` not added.
- `calculate` query strict `qty` positive integer. Formula `requiredQty=roundQty(qtyPerUnit×qty×(1+wastagePercent/100))`. Response `{productId,productName,sku,qty,bomVersion,lines[{materialId,code,name,unit,qtyPerUnit,wastagePercent,requiredQty,unitCostPaise?,estimatedCostPaise?}],totalEstimatedCostPaise?,summary}`. No stock changes. Missing/inactive BOM `INVALID_STATE`; invalid product `NOT_FOUND`; invalid/inactive BOM material `INVALID_STATE`; zero/negative/invalid qty `VALIDATION_ERROR`.

## Suppliers — `/api/suppliers`

`GET /api/suppliers`, `POST /api/suppliers`, `PATCH /api/suppliers/:id`.

- Read `ADMIN MANAGER STOREKEEPER ACCOUNTANT`; create/update `ADMIN MANAGER STOREKEEPER`.
- `POST` `{name,contactPerson?,phone?,address?,materialIds?,leadTimeDays?}`; `PATCH` `{name?,contactPerson?,phone?,address?,materialIds?,leadTimeDays?,status?}`.
- `supplierNo` server-generated `SUP-001`; unique; `materialIds` validated raw-material ObjectIds; `leadTimeDays` integer ≥0; `status`. No purchase-order fields.

## Raw materials — `/api/materials`

`GET /api/materials`, `POST /api/materials`, `GET /api/materials/:id`, `PATCH /api/materials/:id`.

- Read `ADMIN MANAGER STOREKEEPER SUPERVISOR ACCOUNTANT`; create/update `ADMIN MANAGER STOREKEEPER`.
- `POST` `{code,name,nameTa?,category,unit,reorderLevel?,packSize,unitCostPaise?,preferredSupplierId?}`. `category` `YARN|DYE|THREAD|PACKAGING|OTHER`; `unit` `kg|g|m|pc|l`; `code` unique; `packSize>0`; `reorderLevel≥0`; integer `unitCostPaise≥0`. Server forces `onHand=0 reserved=0 stockVersion=0`. Client cannot supply `onHand`, `reserved`, `stockVersion`.
- `PATCH` catalogue fields `{name?,nameTa?,category?,unit?,reorderLevel?,packSize?,unitCostPaise?,preferredSupplierId?,status?}`. `onHand`, `reserved`, `stockVersion` rejected. Code cannot be changed. Counters change only through `applyMovement`.
- Every item includes `available=onHand-reserved`, `reorderLevel`, `reorderStatus`. `?lowStock=true` returns `available<reorderLevel`. `status` `ACTIVE|INACTIVE`. Creation starts zero. `preferredSupplierId` validated.
- `POST` cannot create negative stock; `PATCH` cannot set counters.

## Inventory — `/api/inventory`

### `GET /api/inventory/movements`

Read `stock:read`; query `materialId?`, `type?`, `from?`, `to?`, pagination `page,limit,q,status,sort`. Movement `type` `RECEIPT RESERVE RESERVATION_RELEASE ISSUE RETURN ADJUSTMENT SCRAP`. Read-only; no create/update/delete inventory route; `applyMovement` is service-internal. `from`/`to` filter `createdAt`. 

### `GET /api/inventory/reconcile?materialId=`

`ADMIN MANAGER`. Optional validated `materialId`. Returns per material `{materialId,code,storedCounters:{onHand,reserved},ledgerTotals:{onHandDeltaSum,reservedDeltaSum,onHand,reserved},driftOnHand,driftReserved,drift:{onHand,reserved},invariants}`. `driftOnHand=storedCounters.onHand-ledgerTotals.onHand`; `driftReserved=storedCounters.reserved-ledgerTotals.reserved`. Read-only; no automatic repair.

## Orders — `/api/orders`

`POST`, `GET`, `GET /:id`, `PATCH`, `POST /:id/check-materials`, `POST /:id/confirm`, `POST /:id/cancel`, `POST /:id/deliver` under `/api/orders`.

- Read `orders:read`. Create/update `orders:create` / `orders:update` `ADMIN MANAGER`. Confirm `orders:confirm`. Cancel `orders:cancel`. Deliver `orders:deliver`. Create/update roles `ADMIN MANAGER`; confirm/cancel `ADMIN MANAGER`. Manager per blueprint.
- Order statuses `DRAFT CONFIRMED AWAITING_MATERIALS READY_FOR_PRODUCTION IN_PRODUCTION QUALITY_CHECK READY_FOR_DELIVERY COMPLETED CANCELLED`. `CANCELLED` terminal; no cancellation after `IN_PRODUCTION`. `CONFIRMED` transitional; M3 confirm responses are `AWAITING_MATERIALS` or `READY_FOR_PRODUCTION`.
- Allowed transitions: `DRAFT→CONFIRMED|CANCELLED`; `CONFIRMED→AWAITING_MATERIALS|READY_FOR_PRODUCTION|CANCELLED`; `DRAFT→AWAITING_MATERIALS|READY_FOR_PRODUCTION` accepted by M3 confirm; `CONFIRMED→AWAITING_MATERIALS...`; `AWAITING_MATERIALS→READY_FOR_PRODUCTION|CANCELLED`; `READY_FOR_PRODUCTION→IN_PRODUCTION|CANCELLED`; `IN_PRODUCTION→QUALITY_CHECK`; `QUALITY_CHECK→IN_PRODUCTION|READY_FOR_DELIVERY`; `READY_FOR_DELIVERY→COMPLETED`.
- `POST` `{customerId,deadline,lines[{productId,qty,unitPricePaise?}],notes?}`. `customerId`, `productId` validated; customer/product active; active versioned BOM. 1–20 lines; `qty` integer ≥1; `unitPricePaise` integer ≥0 optional; deadline not before server `orderDate`. `unitPricePaise` defaults to snapshot product price. `totalPaise` integer; `orderNo` `ORD-YYYY-0001`. Snapshots `sku`, `productName`, `unitPricePaise`, `bomVersion`. `orderDate` server date. `lineNo`, `acceptedQty=0`.
- `PATCH` DRAFT only; `{lines?,deadline?,notes?}`. Provided lines rebuild snapshots; totals recalculated; at least one key. Lines/product price frozen after `CONFIRMED`.
- `check-materials` read-only; DRAFT only in M3. No counters/ledger/audit stock changes. Plan `{materialId,code,name?,unit?,requiredQty,availableAtCheck→available response,shortage,projectedAfter,status,recommendedQty}`. Response `{orderId,plan,summary:{shortageCount,canReserveAll}}`. `plan[].available` is pre-reservation available; `status` `SHORTAGE|BELOW_REORDER|OK`. Formula exactly blueprint; `recommendedQty` uses `reorderLevel`, `packSize`, pre-reservation availability. Shortage blocks; below-reorder is suggestion.
- `confirm` strict empty body; `Idempotency-Key` required valid UUID. Caller ADMIN/MANAGER. Source status `DRAFT`. `materialPlan` written once from pre-reservation availability; never recomputed after reservation. `materialPlan[]` `{materialId,code,requiredQty,availableAtCheck,shortage,reservedQty,issuedQty=0,status,recommendedQty}`. `planCheckedAt` server time.
- Confirmation `RESERVE` per material `reserveQty=min(requiredQty,availableAtCheck)`, `reason`, ref `{refType:ORDER,refId:orderId,orderId}`, key `ORDER:<orderId>:RESERVE:<materialId>`, server `actorId`. `reservedQty=reserveQty`. Final `AWAITING_MATERIALS` if any shortage else `READY_FOR_PRODUCTION`. `shortage` remains required-available pre-check, not remaining shortage after reserving available. No `RECEIPT`; no stock `onHand` change; only `reserved` increases by `reserveQty`. `stockMovements` append-only.
- Replay same `Idempotency-Key` on already confirmed order returns existing resource `replayed:true`; no additional reservation. Same key reused for a different order/payload `IDEMPOTENCY_KEY_REUSED`. Different key after confirmation `INVALID_STATE`. Concurrent confirmations cannot double-reserve. Fallback retry resumes completed `applyMovement` keys. Partial recovery does not recompute original `materialPlan` once reservations already exist for this order.
- Confirm response `{orderNo,status,reserved[{materialId,code,qty}],shortages[{materialId,code,qty}],materialPlan,order,replayed}`. `reserved` uses `reservedQty`; `shortages` uses original `shortage`.
- `cancel` `{reason}`; permitted `DRAFT`, `CONFIRMED`, `AWAITING_MATERIALS`, `READY_FOR_PRODUCTION`, `CANCELLED` replay. Blocked after `IN_PRODUCTION`. `RESERVATION_RELEASE` per `materialPlan.reservedQty`, key `ORDER:<orderId>:RESERVATION_RELEASE:<materialId>`, same order/material; never releases others. `materialPlan.reservedQty` remains original confirmation amount in history; status `CANCELLED`, `cancelReason`; `cancelledAt`. Repeated cancellation no repeated release; same reason replay. Status history append. `DRAFT` cancellation has no movements. 
- `deliver` `{note?}`; only `READY_FOR_DELIVERY→COMPLETED`. `deliveredAt`, note; audit. Not reachable in M3 except by pre-existing valid state; no production/quality shortcuts.
- Audit `CUSTOMER_CREATED`, `CUSTOMER_UPDATED`, `PRODUCT_CREATED`, `PRODUCT_UPDATED`, `BOM_UPDATED`, `SUPPLIER_CREATED`, `SUPPLIER_UPDATED`, `MATERIAL_CREATED`, `MATERIAL_UPDATED`, `ORDER_CREATED`, `ORDER_UPDATED`, `ORDER_CONFIRMED`, `ORDER_CANCELLED`, `ORDER_DELIVERED`, `ORDER_STATUS_CHANGED`. No secrets.
- All quantities passed through `roundQty` max 3 dp; rounding to zero/non-positive rejected; DB pipeline `$round`, stock counters guarded `onHand≥0 reserved≥0 reserved≤onHand`; integer paise only for money.
