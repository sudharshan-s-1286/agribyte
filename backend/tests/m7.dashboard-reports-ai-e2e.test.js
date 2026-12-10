/**
 * M7 Dashboard, Three MVP Reports, Deterministic Assistant, and Full 19-Step
 * End-to-End Manufacturing Workflow (Order -> PO -> Batch -> QC -> Wages ->
 * Payments -> Delivery -> Dashboard/Reports/Assistant + Zero Stock Drift).
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { startMemoryDatabase, stopMemoryDatabase, clearDatabase } from './helpers/db.js';
import { db } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { User } from '../src/modules/auth/user.model.js';
import { seedMasterData } from '../src/seed/seedMasterData.js';
import { seedOpeningInventory } from '../src/seed/seedOpeningInventory.js';
import { Customer } from '../src/modules/masterdata/customer.model.js';
import { Product } from '../src/modules/masterdata/product.model.js';
import { Supplier } from '../src/modules/masterdata/supplier.model.js';
import { RawMaterial } from '../src/modules/inventory/rawMaterial.model.js';
import { dateKeyIST } from '../src/modules/orders/orders.service.js';
import { invalidateDashboardCache } from '../src/modules/dashboard/dashboard.service.js';

let app;
beforeAll(async () => {
  await startMemoryDatabase();
  app = createApp();
});
afterAll(async () => {
  await stopMemoryDatabase();
});
afterEach(async () => {
  await clearDatabase();
  invalidateDashboardCache();
  db.transactionsSupported = true;
});

async function makeUser(role, extra = {}) {
  const n = randomUUID().slice(0, 8);
  return User.create({
    name: `${role} ${n}`,
    email: `${role.toLowerCase()}.${n}@erp.demo`,
    passwordHash: 'x',
    role,
    status: 'ACTIVE',
    ...extra,
  });
}
function auth(req, user) {
  const token = jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' });
  return req.set('Authorization', `Bearer ${token}`);
}
function day(offset = 0) {
  return dateKeyIST(new Date(Date.now() + offset * 86400000));
}

test('M7 empty DB dashboard + assistant RBAC + restricted tool protection', async () => {
  const api = request(app);
  const admin = await makeUser('ADMIN');
  const storekeeper = await makeUser('STOREKEEPER');
  const artisan = await makeUser('ARTISAN', { artisanId: '000000000000000000000001' });

  const emptyDash = await auth(api.get('/api/dashboard/summary'), admin);
  expect(emptyDash.status).toBe(200);
  expect(emptyDash.body.data.orders.total).toBe(0);
  expect(emptyDash.body.data.pendingWagesPaise).toBe(0);

  // Storekeeper dashboard does not expose pendingWagesPaise
  const stoDash = await auth(api.get('/api/dashboard/summary'), storekeeper);
  expect(stoDash.status).toBe(200);
  expect(stoDash.body.data.pendingWagesPaise).toBeUndefined();
  expect((await auth(api.get('/api/dashboard/activity'), storekeeper)).status).toBe(403);

  // Assistant RBAC: ARTISAN denied; STOREKEEPER cannot ask about pending wages
  expect((await auth(api.get('/api/ai/tools'), artisan)).status).toBe(403);
  expect((await auth(api.post('/api/ai/ask'), artisan).send({ question: 'status' })).status).toBe(403);
  expect((await auth(api.post('/api/ai/ask'), storekeeper).send({ question: 'How much wages are pending?' })).status).toBe(403);

  // Unmatched question returns helpful non-generative response
  const unmatched = await auth(api.post('/api/ai/ask'), admin).send({ question: 'Tell me a joke' });
  expect(unmatched.status).toBe(200);
  expect(unmatched.body.data.isGenerative).toBe(false);
  expect(unmatched.body.data.source).toBe('node-template');
  expect(unmatched.body.data.toolsUsed).toEqual([]);
});

test('Full 19-step E2E via HTTP API: Order -> PO -> Batch -> QC -> Reinspection -> ₹7,000 Wages -> 5 Payments -> Deliver -> Dashboard/Reports/Assistant + 0 Drift', async () => {
  const api = request(app);
  const admin = await makeUser('ADMIN');
  const manager = await makeUser('MANAGER');
  const storekeeper = await makeUser('STOREKEEPER');
  const supervisor = await makeUser('SUPERVISOR');
  const inspector = await makeUser('INSPECTOR');
  const accountant = await makeUser('ACCOUNTANT');

  // 1. Master data + opening stock
  await seedMasterData();
  await seedOpeningInventory();
  const [customer, product, supplier, materials] = await Promise.all([
    Customer.findOne({ customerNo: 'CUST-001' }).lean(),
    Product.findOne({ sku: 'TWL-001' }).lean(),
    Supplier.findOne({ supplierNo: 'SUP-001' }).lean(),
    RawMaterial.find().lean(),
  ]);
  const byCode = Object.fromEntries(materials.map((m) => [m.code, m]));

  // 2. BOM calculation
  const bomCalc = await auth(api.get(`/api/products/${product._id}/bom/calculate?qty=100`), manager);
  expect(bomCalc.status).toBe(200);

  // 3. Create order
  const ordRes = await auth(api.post('/api/orders'), manager).send({
    customerId: String(customer._id),
    deadline: day(14),
    lines: [{ productId: String(product._id), qty: 100 }],
  });
  expect(ordRes.status).toBe(201);
  const orderId = ordRes.body.data.id;
  const orderNo = ordRes.body.data.orderNo;

  // 4. Check materials (read-only)
  const checkRes = await auth(api.post(`/api/orders/${orderId}/check-materials`), manager).send({});
  expect(checkRes.status).toBe(200);
  expect(checkRes.body.data.summary.shortageCount).toBe(2);

  // 5. Confirm order -> AWAITING_MATERIALS
  const confirmRes = await auth(api.post(`/api/orders/${orderId}/confirm`).set('Idempotency-Key', randomUUID()), manager).send({});
  expect(confirmRes.status).toBe(200);
  expect(confirmRes.body.data.order.status).toBe('AWAITING_MATERIALS');

  // 6. AI recommendation
  const recRes = await auth(api.post('/api/ai/inventory-recommendation'), manager).send({ orderId });
  expect(recRes.status).toBe(200);
  expect(recRes.body.data.source).toBe('node-fallback');

  // 7. Create PO
  const poRes = await auth(api.post('/api/purchase-orders'), manager).send({
    supplierId: String(supplier._id),
    orderId,
    expectedDate: day(2),
    lines: [
      { materialId: String(byCode['RM-YARN40']._id), qty: 30, unitCostPaise: 25000 },
      { materialId: String(byCode['RM-DYE-RX']._id), qty: 1, unitCostPaise: 90000 },
      { materialId: String(byCode['RM-BORD']._id), qty: 0.5, unitCostPaise: 40000 },
      { materialId: String(byCode['RM-BAG']._id), qty: 100, unitCostPaise: 500 },
    ],
  });
  expect(poRes.status).toBe(201);
  const poId = poRes.body.data.id;

  // 8. Receive PO -> auto-reserve -> READY_FOR_PRODUCTION
  const rcvRes = await auth(api.post(`/api/purchase-orders/${poId}/receive`).set('Idempotency-Key', randomUUID()), storekeeper).send({ supplierInvoiceNo: 'INV-E2E' });
  expect(rcvRes.status).toBe(200);
  expect(rcvRes.body.data.orderStatus).toBe('READY_FOR_PRODUCTION');

  // 9. Create batch + issue materials
  const batchRes = await auth(api.post('/api/batches'), manager).send({
    orderId,
    lineNo: 1,
    plannedQty: 100,
    plannedStart: day(0),
    supervisorId: String(supervisor._id),
  });
  expect(batchRes.status).toBe(201);
  const batchId = batchRes.body.data.id;
  const batchNo = batchRes.body.data.batchNo;
  expect(batchRes.body.data.routing.map((r) => r.taskCode)).toEqual(['WEAVING', 'DYEING', 'FINISHING']);

  const issueRes = await auth(api.post(`/api/batches/${batchId}/issue-materials`).set('Idempotency-Key', randomUUID()), storekeeper).send({});
  expect(issueRes.status).toBe(200);
  expect(issueRes.body.data.batch.status).toBe('MATERIAL_ISSUED');
  expect(issueRes.body.data.order.status).toBe('IN_PRODUCTION');

  // 10. Create 5 demo artisans + assignments + attendance
  const artisanSpecs = [
    { name: 'Meena', phone: '9000030001', skills: ['WEAVING'], task: 'WEAVING', qty: 40 },
    { name: 'Lakshmi', phone: '9000030002', skills: ['WEAVING'], task: 'WEAVING', qty: 30 },
    { name: 'Selvi', phone: '9000030003', skills: ['WEAVING'], task: 'WEAVING', qty: 30 },
    { name: 'Murugan', phone: '9000030004', skills: ['DYEING'], task: 'DYEING', qty: 100 },
    { name: 'Kavitha', phone: '9000030005', skills: ['FINISHING'], task: 'FINISHING', qty: 100 },
  ];
  const artisans = [];
  for (const spec of artisanSpecs) {
    const aRes = await auth(api.post('/api/artisans'), manager).send({ name: spec.name, phone: spec.phone, skills: spec.skills });
    expect(aRes.status).toBe(201);
    const asgRes = await auth(api.post(`/api/batches/${batchId}/assignments`), supervisor).send({
      artisanId: aRes.body.data.id,
      taskCode: spec.task,
      assignedQty: spec.qty,
    });
    expect(asgRes.status).toBe(201);
    artisans.push({ ...spec, id: aRes.body.data.id, assignmentId: asgRes.body.data.id });
  }

  const workDate = day(0);
  const attRes = await auth(api.post('/api/attendance/bulk'), supervisor).send({
    dateKey: workDate,
    batchId,
    records: artisans.map((a) => ({ artisanId: a.id, status: 'PRESENT' })),
  });
  expect(attRes.status).toBe(201);

  // 11. Submit & verify 5 production entries -> PENDING_QC + QUALITY_CHECK
  const entryIds = {};
  for (const a of artisans) {
    const eRes = await auth(api.post('/api/production-entries'), supervisor).send({
      assignmentId: a.assignmentId,
      artisanId: a.id,
      qty: a.qty,
      workDate,
    });
    expect(eRes.status).toBe(201);
    entryIds[a.name] = eRes.body.data.id;
    const vRes = await auth(api.post(`/api/production-entries/${eRes.body.data.id}/verify`), supervisor).send({});
    expect(vRes.status).toBe(200);
  }
  expect((await auth(api.get(`/api/batches/${batchId}`), manager)).body.data.status).toBe('PENDING_QC');
  expect((await auth(api.get(`/api/orders/${orderId}`), manager)).body.data.status).toBe('QUALITY_CHECK');

  // Seed wage rates
  await auth(api.post('/api/wage-rates'), accountant).send({ productId: String(product._id), taskCode: 'WEAVING', ratePaise: 5500, effectiveFromKey: '2026-01-01' });
  await auth(api.post('/api/wage-rates'), accountant).send({ productId: String(product._id), taskCode: 'DYEING', ratePaise: 800, effectiveFromKey: '2026-01-01' });
  await auth(api.post('/api/wage-rates'), accountant).send({ productId: String(product._id), taskCode: 'FINISHING', ratePaise: 700, effectiveFromKey: '2026-01-01' });

  // 12. Initial quality inspection (98 accepted, 2 REWORK tagged to Meena)
  const qi1Res = await auth(api.post(`/api/batches/${batchId}/inspections`).set('Idempotency-Key', randomUUID()), inspector).send({
    type: 'INITIAL',
    inspectedQty: 100,
    acceptedQty: 98,
    defects: [{ category: 'COLOUR_BLEED', qty: 2, disposition: 'REWORK', productionEntryId: entryIds.Meena }],
  });
  expect(qi1Res.status).toBe(201);
  expect(qi1Res.body.data.batch.status).toBe('REWORK');

  // 13. Wage preview ₹6,890 + first run
  const prev1 = await auth(api.get(`/api/wages/preview?from=${workDate}&to=${workDate}`), accountant);
  expect(prev1.body.data.totalPaise).toBe(689000);
  const run1 = await auth(api.post('/api/wages/run'), accountant).send({ from: workDate, to: workDate });
  expect(run1.status).toBe(201);
  expect(run1.body.data.totalPaise).toBe(689000);

  // 14. Reinspection (2 accepted -> QC_PASSED + READY_FOR_DELIVERY)
  const qi2Res = await auth(api.post(`/api/batches/${batchId}/inspections`).set('Idempotency-Key', randomUUID()), inspector).send({
    type: 'REINSPECTION',
    inspectedQty: 2,
    acceptedQty: 2,
    reinspectionItems: [{ productionEntryId: entryIds.Meena, acceptedQty: 2, scrapQty: 0 }],
  });
  expect(qi2Res.status).toBe(201);
  expect(qi2Res.body.data.batch.status).toBe('QC_PASSED');
  expect(qi2Res.body.data.order.status).toBe('READY_FOR_DELIVERY');

  // 15. Second wage run -> ₹110 slice -> ₹7,000 total
  const run2 = await auth(api.post('/api/wages/run'), accountant).send({ from: workDate, to: workDate });
  expect(run2.status).toBe(201);
  expect(run2.body.data.totalPaise).toBe(11000);

  // 16 & 17. Record 5 payments + replay + duplicate protection
  const allWages = (await auth(api.get('/api/wages?limit=50'), accountant)).body.data;
  expect(allWages.reduce((s, w) => s + w.amountPaise, 0)).toBe(700000);
  for (const a of artisans) {
    const ids = allWages.filter((w) => w.artisanId === a.id).map((w) => w.id);
    const payKey = randomUUID();
    const payRes = await auth(api.post('/api/payments').set('Idempotency-Key', payKey), accountant).send({
      artisanId: a.id,
      wageEntryIds: ids,
      method: 'CASH',
    });
    expect(payRes.status).toBe(201);
    const replayRes = await auth(api.post('/api/payments').set('Idempotency-Key', payKey), accountant).send({
      artisanId: a.id,
      wageEntryIds: ids,
      method: 'CASH',
    });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.meta.replayed).toBe(true);
    const dupRes = await auth(api.post('/api/payments').set('Idempotency-Key', randomUUID()), accountant).send({
      artisanId: a.id,
      wageEntryIds: ids,
      method: 'CASH',
    });
    expect(dupRes.status).toBe(409);
  }

  // 18. Deliver order -> COMPLETED
  const delRes = await auth(api.post(`/api/orders/${orderId}/deliver`), manager).send({ note: 'Delivered in full' });
  expect(delRes.status).toBe(200);
  expect((delRes.body.data.order ?? delRes.body.data).status).toBe('COMPLETED');

  // 19. Dashboard, 3 MVP Reports, Assistant, and Inventory Reconciliation
  invalidateDashboardCache();
  const dash = await auth(api.get('/api/dashboard/summary'), manager);
  expect(dash.status).toBe(200);
  expect(dash.body.data.orders.completed).toBe(1);
  expect(dash.body.data.pendingWagesPaise).toBe(0);
  expect(dash.body.data.defects.rejected).toBe(2);

  const act = await auth(api.get('/api/dashboard/activity'), manager);
  expect(act.status).toBe(200);
  expect(act.body.data.length).toBeGreaterThan(0);

  const repInv = await auth(api.get('/api/reports/inventory-status'), storekeeper);
  expect(repInv.status).toBe(200);
  expect(repInv.body.data.items).toHaveLength(4);

  const repProd = await auth(api.get('/api/reports/production-summary'), supervisor);
  expect(repProd.status).toBe(200);
  expect(repProd.body.data.items[0].batchNo).toBe(batchNo);

  const repWages = await auth(api.get('/api/reports/wage-payment-statement'), accountant);
  expect(repWages.status).toBe(200);
  expect(repWages.body.data.summary.totalPaise).toBe(700000);
  expect(repWages.body.data.summary.paidPaise).toBe(700000);
  expect(repWages.body.data.summary.pendingPaise).toBe(0);

  const askOrder = await auth(api.post('/api/ai/ask'), manager).send({ question: `What is the status of ${orderNo}?` });
  expect(askOrder.status).toBe(200);
  expect(askOrder.body.data.isGenerative).toBe(false);
  expect(askOrder.body.data.source).toBe('node-template');
  expect(askOrder.body.data.answer).toContain('COMPLETED');

  const askBatch = await auth(api.post('/api/ai/ask'), supervisor).send({ question: `What is the progress of ${batchNo}?` });
  expect(askBatch.status).toBe(200);
  expect(askBatch.body.data.answer).toContain('QC_PASSED');

  const rec = await auth(api.get('/api/inventory/reconcile'), manager);
  expect(rec.status).toBe(200);
  expect(rec.body.data.every((r) => r.inSync)).toBe(true);
});
