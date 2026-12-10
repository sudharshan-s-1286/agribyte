/** M2 master data: customers, products, versioned BOM, suppliers, materials, seed, RBAC, validation. */
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';
import { User } from '../src/modules/auth/user.model.js';
import { AuditLog } from '../src/common/audit/auditLog.model.js';
import { seedMasterData } from '../src/seed/seedMasterData.js';
import * as productsService from '../src/modules/masterdata/products.service.js';
import * as inventoryService from '../src/modules/inventory/inventory.service.js';
import { roundQty } from '../src/common/utils/roundQty.js';
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase, TEST_PASSWORD } from './helpers/db.js';

let dbReady = false;
let seq = 0;

beforeAll(async () => { await startMemoryDatabase(); dbReady = true; });
afterAll(async () => { await stopMemoryDatabase(); });
beforeEach(async () => { if (dbReady) await clearDatabase(); });

async function makeUser(role = 'ADMIN', overrides = {}) {
  seq += 1;
  return User.create({
    name: `M2 ${role}`,
    email: `m2-${role.toLowerCase()}-${seq}-${randomBytes(3).toString('hex')}@erp.demo`,
    passwordHash: await hashPassword(TEST_PASSWORD),
    role,
    status: 'ACTIVE',
    ...overrides,
  });
}

function tokenFor(user) { return jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' }); }
function auth(req, user) { return req.set('Authorization', `Bearer ${tokenFor(user)}`); }
async function seeded() { return seedMasterData({ actorRole: 'ADMIN' }); }

test('seed M2 idempotent; stable keys; no stock; no overwrites; no user changes; conflicts preserved', async () => {
  await makeUser('ADMIN');
  const beforeUsers = await User.countDocuments();
  const first = await seeded();
  expect(first.created).toBeGreaterThan(0);
  expect(first.conflicts).toEqual([]);

  const second = await seeded();
  expect(second.created).toBe(0);
  expect(second.skipped).toBeGreaterThan(0);
  expect(second.conflicts).toEqual([]);
  expect(await User.countDocuments()).toBe(beforeUsers);
  expect(await mongoose.connection.db.collection('stockMovements').countDocuments()).toBe(0);

  const materials = await inventoryService.listMaterials({ limit: 100 });
  expect(materials.items.filter((m) => ['RM-YARN40', 'RM-DYE-RX', 'RM-BORD', 'RM-BAG'].includes(m.code))).toHaveLength(4);
  expect(materials.items.every((m) => m.onHand === 0 && m.reserved === 0 && m.stockVersion === 0)).toBe(true);

  expect(await mongoose.connection.db.collection('customers').countDocuments({ customerNo: 'CUST-001' })).toBe(1);
  expect(await mongoose.connection.db.collection('customers').countDocuments()).toBe(3);
  expect(await mongoose.connection.db.collection('products').countDocuments({ sku: { $in: ['TWL-001', 'TWL-002'] } })).toBe(2);
  expect(await mongoose.connection.db.collection('suppliers').countDocuments({ supplierNo: { $in: ['SUP-001', 'SUP-002'] } })).toBe(2);
  expect(await mongoose.connection.db.collection('suppliers').countDocuments()).toBe(2);
});

test('BOM TWL-001 quantity 100 exact output; read-only; versioned update archiving; invalid lines', async () => {
  await seeded();
  const product = await productsService.findProductBySku('TWL-001');
  const beforeMovements = await mongoose.connection.db.collection('stockMovements').countDocuments();
  const calc = await productsService.calculateBom(product.id, 100);
  expect(await mongoose.connection.db.collection('stockMovements').countDocuments()).toBe(beforeMovements);

  const byCode = Object.fromEntries(calc.lines.map((line) => [line.code, line]));
  expect(byCode['RM-YARN40'].requiredQty).toBe(31.5);
  expect(byCode['RM-DYE-RX'].requiredQty).toBe(1.32);
  expect(byCode['RM-BORD'].requiredQty).toBe(2.1);
  expect(byCode['RM-BAG'].requiredQty).toBe(100);
  expect(byCode['RM-YARN40'].unit).toBe('kg');
  expect(byCode['RM-BAG'].unit).toBe('pc');

  const activeV1 = await productsService.getActiveBom(product.id);
  expect(activeV1.version).toBe(1);
  const replacement = activeV1.lines.map((line) => ({ ...line }));
  replacement[0].qtyPerUnit = 0.31;
  const v2 = await productsService.updateBom(product.id, replacement, { actorRole: 'ADMIN' });
  expect(v2.version).toBe(activeV1.version + 1);
  expect(v2.status).toBe('ACTIVE');
  const versions = await productsService.getBomVersions(product.id);
  expect(versions.find((v) => v.version === activeV1.version).status).toBe('ARCHIVED');
  expect(versions.filter((v) => v.status === 'ACTIVE')).toHaveLength(1);

  const badBase = activeV1.lines.map((l) => ({ ...l }));
  await expect(productsService.updateBom(product.id, [badBase[0], badBase[0]])).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(productsService.updateBom(product.id, [{ ...badBase[0], qtyPerUnit: -1 }])).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(productsService.updateBom(product.id, [{ ...badBase[0], unit: badBase[0].unit === 'kg' ? 'pc' : 'kg' }])).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(productsService.updateBom(product.id, [{ ...badBase[0], wastagePercent: 51 }])).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(productsService.updateBom(product.id, [{ ...badBase[0], materialId: new mongoose.Types.ObjectId().toString() }])).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(productsService.calculateBom(product.id, 0)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(productsService.calculateBom(product.id, -1)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(productsService.calculateBom(product.id, 1.5)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(productsService.calculateBom(new mongoose.Types.ObjectId().toString(), 100)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(productsService.calculateBom('bad-id', 100)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  expect(roundQty(1.3200000000000003)).toBe(1.32);
});

test('API customers/products/suppliers/materials; duplicate keys; strict validation; counters rejected; RBAC; pagination/search/status; no hard delete', async () => {
  await seeded();
  const admin = await makeUser('ADMIN');
  const manager = await makeUser('MANAGER');
  const store = await makeUser('STOREKEEPER');
  const artisan = await makeUser('ARTISAN', { artisanId: new mongoose.Types.ObjectId() });
  const api = request(createApp());

  // Customers
  const createdCustomer = await auth(api.post('/api/customers'), admin).send({ name: 'Test Customer 2', type: 'RETAIL', phone: '9000010998' });
  expect(createdCustomer.status).toBe(201);
  expect(createdCustomer.body.data.customerNo).toMatch(/^CUST-\d+$/);
  const customerId = createdCustomer.body.data.id;
  expect((await auth(api.patch(`/api/customers/${customerId}`), admin).send({ status: 'INACTIVE' })).status).toBe(200);
  expect((await auth(api.get(`/api/customers/${customerId}`), admin)).body.data.status).toBe('INACTIVE');
  expect((await api.get('/api/customers')).status).toBe(401);
  expect((await auth(api.post('/api/customers'), artisan).send({ name: 'x', type: 'RETAIL', phone: '9000010997' })).status).toBe(403);
  expect((await auth(api.get('/api/customers'), artisan)).status).toBe(403);
  expect((await auth(api.get('/api/customers'), manager)).status).toBe(200);
  expect((await auth(api.post('/api/customers'), manager).send({ name: 'x', type: 'RETAIL', phone: '9000010996' })).status).toBe(201);
  expect((await auth(api.get('/api/customers?q=Test&page=1&limit=5&status=INACTIVE&sort=name'), admin)).status).toBe(200);
  expect((await auth(api.post('/api/customers'), admin).send({ name: 'x', type: 'RETAIL', phone: '12345' })).status).toBe(422);
  expect((await auth(api.post('/api/customers'), admin).send({ name: 'x', type: 'RETAIL', phone: '9000010995', customerNo: 'CUST-999' })).status).toBe(422);
  expect((await auth(api.post('/api/customers'), admin).send({ name: 'x', type: 'RETAIL', phone: '9000010995', extra: true })).status).toBe(422);
  expect((await auth(api.patch('/api/customers/not-an-id'), admin).send({ name: 'x' })).status).toBe(422);
  expect((await auth(api.patch(`/api/customers/${new mongoose.Types.ObjectId()}`), admin).send({ name: 'x' })).status).toBe(404);
  expect((await auth(api.get('/api/customers/CUST-001'), admin)).status).toBe(422);
  expect((await auth(api.delete(`/api/customers/${customerId}`), admin)).status).toBe(404);

  // Products
  const productBody = { sku: 'TST-001', name: 'Test product', sellingPricePaise: 1234, routing: [{ taskCode: 'WEAVING', sequence: 1 }] };
  const createdProduct = await auth(api.post('/api/products'), admin).send(productBody);
  expect(createdProduct.status).toBe(201);
  expect((await auth(api.post('/api/products'), admin).send(productBody)).status).toBe(409);
  expect((await auth(api.post('/api/products'), artisan).send({ ...productBody, sku: 'TST-002' })).status).toBe(403);
  expect((await auth(api.post('/api/products'), admin).send({ ...productBody, sku: 'TST-003', sellingPricePaise: 1.5 })).status).toBe(422);
  expect((await auth(api.post('/api/products'), admin).send({ ...productBody, sku: 'TST-004', routing: [{ taskCode: 'A', sequence: 1 }, { taskCode: 'B', sequence: 1 }] })).status).toBe(422);
  expect((await auth(api.post('/api/products'), admin).send({ ...productBody, sku: 'TST-005', sellingPricePaise: -1 })).status).toBe(422);
  expect((await auth(api.post('/api/products'), admin).send({ ...productBody, sku: 'TST-006', routing: [] })).status).toBe(422);
  expect((await auth(api.post('/api/products'), admin).send({ ...productBody, sku: 'TST-007', passwordHash: 'x' })).status).toBe(422);
  expect((await auth(api.get('/api/products/not-an-id'), admin)).status).toBe(422);
  expect((await auth(api.get('/api/products'), admin)).status).toBe(200);

  // Materials
  const materialRes = await auth(api.post('/api/materials'), store).send({ code: 'RM-TEST', name: 'Test material', category: 'OTHER', unit: 'kg', packSize: 1 });
  expect(materialRes.status).toBe(201);
  expect(materialRes.body.data.onHand).toBe(0);
  expect(materialRes.body.data.reserved).toBe(0);
  expect(materialRes.body.data.stockVersion).toBe(0);
  expect((await auth(api.post('/api/materials'), store).send({ code: 'RM-TEST', name: 'Duplicate', category: 'OTHER', unit: 'kg', packSize: 1 })).status).toBe(409);
  expect((await auth(api.post('/api/materials'), store).send({ code: 'RM-BAD1', name: 'x', category: 'OTHER', unit: 'kg', packSize: 1, onHand: 10 })).status).toBe(422);
  expect((await auth(api.post('/api/materials'), store).send({ code: 'RM-BAD2', name: 'x', category: 'OTHER', unit: 'kg', packSize: 0 })).status).toBe(422);
  expect((await auth(api.post('/api/materials'), store).send({ code: 'RM-BAD3', name: 'x', category: 'OTHER', unit: 'kg', packSize: -1 })).status).toBe(422);
  expect((await auth(api.post('/api/materials'), store).send({ code: 'RM-BAD4', name: 'x', category: 'OTHER', unit: 'kg', packSize: 1, reserved: -1 })).status).toBe(422);
  expect((await auth(api.patch(`/api/materials/${materialRes.body.data.id}`), store).send({ onHand: 5 })).status).toBe(422);
  expect((await auth(api.patch(`/api/materials/${materialRes.body.data.id}`), store).send({ reserved: 5 })).status).toBe(422);
  expect((await auth(api.patch(`/api/materials/${materialRes.body.data.id}`), store).send({ stockVersion: 5 })).status).toBe(422);
  expect((await auth(api.patch(`/api/materials/${materialRes.body.data.id}`), store).send({ reorderLevel: 2 })).status).toBe(200);
  expect((await auth(api.patch(`/api/materials/${materialRes.body.data.id}`), admin).send({ name: 'x' })).status).toBe(200);

  // Suppliers
  const supplierRes = await auth(api.post('/api/suppliers'), store).send({ name: 'Supplier Test', materialIds: [materialRes.body.data.id], leadTimeDays: 1 });
  expect(supplierRes.status).toBe(201);
  expect(supplierRes.body.data.supplierNo).toMatch(/^SUP-\d+$/);
  expect((await auth(api.patch(`/api/suppliers/${supplierRes.body.data.id}`), admin).send({ status: 'INACTIVE' })).status).toBe(200);
  expect((await auth(api.post('/api/suppliers'), artisan).send({ name: 'x' })).status).toBe(403);
  expect((await auth(api.post('/api/suppliers'), store).send({ name: 'x', materialIds: ['bad'] })).status).toBe(422);
  expect((await auth(api.post('/api/suppliers'), store).send({ name: 'x', materialIds: [new mongoose.Types.ObjectId().toString()] })).status).toBe(422);
  expect((await auth(api.post('/api/suppliers'), store).send({ name: 'x', extra: true })).status).toBe(422);
  expect((await auth(api.patch(`/api/materials/${materialRes.body.data.id}`), store).send({ preferredSupplierId: supplierRes.body.data.id })).status).toBe(200);

  const audit = await AuditLog.find({}).lean();
  expect(audit.some((a) => a.action === 'CUSTOMER_CREATED')).toBe(true);
  expect(audit.some((a) => a.action === 'CUSTOMER_UPDATED')).toBe(true);
  expect(audit.some((a) => a.action === 'PRODUCT_CREATED')).toBe(true);
  expect(audit.some((a) => a.action === 'BOM_UPDATED')).toBe(true); // seeded
  expect(audit.some((a) => a.action === 'SUPPLIER_CREATED')).toBe(true);
  expect(audit.some((a) => a.action === 'SUPPLIER_UPDATED')).toBe(true);
  expect(audit.some((a) => a.action === 'MATERIAL_CREATED')).toBe(true);
  expect(audit.some((a) => a.action === 'MATERIAL_UPDATED')).toBe(true);
  expect(JSON.stringify(audit)).not.toContain(TEST_PASSWORD);
});
