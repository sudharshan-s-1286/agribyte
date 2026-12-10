/**
 * M5 production + workforce: batch creation, one-time material issue, artisan
 * roster, assignments with skill/qty caps, attendance bulk upsert, production
 * entries (attendance rule, caps), verification/bulk/reject, progress, status
 * transitions, concurrency, and artisan self-scoping.
 */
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
import { PurchaseOrder } from '../src/modules/procurement/purchaseOrder.model.js';
import { ProductionBatch } from '../src/modules/production/productionBatch.model.js';
import { ProductionEntry } from '../src/modules/production/productionEntry.model.js';
import { WorkAssignment } from '../src/modules/production/workAssignment.model.js';
import { AttendanceRecord } from '../src/modules/workforce/attendanceRecord.model.js';
import * as inventoryService from '../src/modules/inventory/inventory.service.js';
import * as ordersService from '../src/modules/orders/orders.service.js';
import * as productsService from '../src/modules/masterdata/products.service.js';
import * as customersService from '../src/modules/masterdata/customers.service.js';
import * as suppliersService from '../src/modules/masterdata/suppliers.service.js';
import * as purchaseOrdersService from '../src/modules/procurement/purchaseOrders.service.js';
import * as batchesService from '../src/modules/production/batches.service.js';
import * as artisansService from '../src/modules/artisans/artisans.service.js';
import * as attendanceService from '../src/modules/workforce/attendance.service.js';
import * as entriesService from '../src/modules/production/productionEntries.service.js';
import { seedOpeningInventory } from '../src/seed/seedOpeningInventory.js';
import { db } from '../src/config/db.js';
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase, TEST_PASSWORD } from './helpers/db.js';

let dbReady = false;
let seq = 0;

beforeAll(async () => { await startMemoryDatabase(); dbReady = true; });
afterAll(async () => { await stopMemoryDatabase(); });
beforeEach(async () => { if (dbReady) await clearDatabase(); db.transactionsSupported = false; });

async function makeUser(role = 'ADMIN', overrides = {}) {
  seq += 1;
  return User.create({ name: `M5 ${role}`, email: `m5-${seq}-${randomBytes(3).toString('hex')}@erp.demo`, passwordHash: await hashPassword(TEST_PASSWORD), role, status: 'ACTIVE', ...overrides });
}
function tokenFor(user) { return jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' }); }
function auth(req, user) { return req.set('Authorization', `Bearer ${tokenFor(user)}`); }
function day(offset) { return ordersService.dateKeyIST(new Date(Date.now() - offset * 86400000)); }

async function stockByCode() {
  const items = (await inventoryService.listMaterials({ limit: 100 })).items;
  return Object.fromEntries(items.map((m) => [m.code, m]));
}

async function readyOrder() {
  await seedOpeningInventory({ actorId: '000000000000000000000000', actorRole: 'ADMIN' });
  const customer = (await customersService.listCustomers({ q: 'Kovai', limit: 1 })).items[0];
  const product = await productsService.findProductBySku('TWL-001');
  const deadline = ordersService.dateKeyIST(new Date(Date.now() + 14 * 86400000));
  const order = await ordersService.createOrder({ customerId: customer.id, deadline, lines: [{ productId: product.id, qty: 100, unitPricePaise: 26000 }] }, { actorId: '000000000000000000000000', actorRole: 'ADMIN' });
  await ordersService.confirmOrder(order.id, { idempotencyKey: randomUUID(), actorId: '000000000000000000000000', actorRole: 'ADMIN' });
  const supplier = (await suppliersService.listSuppliers({ limit: 1 })).items[0];
  const stock = await stockByCode();
  const ids = Object.fromEntries(Object.entries(stock).map(([code, m]) => [code, m.id]));
  const po = await purchaseOrdersService.createPurchaseOrder({
    supplierId: supplier.id,
    orderId: order.id,
    expectedDate: ordersService.dateKeyIST(new Date(Date.now() + 7 * 86400000)),
    lines: [
      { materialId: ids['RM-YARN40'], qty: 30, unitCostPaise: 32000 },
      { materialId: ids['RM-DYE-RX'], qty: 1, unitCostPaise: 60000 },
      { materialId: ids['RM-BORD'], qty: 0.5, unitCostPaise: 40000 },
      { materialId: ids['RM-BAG'], qty: 100, unitCostPaise: 300 },
    ],
  }, { actorId: '000000000000000000000000', actorRole: 'ADMIN' });
  await purchaseOrdersService.receivePurchaseOrder(po.id, {}, { idempotencyKey: randomUUID(), actorId: '000000000000000000000000' });
  return { order: await ordersService.getOrder(order.id), po };
}

async function roster() {
  const meena = await artisansService.createArtisan({ name: 'Meena', nameTa: 'மீனா', phone: '9000030001', village: 'Kovai', skills: ['WEAVING'] });
  const lakshmi = await artisansService.createArtisan({ name: 'Lakshmi', phone: '9000030002', village: 'Kovai', skills: ['WEAVING'] });
  const selvi = await artisansService.createArtisan({ name: 'Selvi', phone: '9000030003', village: 'Kovai', skills: ['WEAVING'] });
  const murugan = await artisansService.createArtisan({ name: 'Murugan', phone: '9000030004', village: 'Kovai', skills: ['DYEING'] });
  const kavitha = await artisansService.createArtisan({ name: 'Kavitha', phone: '9000030005', village: 'Kovai', skills: ['FINISHING'] });
  return { meena, lakshmi, selvi, murugan, kavitha };
}

async function batchFor(order, supervisor) {
  return batchesService.createBatch({ orderId: order.id, lineNo: 1, plannedQty: 100, plannedStart: day(0), supervisorId: String(supervisor._id) }, { actorId: String(supervisor._id), actorRole: 'SUPERVISOR' });
}

// ------------------------------ exact scenario ------------------------------

test.each([true, false])('M5 exact flow: batch → issue → assignments → attendance → entries → verify → PENDING_QC + QUALITY_CHECK [transactionsSupported=%s]', async (transactionsSupported) => {
  db.transactionsSupported = transactionsSupported;
  const admin = await makeUser('ADMIN');
  const supervisor = await makeUser('SUPERVISOR');
  const { order } = await readyOrder();
  expect(order.status).toBe('READY_FOR_PRODUCTION');
  const batch = await batchFor(order, supervisor);
  expect(batch.status).toBe('PLANNED');
  expect(batch.batchNo).toMatch(/^BATCH-\d{4}$/);

  const artisans = await roster();
  const actor = { actorId: String(supervisor._id), actorRole: 'SUPERVISOR' };
  const issueKey = randomUUID();
  const issued = await batchesService.issueMaterials(batch.id, { idempotencyKey: issueKey, ...actor });
  expect(issued.batch.status).toBe('MATERIAL_ISSUED');
  expect(issued.order.status).toBe('IN_PRODUCTION');
  expect(Object.fromEntries(issued.issued.map((i) => [i.code, i.qty]))).toEqual({ 'RM-YARN40': 31.5, 'RM-DYE-RX': 1.32, 'RM-BORD': 2.1, 'RM-BAG': 100 });
  const stock = await stockByCode();
  expect([stock['RM-YARN40'].onHand, stock['RM-YARN40'].reserved]).toEqual([18.5, 5]);
  expect([stock['RM-DYE-RX'].onHand, stock['RM-DYE-RX'].reserved]).toEqual([2.68, 0.5]);
  expect([stock['RM-BORD'].onHand, stock['RM-BORD'].reserved]).toEqual([2.4, 1]);
  expect([stock['RM-BAG'].onHand, stock['RM-BAG'].reserved]).toEqual([60, 0]);
  expect((await inventoryService.reconcile()).every((r) => r.inSync)).toBe(true);
  const replay = await batchesService.issueMaterials(batch.id, { idempotencyKey: issueKey, ...actor });
  expect(replay.replayed).toBe(true);
  expect((await stockByCode())['RM-YARN40'].onHand).toBe(18.5);
  await expect(batchesService.issueMaterials(batch.id, { idempotencyKey: randomUUID(), ...actor })).rejects.toMatchObject({ code: 'INVALID_STATE' });

  const aMeena = await batchesService.createAssignment(batch.id, { artisanId: artisans.meena.id, taskCode: 'WEAVING', assignedQty: 40 }, actor);
  const aLakshmi = await batchesService.createAssignment(batch.id, { artisanId: artisans.lakshmi.id, taskCode: 'WEAVING', assignedQty: 30 }, actor);
  const aSelvi = await batchesService.createAssignment(batch.id, { artisanId: artisans.selvi.id, taskCode: 'WEAVING', assignedQty: 30 }, actor);
  expect((await batchesService.getBatch(batch.id)).status).toBe('IN_PROGRESS');
  const aMurugan = await batchesService.createAssignment(batch.id, { artisanId: artisans.murugan.id, taskCode: 'DYEING', assignedQty: 100 }, actor);
  const aKavitha = await batchesService.createAssignment(batch.id, { artisanId: artisans.kavitha.id, taskCode: 'FINISHING', assignedQty: 100 }, actor);
  expect(await WorkAssignment.countDocuments({ batchId: batch.id })).toBe(5);

  // Attendance: three days, blueprint pattern shifted to today and prior days.
  const present = (artisanIds) => artisanIds.map((a) => ({ artisanId: a.id, status: 'PRESENT' }));
  await attendanceService.markAttendanceBulk({ dateKey: day(2), records: [...present([artisans.meena, artisans.lakshmi, artisans.selvi, artisans.murugan]), { artisanId: artisans.kavitha.id, status: 'ABSENT' }] }, actor);
  await attendanceService.markAttendanceBulk({ dateKey: day(1), records: present([artisans.meena, artisans.lakshmi, artisans.selvi, artisans.murugan, artisans.kavitha]) }, actor);
  await attendanceService.markAttendanceBulk({ dateKey: day(0), records: [{ artisanId: artisans.meena.id, status: 'PRESENT' }, { artisanId: artisans.lakshmi.id, status: 'HALF_DAY' }, { artisanId: artisans.selvi.id, status: 'PRESENT' }, { artisanId: artisans.murugan.id, status: 'ABSENT' }, { artisanId: artisans.kavitha.id, status: 'PRESENT' }] }, actor);
  expect(await AttendanceRecord.countDocuments({})).toBe(15);

  const w1 = await entriesService.createEntry({ assignmentId: aLakshmi.id, qty: 30, workDate: day(1), artisanId: artisans.lakshmi.id }, actor);
  const w2 = await entriesService.createEntry({ assignmentId: aSelvi.id, qty: 30, workDate: day(1), artisanId: artisans.selvi.id }, actor);
  const d1 = await entriesService.createEntry({ assignmentId: aMurugan.id, qty: 100, workDate: day(1), artisanId: artisans.murugan.id }, actor);
  const f1 = await entriesService.createEntry({ assignmentId: aKavitha.id, qty: 100, workDate: day(0), artisanId: artisans.kavitha.id }, actor);
  expect([w1.entryNo, w2.entryNo, d1.entryNo, f1.entryNo]).toEqual(['E-W1', 'E-W2', 'E-D1', 'E-F1']);

  // Artisan self-service: token identity wins over a spoofed artisanId.
  const meenaUser = await makeUser('ARTISAN', { artisanId: artisans.meena.id });
  const api = request(createApp());
  const w3Response = await auth(api.post('/api/production-entries'), meenaUser).send({ assignmentId: aMeena.id, qty: 40, workDate: day(0), artisanId: artisans.lakshmi.id });
  expect(w3Response.status).toBe(201);
  expect(w3Response.body.data.entryNo).toBe('E-W3');
  expect(w3Response.body.data.artisanId).toBe(artisans.meena.id);
  expect(w3Response.body.data.qty).toBe(40);
  expect((await auth(api.get('/api/me/assignments'), meenaUser)).body.data.map((a) => a.taskCode)).toEqual(['WEAVING']);
  expect((await auth(api.get('/api/me/entries'), meenaUser)).body.data.map((e) => e.entryNo)).toEqual(['E-W3']);
  expect((await auth(api.get('/api/me/attendance'), meenaUser)).body.data).toHaveLength(3);

  const verified = [];
  for (const entry of [w1, w2, { id: w3Response.body.data.id }, d1, f1]) verified.push(await entriesService.verifyEntry(entry.id, {}, actor));
  expect(verified.slice(0, 4).every((v) => v.batch.status === 'IN_PROGRESS')).toBe(true);
  expect(verified[4]).toMatchObject({ entryNo: 'E-F1', status: 'VERIFIED', verifiedQty: 100, orderStatus: 'QUALITY_CHECK' });
  expect(verified[4].batch).toMatchObject({ status: 'PENDING_QC', verifiedByTask: { WEAVING: 100, DYEING: 100, FINISHING: 100 } });

  const finalBatch = await batchesService.getBatch(batch.id);
  expect(finalBatch.status).toBe('PENDING_QC');
  expect(finalBatch.progress.verifiedByTask).toEqual({ WEAVING: 100, DYEING: 100, FINISHING: 100 });
  const finalOrder = await ordersService.getOrder(order.id);
  expect(finalOrder.status).toBe('QUALITY_CHECK');
  expect(finalOrder.materialPlan.find((m) => m.code === 'RM-YARN40').issuedQty).toBe(31.5);
  expect(await AuditLog.findOne({ action: 'BATCH_CREATED', entityId: batch.id })).toBeTruthy();
  expect(await AuditLog.findOne({ action: 'BATCH_MATERIALS_ISSUED', entityId: batch.id })).toBeTruthy();
  expect(await AuditLog.findOne({ action: 'ORDER_MATERIALS_ISSUED', entityId: order.id })).toBeTruthy();
  expect(await AuditLog.findOne({ action: 'ENTRY_VERIFIED' })).toBeTruthy();
  const meenaRepeat = await entriesService.verifyEntry(w3Response.body.data.id, {}, actor);
  expect(meenaRepeat.replayed).toBe(true);
  void admin;
});

// ----------------------------- rules + concurrency ---------------------------

test('batch, assignment, attendance, and entry rules reject invalid states; reject + bulk verify report partial success', async () => {
  const supervisor = await makeUser('SUPERVISOR');
  const otherSupervisor = await makeUser('SUPERVISOR');
  const { order } = await readyOrder();
  const actor = { actorId: String(supervisor._id), actorRole: 'SUPERVISOR' };
  await expect(batchesService.createBatch({ orderId: order.id, lineNo: 1, plannedQty: 101, plannedStart: day(0) }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(batchesService.createBatch({ orderId: order.id, lineNo: 2, plannedQty: 1, plannedStart: day(0) }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  const artisanUser = await makeUser('ARTISAN', { artisanId: new mongoose.Types.ObjectId() });
  await expect(batchesService.createBatch({ orderId: order.id, lineNo: 1, plannedQty: 100, plannedStart: day(0), supervisorId: String(artisanUser._id) }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

  const batch = await batchFor(order, supervisor);
  await batchesService.issueMaterials(batch.id, { idempotencyKey: randomUUID(), ...actor });
  await expect(batchesService.createAssignment(batch.id, { artisanId: new mongoose.Types.ObjectId().toString(), taskCode: 'WEAVING', assignedQty: 1 }, actor)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const artists = await roster();
  await expect(batchesService.createAssignment(batch.id, { artisanId: artists.murugan.id, taskCode: 'WEAVING', assignedQty: 1 }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(batchesService.createAssignment(batch.id, { artisanId: artists.meena.id, taskCode: 'SANDING', assignedQty: 1 }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  const assignment = await batchesService.createAssignment(batch.id, { artisanId: artists.meena.id, taskCode: 'WEAVING', assignedQty: 40 }, actor);
  await expect(batchesService.createAssignment(batch.id, { artisanId: artists.meena.id, taskCode: 'WEAVING', assignedQty: 1 }, actor)).rejects.toMatchObject({ code: 'DUPLICATE' });
  await expect(batchesService.createAssignment(batch.id, { artisanId: artists.lakshmi.id, taskCode: 'WEAVING', assignedQty: 61 }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

  await expect(attendanceService.markAttendanceBulk({ dateKey: ordersService.dateKeyIST(new Date(Date.now() + 86400000)), records: [{ artisanId: artists.meena.id, status: 'PRESENT' }] }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(attendanceService.markAttendanceBulk({ dateKey: day(0), records: [{ artisanId: new mongoose.Types.ObjectId().toString(), status: 'PRESENT' }] }, actor)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const marked = await attendanceService.markAttendanceBulk({ dateKey: day(0), records: [{ artisanId: artists.meena.id, status: 'PRESENT' }] }, actor);
  expect(marked.summary.created).toBe(1);
  const upserted = await attendanceService.markAttendanceBulk({ dateKey: day(0), records: [{ artisanId: artists.meena.id, status: 'HALF_DAY' }] }, actor);
  expect(upserted.summary.updated).toBe(1);
  expect(await AttendanceRecord.countDocuments({ artisanId: artists.meena.id, dateKey: day(0) })).toBe(1);

  await expect(entriesService.createEntry({ assignmentId: assignment.id, qty: 1, workDate: day(1), artisanId: artists.meena.id }, actor)).rejects.toMatchObject({ code: 'NO_ATTENDANCE' });
  await expect(entriesService.createEntry({ assignmentId: assignment.id, qty: 41, workDate: day(0), artisanId: artists.meena.id }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  const first = await entriesService.createEntry({ assignmentId: assignment.id, qty: 30, workDate: day(0), artisanId: artists.meena.id, clientRequestId: 'client-1' }, actor);
  await expect(entriesService.createEntry({ assignmentId: assignment.id, qty: 11, workDate: day(0), artisanId: artists.meena.id }, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(entriesService.createEntry({ assignmentId: assignment.id, qty: 1, workDate: day(0), artisanId: artists.lakshmi.id }, actor)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  const replaySame = await entriesService.createEntry({ assignmentId: assignment.id, qty: 30, workDate: day(0), artisanId: artists.meena.id, clientRequestId: 'client-1' }, actor);
  expect(replaySame.replayed).toBe(true);
  expect(replaySame.entryNo).toBe(first.entryNo);

  const rejected = await entriesService.rejectEntry(first.id, { reason: 'Defect' }, actor);
  expect(rejected.status).toBe('REJECTED');
  const replacement = await entriesService.createEntry({ assignmentId: assignment.id, qty: 30, workDate: day(0), artisanId: artists.meena.id }, actor);
  expect(replacement.entryNo).not.toBe(first.entryNo);
  const bulk = await entriesService.verifyEntriesBulk([replacement.id, new mongoose.Types.ObjectId().toString()], actor);
  expect(bulk.summary).toEqual({ verified: 1, failed: 1 });
  expect(bulk.failed[0].code).toBe('NOT_FOUND');
  expect((await entriesService.verifyEntry(replacement.id, {}, actor)).replayed).toBe(true);
  await expect(entriesService.rejectEntry(replacement.id, { reason: 'late' }, actor)).rejects.toMatchObject({ code: 'INVALID_STATE' });

  // Another supervisor may verify too, but not assign outside permissions at the service layer.
  void otherSupervisor;
  expect(await ProductionEntry.countDocuments({ batchId: batch.id })).toBe(2);
});

test.each([true, false])('concurrent material issue with the same key writes stock once [transactionsSupported=%s]', async (transactionsSupported) => {
  db.transactionsSupported = transactionsSupported;
  const supervisor = await makeUser('SUPERVISOR');
  const { order } = await readyOrder();
  const batch = await batchFor(order, supervisor);
  const key = randomUUID();
  const actor = { idempotencyKey: key, actorId: String(supervisor._id), actorRole: 'SUPERVISOR' };
  const [a, b] = await Promise.all([
    batchesService.issueMaterials(batch.id, actor),
    batchesService.issueMaterials(batch.id, actor),
  ]);
  expect([a.replayed, b.replayed].filter(Boolean)).toHaveLength(1);
  expect((await stockByCode())['RM-YARN40'].onHand).toBe(18.5);
  expect(await StockMovement.countDocuments({ refType: 'BATCH', type: 'ISSUE' })).toBe(4);
  expect((await ordersService.getOrder(order.id)).status).toBe('IN_PRODUCTION');
});

// ---------------------------------- API -------------------------------------

test('production/workforce API RBAC, artisan self-scope, strict bodies, and purchase-order side effects remain intact', async () => {
  const admin = await makeUser('ADMIN');
  const manager = await makeUser('MANAGER');
  const store = await makeUser('STOREKEEPER');
  const supervisor = await makeUser('SUPERVISOR');
  const accountant = await makeUser('ACCOUNTANT');
  const { order } = await readyOrder();
  const artists = await roster();
  const outsider = await makeUser('ARTISAN', { artisanId: new mongoose.Types.ObjectId() });
  const api = request(createApp());
  const actor = { actorId: String(supervisor._id), actorRole: 'SUPERVISOR' };
  const body = { orderId: order.id, lineNo: 1, plannedQty: 100, plannedStart: day(0) };

  expect((await api.get('/api/batches')).status).toBe(401);
  expect((await auth(api.post('/api/batches'), store).send(body)).status).toBe(403);
  const created = await auth(api.post('/api/batches'), supervisor).send(body);
  expect(created.status).toBe(201);
  const batchId = created.body.data.id;
  expect((await auth(api.post('/api/batches'), manager).send({ ...body, extra: true })).status).toBe(422);

  expect((await auth(api.get(`/api/batches/${batchId}`), admin)).status).toBe(200);
  expect((await auth(api.get(`/api/batches?status=PLANNED&page=1&limit=5`), manager)).status).toBe(200);
  expect((await auth(api.get(`/api/batches/${batchId}`), outsider)).status).toBe(404);
  expect((await auth(api.post(`/api/batches/${batchId}/issue-materials`), store).send({})).status).toBe(422); // key required
  expect((await auth(api.post(`/api/batches/${batchId}/issue-materials`).set('Idempotency-Key', randomUUID()), supervisor).send({})).status).toBe(403);
  expect((await auth(api.post(`/api/batches/${batchId}/issue-materials`).set('Idempotency-Key', randomUUID()), store).send({})).status).toBe(200);
  expect((await auth(api.post(`/api/batches/${batchId}/issue-materials`).set('Idempotency-Key', randomUUID()), store).send({})).status).toBe(409);

  expect((await auth(api.post(`/api/batches/${batchId}/assignments`), accountant).send({ artisanId: artists.meena.id, taskCode: 'WEAVING', assignedQty: 1 })).status).toBe(403);
  const assignment = await auth(api.post(`/api/batches/${batchId}/assignments`), supervisor).send({ artisanId: artists.meena.id, taskCode: 'WEAVING', assignedQty: 40 });
  expect(assignment.status).toBe(201);
  expect((await auth(api.get(`/api/batches/${batchId}/assignments`), manager)).body.data).toHaveLength(1);

  const meenaUser = await makeUser('ARTISAN', { artisanId: artists.meena.id });
  expect((await auth(api.get(`/api/batches/${batchId}`), meenaUser)).status).toBe(200);
  expect((await auth(api.get(`/api/batches/${batchId}/assignments`), meenaUser)).body.data).toHaveLength(1);

  const today = day(0);
  const attendanceBody = { dateKey: today, records: [{ artisanId: artists.meena.id, status: 'PRESENT' }] };
  expect((await auth(api.post('/api/attendance/bulk'), manager).send(attendanceBody)).status).toBe(403);
  expect((await auth(api.post('/api/attendance/bulk'), supervisor).send(attendanceBody)).status).toBe(201);
  expect((await auth(api.post('/api/attendance/bulk'), supervisor).send({ ...attendanceBody, records: [{ artisanId: artists.meena.id, status: 'PRESENT' }, { artisanId: artists.meena.id, status: 'ABSENT' }] })).status).toBe(422);
  expect((await auth(api.get(`/api/attendance?dateKey=${today}`), accountant)).status).toBe(200);
  expect((await auth(api.get(`/api/attendance?dateKey=${today}`), meenaUser)).body.data).toHaveLength(1);

  expect((await auth(api.post('/api/production-entries'), meenaUser).send({ assignmentId: assignment.body.data.id, qty: 1, workDate: today, artisanId: artists.lakshmi.id })).body.data.artisanId).toBe(artists.meena.id);
  expect((await auth(api.post('/api/production-entries'), meenaUser).send({ assignmentId: assignment.body.data.id, qty: 39, workDate: today, extra: 1 })).status).toBe(422);
  const entry = await auth(api.post('/api/production-entries'), meenaUser).send({ assignmentId: assignment.body.data.id, qty: 39, workDate: today });
  expect(entry.status).toBe(201); // 1 + 39 = 40 cap
  expect((await auth(api.get('/api/production-entries'), accountant)).body.data).toHaveLength(2);
  expect((await auth(api.get('/api/me/entries'), meenaUser)).body.data).toHaveLength(2);
  expect((await auth(api.post(`/api/production-entries/${entry.body.data.id}/verify`), accountant).send({})).status).toBe(403);
  const verified = await auth(api.post(`/api/production-entries/${entry.body.data.id}/verify`), supervisor).send({ verifiedQty: 39 });
  expect(verified.status).toBe(200);
  expect(verified.body.data.status).toBe('VERIFIED');
  expect((await auth(api.get('/api/production-entries?status=SUBMITTED'), manager)).status).toBe(200);

  expect((await auth(api.get('/api/artisans'), manager)).body.data).toHaveLength(5);
  expect((await auth(api.post('/api/artisans'), supervisor).send({ name: 'No', phone: '9000030099' })).status).toBe(403);
  const createdArtisan = await auth(api.post('/api/artisans'), manager).send({ name: 'New Weaver', phone: '9000030098', skills: ['WEAVING'] });
  expect(createdArtisan.status).toBe(201);
  expect(createdArtisan.body.data.artisanNo).toMatch(/^ART-\d{3}$/);
  expect((await auth(api.post('/api/artisans'), manager).send({ name: 'Bad', phone: '12345' })).status).toBe(422);
  expect((await auth(api.patch(`/api/artisans/${createdArtisan.body.data.id}`), manager).send({ status: 'INACTIVE' })).status).toBe(200);

  // Purchase orders remain M4-only: no batch is created by a receipt.
  expect(await PurchaseOrder.countDocuments({})).toBe(1);
  expect(await ProductionBatch.countDocuments({})).toBe(1);
});
