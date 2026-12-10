/** M6 tests: quality inspections, defect attribution, wage rates, wages, 5-layer payments, /me/wages + /me/payments. */
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { startMemoryDatabase, stopMemoryDatabase, clearDatabase } from './helpers/db.js';
import { db } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { User } from '../src/modules/auth/user.model.js';
import { AuditLog } from '../src/common/audit/auditLog.model.js';
import { seedMasterData } from '../src/seed/seedMasterData.js';
import { seedOpeningInventory } from '../src/seed/seedOpeningInventory.js';
import { Customer } from '../src/modules/masterdata/customer.model.js';
import { Product } from '../src/modules/masterdata/product.model.js';
import { Supplier } from '../src/modules/masterdata/supplier.model.js';
import { RawMaterial } from '../src/modules/inventory/rawMaterial.model.js';
import * as ordersService from '../src/modules/orders/orders.service.js';
import * as purchaseOrdersService from '../src/modules/procurement/purchaseOrders.service.js';
import * as batchesService from '../src/modules/production/batches.service.js';
import * as artisansService from '../src/modules/artisans/artisans.service.js';
import * as attendanceService from '../src/modules/workforce/attendance.service.js';
import * as productionEntriesService from '../src/modules/production/productionEntries.service.js';
import * as qualityService from '../src/modules/quality/quality.service.js';
import * as wagesService from '../src/modules/wages/wages.service.js';
import * as paymentsService from '../src/modules/wages/payments.service.js';
import { WageRate } from '../src/modules/wages/wageRate.model.js';
import { WageEntry } from '../src/modules/wages/wageEntry.model.js';
import { PaymentRecord } from '../src/modules/wages/paymentRecord.model.js';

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
  db.transactionsSupported = true;
});

async function makeUser(role, extra = {}) {
  const n = randomUUID().slice(0, 8);
  return User.create({ name: `${role} ${n}`, email: `${role.toLowerCase()}.${n}@erp.demo`, passwordHash: 'x', role, status: 'ACTIVE', ...extra });
}
function auth(req, user) {
  const token = jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' });
  return req.set('Authorization', `Bearer ${token}`);
}
function day(offset = 0) {
  return ordersService.dateKeyIST(new Date(Date.now() + offset * 86400000));
}

async function setupPendingQcBatch(supervisor, manager, storekeeper) {
  await seedMasterData();
  await seedOpeningInventory();
  const [customer, product, supplier, materials] = await Promise.all([
    Customer.findOne({ customerNo: 'CUST-001' }).lean(),
    Product.findOne({ sku: 'TWL-001' }).lean(),
    Supplier.findOne({ supplierNo: 'SUP-001' }).lean(),
    RawMaterial.find().lean(),
  ]);
  const byCode = Object.fromEntries(materials.map((m) => [m.code, m]));
  const mgrCtx = { actorId: String(manager._id), actorRole: 'MANAGER' };
  const stoCtx = { actorId: String(storekeeper._id), actorRole: 'STOREKEEPER' };
  const supCtx = { actorId: String(supervisor._id), actorRole: 'SUPERVISOR' };

  const order = await ordersService.createOrder(
    { customerId: String(customer._id), deadline: day(14), lines: [{ productId: String(product._id), qty: 100 }] },
    mgrCtx,
  );
  await ordersService.confirmOrder(order.id, { idempotencyKey: randomUUID(), ...mgrCtx });
  const po = await purchaseOrdersService.createPurchaseOrder(
    {
      supplierId: String(supplier._id),
      orderId: order.id,
      expectedDate: day(2),
      lines: [
        { materialId: String(byCode['RM-YARN40']._id), qty: 30, unitCostPaise: 25000 },
        { materialId: String(byCode['RM-DYE-RX']._id), qty: 1, unitCostPaise: 90000 },
        { materialId: String(byCode['RM-BORD']._id), qty: 0.5, unitCostPaise: 40000 },
        { materialId: String(byCode['RM-BAG']._id), qty: 100, unitCostPaise: 500 },
      ],
    },
    mgrCtx,
  );
  await purchaseOrdersService.receivePurchaseOrder(po.id, { supplierInvoiceNo: 'INV-1' }, { idempotencyKey: randomUUID(), ...stoCtx });

  const batch = await batchesService.createBatch(
    { orderId: order.id, lineNo: 1, plannedQty: 100, plannedStart: day(0), supervisorId: String(supervisor._id) },
    supCtx,
  );
  await batchesService.issueMaterials(batch.id, { idempotencyKey: randomUUID(), ...stoCtx });

  const meena = await artisansService.createArtisan({ name: 'Meena', phone: '9000030001', skills: ['WEAVING'] }, mgrCtx);
  const lakshmi = await artisansService.createArtisan({ name: 'Lakshmi', phone: '9000030002', skills: ['WEAVING'] }, mgrCtx);
  const selvi = await artisansService.createArtisan({ name: 'Selvi', phone: '9000030003', skills: ['WEAVING'] }, mgrCtx);
  const murugan = await artisansService.createArtisan({ name: 'Murugan', phone: '9000030004', skills: ['DYEING'] }, mgrCtx);
  const kavitha = await artisansService.createArtisan({ name: 'Kavitha', phone: '9000030005', skills: ['FINISHING'] }, mgrCtx);

  const aMeena = await batchesService.createAssignment(batch.id, { artisanId: meena.id, taskCode: 'WEAVING', assignedQty: 40 }, supCtx);
  const aLakshmi = await batchesService.createAssignment(batch.id, { artisanId: lakshmi.id, taskCode: 'WEAVING', assignedQty: 30 }, supCtx);
  const aSelvi = await batchesService.createAssignment(batch.id, { artisanId: selvi.id, taskCode: 'WEAVING', assignedQty: 30 }, supCtx);
  const aMurugan = await batchesService.createAssignment(batch.id, { artisanId: murugan.id, taskCode: 'DYEING', assignedQty: 100 }, supCtx);
  const aKavitha = await batchesService.createAssignment(batch.id, { artisanId: kavitha.id, taskCode: 'FINISHING', assignedQty: 100 }, supCtx);

  const workDate = day(0);
  await attendanceService.markAttendanceBulk(
    {
      dateKey: workDate,
      batchId: batch.id,
      records: [meena, lakshmi, selvi, murugan, kavitha].map((a) => ({ artisanId: a.id, status: 'PRESENT' })),
    },
    supCtx,
  );

  const eLakshmi = await productionEntriesService.createEntry({ assignmentId: aLakshmi.id, qty: 30, workDate, artisanId: lakshmi.id }, supCtx);
  const eSelvi = await productionEntriesService.createEntry({ assignmentId: aSelvi.id, qty: 30, workDate, artisanId: selvi.id }, supCtx);
  const eMeena = await productionEntriesService.createEntry({ assignmentId: aMeena.id, qty: 40, workDate, artisanId: meena.id }, supCtx);
  const eMurugan = await productionEntriesService.createEntry({ assignmentId: aMurugan.id, qty: 100, workDate, artisanId: murugan.id }, supCtx);
  const eKavitha = await productionEntriesService.createEntry({ assignmentId: aKavitha.id, qty: 100, workDate, artisanId: kavitha.id }, supCtx);

  for (const e of [eLakshmi, eSelvi, eMeena, eMurugan, eKavitha]) {
    await productionEntriesService.verifyEntry(e.id, {}, supCtx);
  }

  return { order, product, batch, artisans: { meena, lakshmi, selvi, murugan, kavitha }, entries: { eLakshmi, eSelvi, eMeena, eMurugan, eKavitha }, workDate };
}

describe.each([true, false])('M6 quality, wages, and 5-layer payments [transactionsSupported=%s]', (txSupported) => {
  test('M6 exact scenario: initial QC (98/2 hold) → ₹6,890 wages → reinspection (release 2) → ₹7,000 wages → 5 payments → ₹0 pending', async () => {
    db.transactionsSupported = txSupported;
    const manager = await makeUser('MANAGER');
    const storekeeper = await makeUser('STOREKEEPER');
    const supervisor = await makeUser('SUPERVISOR');
    const inspector = await makeUser('INSPECTOR');
    const accountant = await makeUser('ACCOUNTANT');
    const { order, product, batch, artisans, entries, workDate } = await setupPendingQcBatch(supervisor, manager, storekeeper);

    // Seed effective-dated TWL-001 rates: 5500, 800, 700 paise
    const accCtx = { actorId: String(accountant._id), actorRole: 'ACCOUNTANT' };
    await wagesService.createWageRate({ productId: String(product._id), taskCode: 'WEAVING', ratePaise: 5500, effectiveFromKey: '2026-01-01' }, accCtx);
    await wagesService.createWageRate({ productId: String(product._id), taskCode: 'DYEING', ratePaise: 800, effectiveFromKey: '2026-01-01' }, accCtx);
    await wagesService.createWageRate({ productId: String(product._id), taskCode: 'FINISHING', ratePaise: 700, effectiveFromKey: '2026-01-01' }, accCtx);

    // PENDING_QC batch is NOT eligible for wages
    const preQcPreview = await wagesService.previewWages({ from: workDate, to: workDate });
    expect(preQcPreview.totalPaise).toBe(0);

    // Initial inspection: 100 inspected, 98 accepted, 2 REWORK tagged to Meena (eMeena)
    const insCtx = { actorId: String(inspector._id), actorRole: 'INSPECTOR' };
    const initKey = randomUUID();
    const qi1 = await qualityService.createInspection(
      batch.id,
      {
        type: 'INITIAL',
        inspectedQty: 100,
        acceptedQty: 98,
        defects: [{ category: 'COLOUR_BLEED', qty: 2, disposition: 'REWORK', productionEntryId: entries.eMeena.id }],
      },
      { idempotencyKey: initKey, ...insCtx },
    );
    expect(qi1.batch.status).toBe('REWORK');
    expect(qi1.batch.progress.reworkOutstandingQty).toBe(2);
    expect(qi1.order.acceptedQty).toBe(98);
    expect(qi1.order.status).toBe('IN_PRODUCTION');
    expect(qi1.entryHolds[0].heldQty).toBe(2);

    // Replay returns same inspection without double-holding
    const qi1Replay = await qualityService.createInspection(
      batch.id,
      {
        type: 'INITIAL',
        inspectedQty: 100,
        acceptedQty: 98,
        defects: [{ category: 'COLOUR_BLEED', qty: 2, disposition: 'REWORK', productionEntryId: entries.eMeena.id }],
      },
      { idempotencyKey: initKey, ...insCtx },
    );
    expect(qi1Replay.replayed).toBe(true);

    // Initial wage preview: 38*5500 + 30*5500 + 30*5500 + 100*800 + 100*700 = 689,000 paise (₹6,890)
    const preview1 = await wagesService.previewWages({ from: workDate, to: workDate });
    expect(preview1.totalPaise).toBe(689000);
    const run1 = await wagesService.runWages({ from: workDate, to: workDate }, accCtx);
    expect(run1.created).toBe(5);
    expect(run1.totalPaise).toBe(689000);

    // Re-running creates 0 duplicates
    const run1Again = await wagesService.runWages({ from: workDate, to: workDate }, accCtx);
    expect(run1Again.created).toBe(0);
    expect(run1Again.skipped).toBe(0);

    // Reinspection: 2 inspected, 2 accepted, releases Meena's heldQty 2 -> 0
    const qi2 = await qualityService.createInspection(
      batch.id,
      {
        type: 'REINSPECTION',
        inspectedQty: 2,
        acceptedQty: 2,
        reinspectionItems: [{ productionEntryId: entries.eMeena.id, acceptedQty: 2, scrapQty: 0 }],
      },
      { idempotencyKey: randomUUID(), ...insCtx },
    );
    expect(qi2.batch.status).toBe('QC_PASSED');
    expect(qi2.batch.progress.reworkOutstandingQty).toBe(0);
    expect(qi2.order.acceptedQty).toBe(100);
    expect(qi2.order.status).toBe('READY_FOR_DELIVERY');
    expect(qi2.entryHolds[0].heldQty).toBe(0);

    // Second wage run generates ONLY Meena's 2-unit ₹110 (11,000 paise) slice -> total ₹7,000 (700,000 paise)
    const run2 = await wagesService.runWages({ from: workDate, to: workDate }, accCtx);
    expect(run2.created).toBe(1);
    expect(run2.totalPaise).toBe(11000);
    const allWages = await WageEntry.find().lean();
    expect(allWages.reduce((s, w) => s + w.amountPaise, 0)).toBe(700000);

    // Pay all 5 artisans (CASH, UPI, BANK_TRANSFER)
    const methods = ['CASH', 'UPI', 'BANK_TRANSFER', 'CASH', 'UPI'];
    const artisanList = [artisans.meena, artisans.lakshmi, artisans.selvi, artisans.murugan, artisans.kavitha];
    let paidTotal = 0;
    for (let i = 0; i < artisanList.length; i += 1) {
      const art = artisanList[i];
      const entriesForArt = allWages.filter((w) => String(w.artisanId) === String(art.id));
      const pay = await paymentsService.createPayment(
        { artisanId: art.id, wageEntryIds: entriesForArt.map((w) => String(w._id)), method: methods[i], referenceNo: `REF-${i}` },
        { idempotencyKey: randomUUID(), ...accCtx },
      );
      expect(pay.status).toBe('RECORDED');
      paidTotal += pay.totalPaise;
    }
    expect(paidTotal).toBe(700000);
    expect(await WageEntry.countDocuments({ status: 'PENDING' })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'PAYMENT_RECORDED' })).toBe(5);
  });

  test('5-layer duplicate payment prevention: 10 parallel requests, cross-artisan, replay, and INITIATED reconcile', async () => {
    db.transactionsSupported = txSupported;
    const manager = await makeUser('MANAGER');
    const storekeeper = await makeUser('STOREKEEPER');
    const supervisor = await makeUser('SUPERVISOR');
    const inspector = await makeUser('INSPECTOR');
    const accountant = await makeUser('ACCOUNTANT');
    const { product, batch, artisans, workDate } = await setupPendingQcBatch(supervisor, manager, storekeeper);

    const accCtx = { actorId: String(accountant._id), actorRole: 'ACCOUNTANT' };
    await wagesService.createWageRate({ productId: String(product._id), taskCode: 'WEAVING', ratePaise: 5500, effectiveFromKey: '2026-01-01' }, accCtx);
    await wagesService.createWageRate({ productId: String(product._id), taskCode: 'DYEING', ratePaise: 800, effectiveFromKey: '2026-01-01' }, accCtx);
    await wagesService.createWageRate({ productId: String(product._id), taskCode: 'FINISHING', ratePaise: 700, effectiveFromKey: '2026-01-01' }, accCtx);

    await qualityService.createInspection(
      batch.id,
      { type: 'INITIAL', inspectedQty: 100, acceptedQty: 100, defects: [] },
      { idempotencyKey: randomUUID(), actorId: String(inspector._id), actorRole: 'INSPECTOR' },
    );
    await wagesService.runWages({ from: workDate, to: workDate }, accCtx);

    const meenaWages = await WageEntry.find({ artisanId: artisans.meena.id }).lean();
    const lakshmiWages = await WageEntry.find({ artisanId: artisans.lakshmi.id }).lean();
    const meenaIds = meenaWages.map((w) => String(w._id));
    const lakshmiIds = lakshmiWages.map((w) => String(w._id));

    // Wrong artisan rejected
    await expect(
      paymentsService.createPayment({ artisanId: artisans.lakshmi.id, wageEntryIds: meenaIds, method: 'CASH' }, { idempotencyKey: randomUUID(), ...accCtx }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    // 10 parallel requests with DIFFERENT keys for Meena's wages -> exactly ONE succeeds
    const parallel = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        paymentsService.createPayment({ artisanId: artisans.meena.id, wageEntryIds: meenaIds, method: 'UPI' }, { idempotencyKey: randomUUID(), ...accCtx }),
      ),
    );
    expect(parallel.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await PaymentRecord.countDocuments({ artisanId: artisans.meena.id })).toBe(1);

    // Simulated crash after INITIATED insert -> reconcilePayment completes it idempotently
    const crashed = await PaymentRecord.create({
      paymentNo: 'PAY-9999',
      artisanId: artisans.lakshmi.id,
      wageEntryIds: lakshmiIds,
      totalPaise: 165000,
      method: 'CASH',
      paidAt: new Date(),
      paidBy: accountant._id,
      status: 'INITIATED',
      idempotencyKey: randomUUID(),
      payloadHash: 'sim',
    });
    const reconciled = await paymentsService.reconcilePayment(String(crashed._id), accCtx);
    expect(reconciled.status).toBe('RECORDED');
    expect(reconciled.replayed).toBe(false);
    const reconciledAgain = await paymentsService.reconcilePayment(String(crashed._id), accCtx);
    expect(reconciledAgain.replayed).toBe(true);
    expect((await WageEntry.findById(lakshmiIds[0]).lean()).status).toBe('PAID');
  });
});

test('M6 API RBAC: segregation of duties (ADMIN cannot run wages or pay), untagged defects, and /me/wages privacy', async () => {
  const admin = await makeUser('ADMIN');
  const manager = await makeUser('MANAGER');
  const storekeeper = await makeUser('STOREKEEPER');
  const supervisor = await makeUser('SUPERVISOR');
  const inspector = await makeUser('INSPECTOR');
  const accountant = await makeUser('ACCOUNTANT');
  const { product, batch, artisans, entries, workDate } = await setupPendingQcBatch(supervisor, manager, storekeeper);

  const api = request(app);
  // ADMIN cannot run wages or record payments
  expect((await auth(api.post('/api/wages/run'), admin).send({ from: workDate, to: workDate })).status).toBe(403);
  expect(
    (await auth(api.post('/api/payments').set('Idempotency-Key', randomUUID()), admin).send({ artisanId: artisans.meena.id, wageEntryIds: [String(new mongoose.Types.ObjectId())], method: 'CASH' })).status,
  ).toBe(403);

  // Untagged defect does not reduce any artisan's payable qty
  const qi = await auth(api.post(`/api/batches/${batch.id}/inspections`).set('Idempotency-Key', randomUUID()), inspector).send({
    type: 'INITIAL',
    inspectedQty: 100,
    acceptedQty: 98,
    defects: [{ category: 'STAIN', qty: 2, disposition: 'SCRAP' }], // no productionEntryId
  });
  expect(qi.status).toBe(201);
  expect((await auth(api.get(`/api/production-entries?batchId=${batch.id}`), manager)).body.data.every((e) => e.heldQty === 0 && e.scrappedQty === 0)).toBe(true);

  // Wage rate immutability + /me/wages + /me/payments self-scope
  expect((await auth(api.post('/api/wage-rates'), accountant).send({ productId: String(product._id), taskCode: 'WEAVING', ratePaise: 5500, effectiveFromKey: '2026-01-01' })).status).toBe(201);
  expect((await auth(api.post('/api/wage-rates'), accountant).send({ productId: String(product._id), taskCode: 'WEAVING', ratePaise: 6000, effectiveFromKey: '2026-01-01' })).status).toBe(409);
  await auth(api.post('/api/wage-rates'), accountant).send({ productId: String(product._id), taskCode: 'DYEING', ratePaise: 800, effectiveFromKey: '2026-01-01' });
  await auth(api.post('/api/wage-rates'), accountant).send({ productId: String(product._id), taskCode: 'FINISHING', ratePaise: 700, effectiveFromKey: '2026-01-01' });

  const runRes = await auth(api.post('/api/wages/run'), accountant).send({ from: workDate, to: workDate });
  expect(runRes.status).toBe(201);
  expect(runRes.body.data.totalPaise).toBe(700000); // untagged defect did not deduct artisan wages

  const meenaUser = await makeUser('ARTISAN', { artisanId: artisans.meena.id });
  const myWages = await auth(api.get('/api/me/wages'), meenaUser);
  expect(myWages.status).toBe(200);
  expect(myWages.body.data).toHaveLength(1);
  expect(myWages.body.data[0].artisanId).toBe(artisans.meena.id);
  expect(myWages.body.data[0].amountPaise).toBe(220000);
  expect((await auth(api.get('/api/me/payments'), meenaUser)).status).toBe(200);
});
