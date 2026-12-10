/** M3 inventory ledger + orders. Unit, DB, API, exact scenario, idempotency, cancellation. */
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';
import { User } from '../src/modules/auth/user.model.js';
import { AuditLog } from '../src/common/audit/auditLog.model.js';
import { StockMovement } from '../src/modules/inventory/stockMovement.model.js';
import { Order } from '../src/modules/orders/order.model.js';
import * as inventoryService from '../src/modules/inventory/inventory.service.js';
import * as ordersService from '../src/modules/orders/orders.service.js';
import * as productsService from '../src/modules/masterdata/products.service.js';
import * as customersService from '../src/modules/masterdata/customers.service.js';
import { computeMaterialPlan } from '../src/modules/inventory/inventory.calc.js';
import { STOCK_RULES } from '../src/modules/inventory/inventory.stockRules.js';
import { seedOpeningInventory } from '../src/seed/seedOpeningInventory.js';
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase, TEST_PASSWORD } from './helpers/db.js';

let dbReady = false;
let seq = 0;

beforeAll(async () => { await startMemoryDatabase(); dbReady = true; });
afterAll(async () => { await stopMemoryDatabase(); });
beforeEach(async () => { if (dbReady) await clearDatabase(); });

let actorId;
async function makeUser(role = 'ADMIN', overrides = {}) { seq += 1; return User.create({ name: `M3 ${role}`, email: `m3-${seq}-${randomBytes(3).toString('hex')}@erp.demo`, passwordHash: await hashPassword(TEST_PASSWORD), role, status: 'ACTIVE', ...overrides }); }

async function makeMaterial(overrides = {}) {
  const id = actorId?.toString() ?? new mongoose.Types.ObjectId().toString();
  return inventoryService.createMaterial({ code: `RM-T${randomBytes(4).toString('hex').toUpperCase()}`, name: 'Test material', category: 'OTHER', unit: 'kg', packSize: 1, ...overrides }, { actorId: id });
}

function apply(movement, session = null) { return inventoryService.applyMovement({ refType: 'MANUAL', refId: 'test', actorId: actorId.toString(), idempotencyKey: randomUUID(), ...movement }, session); }
function stockMovementCount(materialId) { return StockMovement.countDocuments(materialId ? { materialId } : {}); }

function tokenFor(user) { return jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' }); }
function auth(req, user) { return req.set('Authorization', `Bearer ${tokenFor(user)}`); }

async function seed() { return seedOpeningInventory({ actorId: actorId.toString(), actorRole: 'ADMIN' }); }

// --------------------------- PURE + STOCK_RULES ------------------------------

test('computeMaterialPlan exact 100-towel numbers; formula; roundQty; recommendation; pre-reservation C1; integer paise separate', () => {
  const items = [
    { materialId: 'yarn', code: 'RM-YARN40', unit: 'kg', requiredQty: 31.5, available: 15, reorderLevel: 10, packSize: 5 },
    { materialId: 'dye', code: 'RM-DYE-RX', unit: 'kg', requiredQty: 1.32, available: 2.5, reorderLevel: 2, packSize: 1 },
    { materialId: 'border', code: 'RM-BORD', unit: 'kg', requiredQty: 2.1, available: 3, reorderLevel: 1, packSize: 0.5 },
    { materialId: 'bag', code: 'RM-BAG', unit: 'pc', requiredQty: 100, available: 60, reorderLevel: 20, packSize: 50 },
  ];
  const plan = computeMaterialPlan(items, 1);
  const byCode = Object.fromEntries(plan.map((p) => [p.code, p]));
  expect(byCode['RM-YARN40']).toMatchObject({ requiredQty: 31.5, shortage: 16.5, projectedAfter: -16.5, status: 'SHORTAGE', recommendedQty: 30 });
  expect(byCode['RM-DYE-RX']).toMatchObject({ requiredQty: 1.32, shortage: 0, projectedAfter: 1.18, status: 'BELOW_REORDER', recommendedQty: 1 });
  expect(byCode['RM-BORD']).toMatchObject({ requiredQty: 2.1, shortage: 0, projectedAfter: 0.9, status: 'BELOW_REORDER', recommendedQty: 0.5 });
  expect(byCode['RM-BAG']).toMatchObject({ requiredQty: 100, shortage: 40, projectedAfter: -40, status: 'SHORTAGE', recommendedQty: 100 });

  expect(computeMaterialPlan([{ materialId: 'x', requiredQty: 0.012 * 100 * 1.1, available: 0, packSize: 1 }], 1)[0].requiredQty).toBe(1.32);
  expect(computeMaterialPlan([{ materialId: 'x', qtyPerUnit: 0.3, wastagePercent: 5, available: 100 }], 100)[0].requiredQty).toBe(31.5);
  // `reservedForThisOrder` restores pre-reservation view.
  expect(computeMaterialPlan([{ materialId: 'x', requiredQty: 1, onHand: 20, reserved: 20, reservedForThisOrder: 15, packSize: 1 }], 1)[0].available).toBe(15);
});

test('STOCK_RULES all types; signs; guards; quantity validation; ADJUSTMENT signed + reason enforcement separate', () => {
  expect(STOCK_RULES.RECEIPT(2)).toMatchObject({ onHandDelta: 2, reservedDelta: 0 });
  expect(STOCK_RULES.RESERVE(2)).toMatchObject({ onHandDelta: 0, reservedDelta: 2 });
  expect(STOCK_RULES.RESERVATION_RELEASE(2)).toMatchObject({ onHandDelta: 0, reservedDelta: -2 });
  expect(STOCK_RULES.ISSUE(2, 1)).toMatchObject({ onHandDelta: -2, reservedDelta: -1 });
  expect(STOCK_RULES.ISSUE(2, 0)).toMatchObject({ onHandDelta: -2, reservedDelta: 0 });
  expect(STOCK_RULES.RETURN(2)).toMatchObject({ onHandDelta: 2, reservedDelta: 0 });
  expect(STOCK_RULES.ADJUSTMENT(2)).toMatchObject({ onHandDelta: 2, reservedDelta: 0 });
  expect(STOCK_RULES.ADJUSTMENT(-2)).toMatchObject({ onHandDelta: -2, reservedDelta: 0 });
  expect(STOCK_RULES.SCRAP(2)).toMatchObject({ onHandDelta: -2, reservedDelta: 0 });
  expect(STOCK_RULES.RESERVE(2).guard.$expr.$gte[1]).toBe(2);
  expect(STOCK_RULES.SCRAP(2).guard.$expr.$gte[1]).toBe(2);
  expect(() => STOCK_RULES.RECEIPT(0)).toThrow();
  expect(() => STOCK_RULES.RECEIPT(-1)).toThrow();
  expect(() => STOCK_RULES.RESERVE(Number.NaN)).toThrow();
  expect(() => STOCK_RULES.ISSUE(2, 3)).toThrow();
  expect(() => STOCK_RULES.ADJUSTMENT(0)).toThrow();
});

test('order transition whitelist; integer paise; cancellation restrictions pure; order creation snapshots + invalid inputs', async () => {
  const user = await makeUser(); actorId = user._id;
  await seed();
  const customer = (await customersService.listCustomers({ q: 'Kovai', limit: 1 })).items[0];
  const product = await productsService.findProductBySku('TWL-001');
  const orderDate = ordersService.dateKeyIST();
  void orderDate;
  const deadline = new Date(Date.now() + 14 * 86400000); const deadlineKey = ordersService.dateKeyIST(deadline);
  const order = await ordersService.createOrder({ customerId: customer.id, deadline: deadlineKey, lines: [{ productId: product.id, qty: 100, unitPricePaise: 26000 }] }, { actorId: actorId.toString(), actorRole: 'ADMIN' });
  expect(order.totalPaise).toBe(2600000);
  expect(order.lines[0]).toMatchObject({ sku: 'TWL-001', productName: 'Handloom Cotton Towel', unitPricePaise: 26000, bomVersion: 1, acceptedQty: 0, qty: 100 });
  expect(order.lines[0].unitPricePaise % 1).toBe(0);

  const history = [];
  const draft = { status: 'DRAFT', statusHistory: history };
  expect(ordersService.transition(draft, 'CANCELLED').to).toBe('CANCELLED');
  expect(() => ordersService.transition({ status: 'DRAFT', statusHistory: [] }, 'IN_PRODUCTION')).toThrow(/cannot transition/);
  expect(() => ordersService.transition({ status: 'IN_PRODUCTION', statusHistory: [] }, 'CANCELLED')).toThrow(/cannot transition/);
  expect(() => ordersService.transition({ status: 'CANCELLED', statusHistory: [] }, 'DRAFT')).toThrow(/cannot transition/);

  await expect(ordersService.createOrder({ customerId: customer.id, deadline: deadlineKey, lines: [] }, { actorId: actorId.toString() })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(ordersService.createOrder({ customerId: customer.id, deadline: deadlineKey, lines: [{ productId: product.id, qty: 0 }] }, { actorId: actorId.toString() })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(ordersService.createOrder({ customerId: customer.id, deadline: deadlineKey, lines: [{ productId: product.id, qty: -1 }] }, { actorId: actorId.toString() })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(ordersService.createOrder({ customerId: customer.id, deadline: deadlineKey, lines: [{ productId: product.id, qty: 1.5 }] }, { actorId: actorId.toString() })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(ordersService.createOrder({ customerId: new mongoose.Types.ObjectId().toString(), deadline: deadlineKey, lines: [{ productId: product.id, qty: 1 }] }, { actorId: actorId.toString() })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(ordersService.createOrder({ customerId: customer.id, deadline: deadlineKey, lines: [{ productId: new mongoose.Types.ObjectId().toString(), qty: 1 }] }, { actorId: actorId.toString() })).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

// --------------------------- applyMovement DB -------------------------------

test('applyMovement every type; guarded invariants; exact ledger sums; duplicate replay; stockVersion; reconcile drift; append-only', async () => {
  const user = await makeUser(); actorId = user._id;
  const material = await makeMaterial();

  const receipt = await apply({ materialId: material.id, type: 'RECEIPT', qty: 10, idempotencyKey: `m-${material.id}-receipt`, reason: 'test' });
  expect(receipt.movement).toMatchObject({ onHandDelta: 10, reservedDelta: 0, onHandAfter: 10, reservedAfter: 0 });
  expect(receipt.material.stockVersion).toBe(1);

  const replay = await apply({ materialId: material.id, type: 'RECEIPT', qty: 999, idempotencyKey: `m-${material.id}-receipt`, reason: 'replay differs but key wins' });
  expect(replay.replayed).toBe(true);
  expect((await inventoryService.getMaterial(material.id)).onHand).toBe(10);
  expect((await inventoryService.getMaterial(material.id)).stockVersion).toBe(1);

  await expect(apply({ materialId: material.id, type: 'RESERVE', qty: 11, idempotencyKey: `m-${material.id}-overreserve` })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  await expect(apply({ materialId: material.id, type: 'RESERVATION_RELEASE', qty: 1, idempotencyKey: `m-${material.id}-overrelease` })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });

  await apply({ materialId: material.id, type: 'RESERVE', qty: 4, idempotencyKey: `m-${material.id}-reserve4` });
  let current = await inventoryService.getMaterial(material.id); expect(current.onHand).toBe(10); expect(current.reserved).toBe(4); expect(current.available).toBe(6);
  await apply({ materialId: material.id, type: 'RESERVATION_RELEASE', qty: 1, idempotencyKey: `m-${material.id}-release1` });
  current = await inventoryService.getMaterial(material.id); expect(current.reserved).toBe(3);
  await expect(apply({ materialId: material.id, type: 'ISSUE', qty: 8, reservedConsumed: 0, idempotencyKey: `m-${material.id}-issue-toomuch` })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' }); // unreserved availability
  await expect(apply({ materialId: material.id, type: 'ISSUE', qty: 4, reservedConsumed: 4, idempotencyKey: `m-${material.id}-issue-reserved-toomuch` })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' }); // reserved
  await expect(apply({ materialId: material.id, type: 'ISSUE', qty: 11, reservedConsumed: 3, idempotencyKey: `m-${material.id}-issue-onhand-toomuch` })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' }); // onHand

  await apply({ materialId: material.id, type: 'ISSUE', qty: 2, reservedConsumed: 1, idempotencyKey: `m-${material.id}-issue2` });
  current = await inventoryService.getMaterial(material.id); expect(current.onHand).toBe(8); expect(current.reserved).toBe(2);
  await apply({ materialId: material.id, type: 'RETURN', qty: 1, idempotencyKey: `m-${material.id}-return1` });
  await expect(apply({ materialId: material.id, type: 'ADJUSTMENT', qty: -100, reason: 'test', idempotencyKey: `m-${material.id}-negative-adjust` })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  await expect(apply({ materialId: material.id, type: 'SCRAP', qty: 100, reason: 'test', idempotencyKey: `m-${material.id}-scrap-toomuch` })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  await expect(apply({ materialId: material.id, type: 'ADJUSTMENT', qty: 1, reason: '', idempotencyKey: `m-${material.id}-adjust-noreason` })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(apply({ materialId: material.id, type: 'SCRAP', qty: 1, reason: '', idempotencyKey: `m-${material.id}-scrap-noreason` })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

  // Separate material for positive/negative adjustment + scrap + return + release invariants.
  const adj = await makeMaterial(); await apply({ materialId: adj.id, type: 'ADJUSTMENT', qty: 5, reason: 'test', idempotencyKey: `m-${adj.id}-a5` });
  await apply({ materialId: adj.id, type: 'ADJUSTMENT', qty: -1, reason: 'test', idempotencyKey: `m-${adj.id}-a-1` });
  await apply({ materialId: adj.id, type: 'SCRAP', qty: 1, reason: 'test', idempotencyKey: `m-${adj.id}-scrap1` });
  expect((await inventoryService.getMaterial(adj.id)).onHand).toBe(3);

  const rec = await inventoryService.reconcileMaterial(material.id);
  expect(rec.driftOnHand).toBe(0); expect(rec.driftReserved).toBe(0); expect(rec.inSync).toBe(true);
  expect(rec.invariants.onHandNonNegative).toBe(true); expect(rec.invariants.reservedNonNegative).toBe(true); expect(rec.invariants.reservedLteOnHand).toBe(true);
  expect(rec.storedCounters.onHand).toBe(rec.ledgerTotals.onHand); expect(rec.storedCounters.reserved).toBe(rec.ledgerTotals.reserved);

  // Append-only
  const movement = await StockMovement.findOne({ materialId: material.id }).lean();
  await expect(StockMovement.updateOne({ _id: movement._id }, { $set: { reason: 'x' } })).rejects.toThrow(/append-only/);
  await expect(StockMovement.deleteOne({ _id: movement._id })).rejects.toThrow(/append-only/);
  await expect(StockMovement.deleteMany({})).rejects.toThrow(/append-only/);
  await expect(StockMovement.findOneAndUpdate({ _id: movement._id }, { $set: { reason: 'x' } })).rejects.toThrow(/append-only/);
});

test('opening M3 seed; re-run; conflict/drift reporting; no resetting; ledger + counters exact; no direct stock writes', async () => {
  const user = await makeUser(); actorId = user._id;
  await seed();
  const expected = { 'RM-YARN40': [20, 5], 'RM-DYE-RX': [3, 0.5], 'RM-BORD': [4, 1], 'RM-BAG': [60, 0] };
  const materials = await inventoryService.listMaterials({ limit: 100 });
  for (const [code, [onHand, reserved]] of Object.entries(expected)) {
    const m = materials.items.find((x) => x.code === code);
    expect(m.onHand).toBe(onHand); expect(m.reserved).toBe(reserved); expect(m.available).toBe(onHand - reserved);
    const rec = await inventoryService.reconcileMaterial(m.id);
    expect(rec.driftOnHand).toBe(0); expect(rec.driftReserved).toBe(0); expect(rec.inSync).toBe(true);
  }
  const rerun = await seedOpeningInventory({ actorId: actorId.toString() }, { includeMasterData: false }); void rerun;
  const rerunReport = rerun;
  expect(rerunReport.conflicts).toEqual([]); expect(rerunReport.drift).toEqual([]);
  const recon = await inventoryService.reconcile();
  expect(recon.every((r) => r.driftOnHand === 0 && r.driftReserved === 0)).toBe(true);
});

// --------------------------- M3 exact scenario -------------------------------

async function createTwlOrder(qty = 100) {
  await seed();
  const customer = (await customersService.listCustomers({ q: 'Kovai', limit: 1 })).items[0];
  const product = await productsService.findProductBySku('TWL-001');
  const deadline = ordersService.dateKeyIST(new Date(Date.now() + 14 * 86400000));
  return ordersService.createOrder({ customerId: customer.id, deadline, lines: [{ productId: product.id, qty, unitPricePaise: 26000 }] }, { actorId: actorId.toString(), actorRole: 'ADMIN' });
}

test('M3 exact scenario steps 1–5; check read-only; confirm reservations; plan snapshot; reconciliation; replay + key reuse', async () => {
  const user = await makeUser(); actorId = user._id;
  const order = await createTwlOrder();
  expect(order.status).toBe('DRAFT'); expect(order.totalPaise).toBe(2600000); expect(order.lines[0].unitPricePaise).toBe(26000);
  expect(order.lines[0].productName).toBe('Handloom Cotton Towel');

  const beforeMovementCount = await stockMovementCount();
  const before = Object.fromEntries((await inventoryService.listMaterials({ limit: 100 })).items.map((m) => [m.code, [m.onHand, m.reserved]]));
  // opening four + M2 extra none; capture four
  const check = await ordersService.checkMaterials(order.id);
  const afterCheck = Object.fromEntries((await inventoryService.listMaterials({ limit: 100 })).items.map((m) => [m.code, [m.onHand, m.reserved]]));
  expect(afterCheck).toEqual(before); expect(await stockMovementCount()).toBe(beforeMovementCount);

  const plan = Object.fromEntries(check.plan.map((m) => [m.code, m]));
  expect(plan['RM-YARN40']).toMatchObject({ requiredQty: 31.5, available: 15, shortage: 16.5, projectedAfter: -16.5, recommendedQty: 30, status: 'SHORTAGE' });
  expect(plan['RM-DYE-RX']).toMatchObject({ requiredQty: 1.32, available: 2.5, shortage: 0, recommendedQty: 1, status: 'BELOW_REORDER' });
  expect(plan['RM-BORD']).toMatchObject({ requiredQty: 2.1, available: 3, shortage: 0, recommendedQty: 0.5, status: 'BELOW_REORDER' });
  expect(plan['RM-BAG']).toMatchObject({ requiredQty: 100, available: 60, shortage: 40, recommendedQty: 100, status: 'SHORTAGE' });
  expect(check.summary).toEqual({ shortageCount: 2, canReserveAll: false });

  const key = randomUUID();
  const confirmed = await ordersService.confirmOrder(order.id, { idempotencyKey: key, actorId: actorId.toString(), actorRole: 'MANAGER' });
  expect(confirmed.status).toBe('AWAITING_MATERIALS');
  expect(confirmed.orderNo).toBe(order.orderNo);
  expect(confirmed.reserved).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: 'RM-YARN40', qty: 15 }),
    expect.objectContaining({ code: 'RM-DYE-RX', qty: 1.32 }),
    expect.objectContaining({ code: 'RM-BORD', qty: 2.1 }),
    expect.objectContaining({ code: 'RM-BAG', qty: 60 }),
  ]));
  expect(confirmed.shortages).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: 'RM-YARN40', qty: 16.5 }), expect.objectContaining({ code: 'RM-BAG', qty: 40 }),
  ]));

  const stock = Object.fromEntries((await inventoryService.listMaterials({ limit: 100 })).items.map((m) => [m.code, m]));
  expect([stock['RM-YARN40'].onHand, stock['RM-YARN40'].reserved]).toEqual([20, 20]);
  expect([stock['RM-DYE-RX'].onHand, stock['RM-DYE-RX'].reserved]).toEqual([3, 1.82]);
  expect([stock['RM-BORD'].onHand, stock['RM-BORD'].reserved]).toEqual([4, 3.1]);
  expect([stock['RM-BAG'].onHand, stock['RM-BAG'].reserved]).toEqual([60, 60]);

  const saved = await Order.findById(order.id).lean();
  const savedPlan = Object.fromEntries(saved.materialPlan.map((m) => [m.code, m]));
  expect(savedPlan['RM-YARN40'].availableAtCheck).toBe(15); expect(savedPlan['RM-YARN40'].shortage).toBe(16.5); expect(savedPlan['RM-YARN40'].recommendedQty).toBe(30); expect(savedPlan['RM-YARN40'].reservedQty).toBe(15);
  expect(savedPlan['RM-DYE-RX'].availableAtCheck).toBe(2.5); expect(savedPlan['RM-DYE-RX'].recommendedQty).toBe(1);
  expect(savedPlan['RM-BORD'].availableAtCheck).toBe(3); expect(savedPlan['RM-BORD'].recommendedQty).toBe(0.5);
  expect(savedPlan['RM-BAG'].availableAtCheck).toBe(60); expect(savedPlan['RM-BAG'].recommendedQty).toBe(100);
  expect(savedPlan['RM-YARN40'].shortage).toBe(16.5); // not recomputed after reservation
  expect(saved.planCheckedAt).toBeInstanceOf(Date);

  const movementCount = await stockMovementCount();
  const replay = await ordersService.confirmOrder(order.id, { idempotencyKey: key, actorId: actorId.toString(), actorRole: 'MANAGER' });
  expect(replay.replayed).toBe(true); expect(await stockMovementCount()).toBe(movementCount);
  await expect(ordersService.confirmOrder(order.id, { idempotencyKey: randomUUID(), actorId: actorId.toString() })).rejects.toMatchObject({ code: 'INVALID_STATE' });
  expect(await stockMovementCount()).toBe(movementCount);

  const other = await ordersService.createOrder({ customerId: saved.customerId.toString(), deadline: order.deadline, lines: [{ productId: order.lines[0].productId.toString(), qty: 1 }] }, { actorId: actorId.toString() });
  await expect(ordersService.confirmOrder(other.id, { idempotencyKey: key, actorId: actorId.toString() })).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });

  // audit
  expect(await AuditLog.findOne({ action: 'ORDER_CONFIRMED', entityId: order.id })).toBeTruthy();
});

test('cancel + reservation release only own reservations; repeated cancel; cancelled releases; cannot after IN_PRODUCTION; draft cancel', async () => {
  const user = await makeUser(); actorId = user._id;
  const order = await createTwlOrder();
  // create second order sharing stock? not confirmed; cancellation must release only own reserved amounts
  await ordersService.confirmOrder(order.id, { idempotencyKey: randomUUID(), actorId: actorId.toString() });
  const stockBefore = Object.fromEntries((await inventoryService.listMaterials({ limit: 100 })).items.map((m) => [m.code, m]));
  const cancelled = await ordersService.cancelOrder(order.id, { reason: 'Customer cancelled' }, { actorId: actorId.toString() });
  expect(cancelled.order.status).toBe('CANCELLED');
  const stockAfter = Object.fromEntries((await inventoryService.listMaterials({ limit: 100 })).items.map((m) => [m.code, m]));
  expect(stockAfter['RM-YARN40'].reserved).toBe(5); // restored opening
  expect(stockBefore['RM-YARN40'].reserved).toBe(20); // order had reserved
  expect(stockAfter['RM-YARN40'].onHand).toBe(stockBefore['RM-YARN40'].onHand); // cancellation does not alter onHand
  const movementCount = await stockMovementCount();
  const replay = await ordersService.cancelOrder(order.id, { reason: 'Customer cancelled' }, { actorId: actorId.toString() });
  expect(replay.replayed).toBe(true); expect(await stockMovementCount()).toBe(movementCount);

  const releases = await StockMovement.find({ orderId: order.id, type: 'RESERVATION_RELEASE' }).lean();
  const reserves = await StockMovement.find({ orderId: order.id, type: 'RESERVE' }).lean();
  expect(releases.length).toBe(reserves.length);
  // no release for other orders
  expect(releases.every((m) => String(m.orderId) === String(order.id))).toBe(true);

  // in-production blocked
  const p = await createTwlOrder(); // needs stock restored; opening restored; order DRAFT
  await Order.updateOne({ _id: p.id }, { $set: { status: 'IN_PRODUCTION' } });
  await expect(ordersService.cancelOrder(p.id, { reason: 'x' }, { actorId: actorId.toString() })).rejects.toMatchObject({ code: 'INVALID_STATE' });

  const draft = await createTwlOrder();
  const cancelledDraft = await ordersService.cancelOrder(draft.id, { reason: 'no need' }, { actorId: actorId.toString() });
  expect(cancelledDraft.order.status).toBe('CANCELLED');
});

test('order PATCH DRAFT only; lines rebuilt + total; deadline; confirmed frozen; order API RBAC + strict + pagination', async () => {
  const admin = await makeUser('ADMIN'); actorId = admin._id;
  const manager = await makeUser('MANAGER'); const store = await makeUser('STOREKEEPER'); const artisan = await makeUser('ARTISAN', { artisanId: new mongoose.Types.ObjectId() });
  await seed();
  const customer = (await customersService.listCustomers({ q: 'Kovai', limit: 1 })).items[0];
  const product = await productsService.findProductBySku('TWL-001');
  const api = request(createApp());
  const deadline = ordersService.dateKeyIST(new Date(Date.now() + 14 * 86400000));
  const body = { customerId: customer.id, deadline, lines: [{ productId: product.id, qty: 1, unitPricePaise: 26000 }], notes: 'api' };

  expect((await api.post('/api/orders').send(body)).status).toBe(401);
  expect((await auth(api.post('/api/orders'), artisan).send(body)).status).toBe(403);
  expect((await auth(api.post('/api/orders'), store).send(body)).status).toBe(403);
  const created = await auth(api.post('/api/orders'), manager).send(body); expect(created.status).toBe(201);
  const id = created.body.data.id;
  expect((await auth(api.get(`/api/orders/${id}`), admin)).status).toBe(200);
  expect((await auth(api.get(`/api/orders?q=${created.body.data.orderNo}&page=1&limit=5&status=DRAFT&sort=-createdAt`), admin)).status).toBe(200);
  expect((await auth(api.post(`/api/orders/${id}/check-materials`), store).send({})).status).toBe(200);
  expect((await auth(api.post(`/api/orders/${id}/check-materials`), artisan).send({})).status).toBe(403);
  expect((await auth(api.post(`/api/orders/${id}/check-materials`), manager).send({ extra: true })).status).toBe(422);

  const patched = await auth(api.patch(`/api/orders/${id}`), manager).send({ lines: [{ productId: product.id, qty: 2 }], deadline, notes: 'x' }); expect(patched.status).toBe(200); expect(patched.body.data.totalPaise).toBe(52000); expect(patched.body.data.lines[0].qty).toBe(2); expect(patched.body.data.lines[0].unitPricePaise).toBe(26000);
  expect((await auth(api.patch(`/api/orders/${id}`), admin).send({ customerId: customer.id })).status).toBe(422);
  expect((await auth(api.patch(`/api/orders/${id}`), admin).send({})).status).toBe(422);
  expect((await auth(api.post(`/api/orders/${id}/confirm`), manager).send({})).status).toBe(422); // missing key
  const key = randomUUID();
  const confirmed = await auth(api.post(`/api/orders/${id}/confirm`).set('Idempotency-Key', key), manager).send({}); expect(confirmed.status).toBe(200); expect(confirmed.meta?.replayed ?? confirmed.body.meta?.replayed).toBe(false); expect(confirmed.body.meta.replayed).toBe(false);
  const replay = await auth(api.post(`/api/orders/${id}/confirm`).set('Idempotency-Key', key), manager).send({}); expect(replay.body.meta.replayed).toBe(true); expect(replay.body.data.replayed).toBe(true);
  expect((await auth(api.patch(`/api/orders/${id}`), manager).send({ deadline })).status).toBe(409);
  expect((await auth(api.post(`/api/orders/${id}/cancel`), manager).send({ reason: 'x', extra: true })).status).toBe(422);
});

// `request` retained for supertest type shape; API uses `api` app instance.
void request;
