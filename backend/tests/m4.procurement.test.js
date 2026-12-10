/**
 * M4 procurement: PO creation/validation, full receipt + idempotency +
 * concurrency, auto-reserve from the stored plan, cancellation, RBAC, and the
 * AI inventory recommendation with deterministic Node fallback + golden parity.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';
import { User } from '../src/modules/auth/user.model.js';
import { AuditLog } from '../src/common/audit/auditLog.model.js';
import { StockMovement } from '../src/modules/inventory/stockMovement.model.js';
import { Order } from '../src/modules/orders/order.model.js';
import { PurchaseOrder } from '../src/modules/procurement/purchaseOrder.model.js';
import { ProductionBatch } from '../src/modules/production/productionBatch.model.js';
import * as inventoryService from '../src/modules/inventory/inventory.service.js';
import * as ordersService from '../src/modules/orders/orders.service.js';
import * as productsService from '../src/modules/masterdata/products.service.js';
import * as customersService from '../src/modules/masterdata/customers.service.js';
import * as suppliersService from '../src/modules/masterdata/suppliers.service.js';
import * as purchaseOrdersService from '../src/modules/procurement/purchaseOrders.service.js';
import * as aiService from '../src/modules/ai/ai.service.js';
import { aiCircuitState, requestInventoryRecommendation, resetAiCircuit } from '../src/modules/ai/ai.client.js';
import { computeMaterialPlan } from '../src/modules/inventory/inventory.calc.js';
import { seedOpeningInventory } from '../src/seed/seedOpeningInventory.js';
import { resetEnvCache } from '../src/config/env.js';
import { db } from '../src/config/db.js';
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase, TEST_PASSWORD } from './helpers/db.js';

const fixture = JSON.parse(readFileSync(new URL('../../contracts/inventory-recommendation.fixture.json', import.meta.url), 'utf8'));

let dbReady = false;
let seq = 0;

beforeAll(async () => { await startMemoryDatabase(); dbReady = true; });
afterAll(async () => { await stopMemoryDatabase(); });
beforeEach(async () => { if (dbReady) await clearDatabase(); db.transactionsSupported = false; });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.AI_INTERNAL_KEY; delete process.env.AI_TIMEOUT_MS; resetEnvCache(); resetAiCircuit(); db.transactionsSupported = false; });

async function makeUser(role = 'ADMIN', overrides = {}) {
  seq += 1;
  return User.create({ name: `M4 ${role}`, email: `m4-${seq}-${randomBytes(3).toString('hex')}@erp.demo`, passwordHash: await hashPassword(TEST_PASSWORD), role, status: 'ACTIVE', ...overrides });
}
function tokenFor(user) { return jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' }); }
function auth(req, user) { return req.set('Authorization', `Bearer ${tokenFor(user)}`); }

async function seedAll() { await seedOpeningInventory({ actorId: '000000000000000000000000', actorRole: 'ADMIN' }); }
async function stockByCode() {
  const items = (await inventoryService.listMaterials({ limit: 100 })).items;
  return Object.fromEntries(items.map((m) => [m.code, m]));
}
function materialIds(stock) {
  return Object.fromEntries(Object.entries(stock).map(([code, m]) => [code, m.id]));
}
async function confirmedOrder(qty = 100) {
  await seedAll();
  const customer = (await customersService.listCustomers({ q: 'Kovai', limit: 1 })).items[0];
  const product = await productsService.findProductBySku('TWL-001');
  const deadline = ordersService.dateKeyIST(new Date(Date.now() + 14 * 86400000));
  const order = await ordersService.createOrder({ customerId: customer.id, deadline, lines: [{ productId: product.id, qty, unitPricePaise: 26000 }] }, { actorId: '000000000000000000000000', actorRole: 'ADMIN' });
  await ordersService.confirmOrder(order.id, { idempotencyKey: randomUUID(), actorId: '000000000000000000000000', actorRole: 'ADMIN' });
  return order;
}
async function oneSupplier() { return (await suppliersService.listSuppliers({ limit: 1 })).items[0]; }
function expectedDate() { return ordersService.dateKeyIST(new Date(Date.now() + 7 * 86400000)); }
function poInput(order, supplier, ids) {
  return {
    supplierId: supplier.id,
    orderId: order.id,
    expectedDate: expectedDate(),
    lines: [
      { materialId: ids['RM-YARN40'], qty: 30, unitCostPaise: 32000 },
      { materialId: ids['RM-DYE-RX'], qty: 1, unitCostPaise: 60000 },
      { materialId: ids['RM-BORD'], qty: 0.5, unitCostPaise: 40000 },
      { materialId: ids['RM-BAG'], qty: 100, unitCostPaise: 300 },
    ],
    note: 'M4 acceptance PO',
  };
}

// ------------------------------- golden parity -------------------------------

test('Node computeMaterialPlan matches the shared golden AI fixture exactly', () => {
  const actual = computeMaterialPlan(fixture.request.items, 1);
  expect(actual).toHaveLength(fixture.expected.items.length);
  for (const [index, expected] of fixture.expected.items.entries()) {
    expect(actual[index]).toMatchObject({
      materialId: expected.materialId,
      code: expected.code,
      requiredQty: expected.requiredQty,
      available: expected.available,
      shortage: expected.shortage,
      projectedAfter: expected.projectedAfter,
      status: expected.status,
      recommendedQty: expected.recommendedQty,
    });
  }
});

// --------------------------------- PO create ---------------------------------

test('PO create is APPROVED with line snapshots, integer paise totals, no stock change, and strict validation', async () => {
  const user = await makeUser('ADMIN');
  const order = await confirmedOrder();
  const supplier = await oneSupplier();
  const stock = await stockByCode();
  const ids = materialIds(stock);
  const movementCount = await StockMovement.countDocuments({});
  const po = await purchaseOrdersService.createPurchaseOrder(poInput(order, supplier, ids), { actorId: String(user._id), actorRole: 'ADMIN' });

  expect(po.status).toBe('APPROVED');
  expect(po.poNo).toMatch(/^PO-\d{4}$/);
  expect(po.supplierName).toBe(supplier.name);
  expect(po.lines.find((l) => l.code === 'RM-YARN40')).toMatchObject({ qtyOrdered: 30, unitCostPaise: 32000, qtyReceived: 0, lineTotalPaise: 960000 });
  expect(po.totalPaise).toBe(960000 + 60000 + 20000 + 30000);
  expect(Number.isInteger(po.totalPaise)).toBe(true);
  expect(await StockMovement.countDocuments({})).toBe(movementCount);
  expect(await stockByCode()).toEqual(stock);

  const base = poInput(order, supplier, ids);
  await expect(purchaseOrdersService.createPurchaseOrder({ ...base, lines: [] }, { actorId: String(user._id) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(purchaseOrdersService.createPurchaseOrder({ ...base, lines: [base.lines[0], base.lines[0]] }, { actorId: String(user._id) })).rejects.toMatchObject({ code: 'DUPLICATE' });
  await expect(purchaseOrdersService.createPurchaseOrder({ ...base, lines: [{ ...base.lines[0], qty: 0 }] }, { actorId: String(user._id) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(purchaseOrdersService.createPurchaseOrder({ ...base, lines: [{ ...base.lines[0], qty: 1.2345 }] }, { actorId: String(user._id) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(purchaseOrdersService.createPurchaseOrder({ ...base, lines: [{ ...base.lines[0], unitCostPaise: 12.5 }] }, { actorId: String(user._id) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(purchaseOrdersService.createPurchaseOrder({ ...base, supplierId: new mongoose.Types.ObjectId().toString() }, { actorId: String(user._id) })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await AuditLog.findOne({ action: 'PO_CREATED', entityId: po.id })).toBeTruthy();
});

// -------------------------------- receipt ------------------------------------

test('M4 exact receipt: stock received once, shortage auto-reserved, order READY, reconciliation clean, no batch', async () => {
  const user = await makeUser('MANAGER');
  const order = await confirmedOrder();
  expect((await ordersService.getOrder(order.id)).status).toBe('AWAITING_MATERIALS');
  const supplier = await oneSupplier();
  const ids = materialIds(await stockByCode());
  const po = await purchaseOrdersService.createPurchaseOrder(poInput(order, supplier, ids), { actorId: String(user._id), actorRole: 'MANAGER' });

  const key = randomUUID();
  const receipt = await purchaseOrdersService.receivePurchaseOrder(po.id, { supplierInvoiceNo: 'INV-1' }, { idempotencyKey: key, actorId: String(user._id), actorRole: 'MANAGER' });
  expect(receipt.status).toBe('RECEIVED');
  expect(receipt.replayed).toBe(false);
  expect(Object.fromEntries(receipt.receipts.map((r) => [r.code, r]))).toMatchObject({
    'RM-YARN40': { qty: 30, onHandAfter: 50 },
    'RM-DYE-RX': { qty: 1, onHandAfter: 4 },
    'RM-BORD': { qty: 0.5, onHandAfter: 4.5 },
    'RM-BAG': { qty: 100, onHandAfter: 160 },
  });
  expect(Object.fromEntries(receipt.autoReserved.map((r) => [r.code, r.qty]))).toEqual({ 'RM-YARN40': 16.5, 'RM-BAG': 40 });
  expect(receipt.orderStatus).toBe('READY_FOR_PRODUCTION');

  const stock = await stockByCode();
  expect([stock['RM-YARN40'].onHand, stock['RM-YARN40'].reserved]).toEqual([50, 36.5]);
  expect([stock['RM-DYE-RX'].onHand, stock['RM-DYE-RX'].reserved]).toEqual([4, 1.82]);
  expect([stock['RM-BORD'].onHand, stock['RM-BORD'].reserved]).toEqual([4.5, 3.1]);
  expect([stock['RM-BAG'].onHand, stock['RM-BAG'].reserved]).toEqual([160, 100]);

  const saved = await ordersService.getOrder(order.id);
  expect(saved.status).toBe('READY_FOR_PRODUCTION');
  expect(Object.fromEntries(saved.materialPlan.map((m) => [m.code, m.reservedQty]))).toEqual({
    'RM-YARN40': 31.5, 'RM-DYE-RX': 1.32, 'RM-BORD': 2.1, 'RM-BAG': 100,
  });

  const reconciliation = await inventoryService.reconcile();
  expect(reconciliation.every((r) => r.inSync && r.driftOnHand === 0 && r.driftReserved === 0)).toBe(true);
  expect(await ProductionBatch.countDocuments({})).toBe(0);
  expect(await AuditLog.findOne({ action: 'PO_RECEIVED', entityId: po.id })).toBeTruthy();
  expect(await AuditLog.findOne({ action: 'ORDER_MATERIALS_RESERVED', entityId: order.id })).toBeTruthy();
  expect(await PurchaseOrder.countDocuments({ status: 'RECEIVED' })).toBe(1);

  // Replay same key/body is safe and changes nothing.
  const movementCount = await StockMovement.countDocuments({});
  const replay = await purchaseOrdersService.receivePurchaseOrder(po.id, { supplierInvoiceNo: 'INV-1' }, { idempotencyKey: key, actorId: String(user._id), actorRole: 'MANAGER' });
  expect(replay.replayed).toBe(true);
  expect(await StockMovement.countDocuments({})).toBe(movementCount);
  expect(await stockByCode()).toEqual(stock);

  await expect(purchaseOrdersService.receivePurchaseOrder(po.id, { supplierInvoiceNo: 'OTHER' }, { idempotencyKey: key, actorId: String(user._id) })).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  await expect(purchaseOrdersService.receivePurchaseOrder(po.id, {}, { idempotencyKey: randomUUID(), actorId: String(user._id) })).rejects.toMatchObject({ code: 'INVALID_STATE' });
  expect(await stockByCode()).toEqual(stock);
});

test.each([true, false])('concurrent receipts with the same key apply stock once; different keys never double-receive [transactionsSupported=%s]', async (transactionsSupported) => {
  db.transactionsSupported = transactionsSupported;
  const user = await makeUser('STOREKEEPER');
  const order = await confirmedOrder();
  const supplier = await oneSupplier();
  const ids = materialIds(await stockByCode());
  const po = await purchaseOrdersService.createPurchaseOrder(poInput(order, supplier, ids), { actorId: String(user._id), actorRole: 'STOREKEEPER' });
  const key = randomUUID();
  const [a, b] = await Promise.all([
    purchaseOrdersService.receivePurchaseOrder(po.id, {}, { idempotencyKey: key, actorId: String(user._id), actorRole: 'STOREKEEPER' }),
    purchaseOrdersService.receivePurchaseOrder(po.id, {}, { idempotencyKey: key, actorId: String(user._id), actorRole: 'STOREKEEPER' }),
  ]);
  expect([a.replayed, b.replayed].filter(Boolean)).toHaveLength(1);
  const stock = await stockByCode();
  expect(stock['RM-YARN40'].onHand).toBe(50);
  expect(stock['RM-BAG'].onHand).toBe(160);
  expect(await StockMovement.countDocuments({ refType: 'PO', type: 'RECEIPT' })).toBe(4);

  const other = await purchaseOrdersService.createPurchaseOrder(poInput(order, supplier, ids), { actorId: String(user._id) });
  const [c, d] = await Promise.allSettled([
    purchaseOrdersService.receivePurchaseOrder(other.id, {}, { idempotencyKey: randomUUID(), actorId: String(user._id) }),
    purchaseOrdersService.receivePurchaseOrder(other.id, {}, { idempotencyKey: randomUUID(), actorId: String(user._id) }),
  ]);
  expect([c.status, d.status].filter((s) => s === 'fulfilled')).toHaveLength(1);
  expect((await stockByCode())['RM-YARN40'].onHand).toBe(80);
});

test('cancel is APPROVED-only, reason required, no stock change, and terminal statuses are immutable', async () => {
  const user = await makeUser('MANAGER');
  const order = await confirmedOrder();
  const supplier = await oneSupplier();
  const ids = materialIds(await stockByCode());
  const stock = await stockByCode();
  const po = await purchaseOrdersService.createPurchaseOrder(poInput(order, supplier, ids), { actorId: String(user._id) });

  await expect(purchaseOrdersService.cancelPurchaseOrder(po.id, { reason: '' }, { actorId: String(user._id) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  const cancelled = await purchaseOrdersService.cancelPurchaseOrder(po.id, { reason: 'No longer needed' }, { actorId: String(user._id) });
  expect(cancelled.purchaseOrder.status).toBe('CANCELLED');
  expect(await stockByCode()).toEqual(stock);
  const replay = await purchaseOrdersService.cancelPurchaseOrder(po.id, { reason: 'again' }, { actorId: String(user._id) });
  expect(replay.replayed).toBe(true);

  const receivedPo = await purchaseOrdersService.createPurchaseOrder(poInput(order, supplier, ids), { actorId: String(user._id) });
  await purchaseOrdersService.receivePurchaseOrder(receivedPo.id, {}, { idempotencyKey: randomUUID(), actorId: String(user._id) });
  await expect(purchaseOrdersService.cancelPurchaseOrder(receivedPo.id, { reason: 'x' }, { actorId: String(user._id) })).rejects.toMatchObject({ code: 'INVALID_STATE' });
});

// ----------------------------------- AI --------------------------------------

test('AI recommendation falls back to Node when unconfigured, with exact golden numbers', async () => {
  const user = await makeUser('MANAGER');
  const order = await confirmedOrder();
  process.env.AI_INTERNAL_KEY = '';
  resetEnvCache();
  const result = await aiService.getInventoryRecommendation(order.id, { requestId: 'req-ai-fallback' });
  expect(result.source).toBe('node-fallback');
  expect(result.method).toBe('RULE_BASED');
  expect(result.isMachineLearning).toBe(false);
  const byCode = Object.fromEntries(result.items.map((i) => [i.code, i]));
  expect(byCode['RM-YARN40']).toMatchObject({ requiredQty: 31.5, available: 15, shortage: 16.5, projectedAfter: -16.5, status: 'SHORTAGE', recommendedQty: 30 });
  expect(byCode['RM-DYE-RX']).toMatchObject({ recommendedQty: 1, status: 'BELOW_REORDER' });
  expect(byCode['RM-BORD']).toMatchObject({ recommendedQty: 0.5, status: 'BELOW_REORDER' });
  expect(byCode['RM-BAG']).toMatchObject({ recommendedQty: 100, status: 'SHORTAGE' });
  void user;
});

test('AI service parity match is returned; a numeric mismatch returns Node values with parityMismatch', async () => {
  await makeUser('MANAGER');
  const order = await confirmedOrder();

  // Baseline = deterministic Node calculation for this exact order.
  process.env.AI_INTERNAL_KEY = '';
  resetEnvCache();
  resetAiCircuit();
  const baseline = await aiService.getInventoryRecommendation(order.id);
  expect(baseline.source).toBe('node-fallback');

  process.env.AI_INTERNAL_KEY = 'test-ai-key';
  process.env.AI_SERVICE_URL = 'http://ai.test';
  resetEnvCache();
  resetAiCircuit();

  const nodeItems = baseline.items;
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ items: nodeItems, method: 'RULE_BASED', isMachineLearning: false }) })));
  const matched = await aiService.getInventoryRecommendation(order.id);
  expect(matched.source).toBe('ai-service');
  expect(matched.parityMismatch).toBe(false);
  expect(matched.items.find((i) => i.code === 'RM-YARN40').recommendedQty).toBe(30);

  const mismatched = nodeItems.map((item, index) => (index === 0 ? { ...item, recommendedQty: 999 } : item));
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ items: mismatched }) })));
  const guarded = await aiService.getInventoryRecommendation(order.id);
  expect(guarded.source).toBe('ai-service');
  expect(guarded.parityMismatch).toBe(true);
  expect(guarded.items.find((i) => i.code === 'RM-YARN40').recommendedQty).toBe(30);
  expect(guarded.items.find((i) => i.code === 'RM-BAG').recommendedQty).toBe(100);
});

test('AI circuit opens after repeated failures, then short-circuits; timeout degrades safely', async () => {
  process.env.AI_INTERNAL_KEY = 'test-ai-key';
  process.env.AI_SERVICE_URL = 'http://ai.test';
  process.env.AI_TIMEOUT_MS = '20';
  resetEnvCache();
  resetAiCircuit();

  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network down'); }));
  for (let i = 0; i < 3; i += 1) {
    const result = await requestInventoryRecommendation({ items: [] });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('network_error');
  }
  expect(aiCircuitState().isOpen).toBe(true);
  const shortCircuited = await requestInventoryRecommendation({ items: [] });
  expect(shortCircuited).toEqual({ ok: false, reason: 'circuit_open' });

  resetAiCircuit();
  vi.stubGlobal('fetch', vi.fn((_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('aborted')));
  })));
  const timedOut = await requestInventoryRecommendation({ items: [] });
  expect(timedOut.ok).toBe(false);
  expect(timedOut.reason).toBe('network_error');
});

test('procurement + AI API RBAC, strict bodies, Idempotency-Key required, and recommendation route', async () => {
  const admin = await makeUser('ADMIN');
  const manager = await makeUser('MANAGER');
  const store = await makeUser('STOREKEEPER');
  const supervisor = await makeUser('SUPERVISOR');
  const accountant = await makeUser('ACCOUNTANT');
  const artisan = await makeUser('ARTISAN', { artisanId: new mongoose.Types.ObjectId() });
  const order = await confirmedOrder();
  const supplier = await oneSupplier();
  const ids = materialIds(await stockByCode());
  const body = poInput(order, supplier, ids);
  const api = request(createApp());

  expect((await api.get('/api/purchase-orders')).status).toBe(401);
  expect((await auth(api.post('/api/purchase-orders'), store).send(body)).status).toBe(403);
  expect((await auth(api.post('/api/purchase-orders'), accountant).send(body)).status).toBe(403);
  const created = await auth(api.post('/api/purchase-orders'), manager).send(body);
  expect(created.status).toBe(201);
  const poId = created.body.data.id;
  expect((await auth(api.get('/api/purchase-orders?page=1&limit=5&status=APPROVED'), store)).status).toBe(200);
  expect((await auth(api.get(`/api/purchase-orders/${poId}`), accountant)).status).toBe(200);
  expect((await auth(api.post(`/api/purchase-orders/${poId}/receive`), store).send({})).status).toBe(422); // no key
  expect((await auth(api.post(`/api/purchase-orders/${poId}/receive`).set('Idempotency-Key', 'not-a-uuid'), store).send({})).status).toBe(422);
  expect((await auth(api.post(`/api/purchase-orders/${poId}/receive`).set('Idempotency-Key', randomUUID()), supervisor).send({})).status).toBe(403);
  const received = await auth(api.post(`/api/purchase-orders/${poId}/receive`).set('Idempotency-Key', randomUUID()), store).send({ supplierInvoiceNo: 'API-1' });
  expect(received.status).toBe(200);
  expect(received.body.meta.replayed).toBe(false);
  expect((await auth(api.post(`/api/purchase-orders/${poId}/cancel`), manager).send({ reason: 'x' })).status).toBe(409);
  expect((await auth(api.post('/api/purchase-orders'), admin).send({ ...body, extra: true })).status).toBe(422);

  // AI recommendation: ADMIN/MANAGER/STOREKEEPER only; supervisor/accountant/artisan denied.
  const aiBody = { orderId: order.id };
  expect((await auth(api.post('/api/ai/inventory-recommendation'), store).send(aiBody)).status).toBe(200);
  expect((await auth(api.post('/api/ai/inventory-recommendation'), manager).send(aiBody)).status).toBe(200);
  expect((await auth(api.post('/api/ai/inventory-recommendation'), supervisor).send(aiBody)).status).toBe(403);
  expect((await auth(api.post('/api/ai/inventory-recommendation'), accountant).send(aiBody)).status).toBe(403);
  expect((await auth(api.post('/api/ai/inventory-recommendation'), artisan).send(aiBody)).status).toBe(403);
  expect((await auth(api.post('/api/ai/inventory-recommendation'), manager).send({ orderId: order.id, extra: 1 })).status).toBe(422);
  const ai = await auth(api.post('/api/ai/inventory-recommendation'), manager).send(aiBody);
  expect(ai.body.data.source).toBe('node-fallback');
  expect(ai.body.data.isMachineLearning).toBe(false);
});

// Suppress unused-import lint noise for Order (used indirectly via service).
void Order;
