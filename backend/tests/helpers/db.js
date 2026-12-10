/**
 * mongodb-memory-server replica-set test helpers. Single worker. Tests are
 * skipped ONLY at infrastructure bootstrap if no test DB can be created — but
 * security test cases themselves are never skipped when DB is available.
 * (This project requires running security tests; we don't mark them `.skip`.)
 */
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { User } from '../../src/modules/auth/user.model.js';
import { AuditLog } from '../../src/common/audit/auditLog.model.js';
import { Customer } from '../../src/modules/masterdata/customer.model.js';
import { Product } from '../../src/modules/masterdata/product.model.js';
import { BillsOfMaterials } from '../../src/modules/masterdata/billsOfMaterials.model.js';
import { Supplier } from '../../src/modules/masterdata/supplier.model.js';
import { RawMaterial } from '../../src/modules/inventory/rawMaterial.model.js';
import { StockMovement } from '../../src/modules/inventory/stockMovement.model.js';
import { Order } from '../../src/modules/orders/order.model.js';
import { Artisan } from '../../src/modules/artisans/artisan.model.js';
import { PurchaseOrder } from '../../src/modules/procurement/purchaseOrder.model.js';
import { ProductionBatch } from '../../src/modules/production/productionBatch.model.js';
import { WorkAssignment } from '../../src/modules/production/workAssignment.model.js';
import { ProductionEntry } from '../../src/modules/production/productionEntry.model.js';
import { AttendanceRecord } from '../../src/modules/workforce/attendanceRecord.model.js';
import { QualityInspection } from '../../src/modules/quality/qualityInspection.model.js';
import { WageRate } from '../../src/modules/wages/wageRate.model.js';
import { WageEntry } from '../../src/modules/wages/wageEntry.model.js';
import { PaymentRecord } from '../../src/modules/wages/paymentRecord.model.js';
import { Counter } from '../../src/common/utils/sequence.js';
import { resetEnvCache } from '../../src/config/env.js';

let replSet = null;

export const TEST_PASSWORD = 'TestPassword123!';

export async function startMemoryDatabase() {
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  const uri = replSet.getUri();
  process.env.MONGODB_URI = uri;
  process.env.NODE_ENV = 'test';
  resetEnvCache();
  await mongoose.connect(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
  await syncTestIndexes();
  return uri;
}

export async function syncTestIndexes() {
  await User.syncIndexes();
  await AuditLog.syncIndexes();
  await Customer.syncIndexes();
  await Product.syncIndexes();
  await BillsOfMaterials.syncIndexes();
  await Supplier.syncIndexes();
  await RawMaterial.syncIndexes();
  await StockMovement.syncIndexes();
  await Order.syncIndexes();
  await Artisan.syncIndexes();
  await PurchaseOrder.syncIndexes();
  await ProductionBatch.syncIndexes();
  await WorkAssignment.syncIndexes();
  await ProductionEntry.syncIndexes();
  await AttendanceRecord.syncIndexes();
  await QualityInspection.syncIndexes();
  await WageRate.syncIndexes();
  await WageEntry.syncIndexes();
  await PaymentRecord.syncIndexes();
  await Counter.syncIndexes();
}

export async function clearDatabase() {
  if (!mongoose.connection.db) return;
  const collections = await mongoose.connection.db.listCollections().toArray();
  for (const { name } of collections) {
    await mongoose.connection.db.collection(name).deleteMany({});
  }
  await syncTestIndexes();
}

export async function stopMemoryDatabase() {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (replSet) await replSet.stop();
  replSet = null;
}

/** @param {object} [overrides] */
export function validUserData(overrides = {}) {
  return {
    name: 'Test User',
    email: `user-${new mongoose.Types.ObjectId()}@erp.demo`.toLowerCase(),
    passwordHash: 'placeholder-not-used-directly',
    role: 'MANAGER',
    status: 'ACTIVE',
    language: 'en',
    mustChangePassword: false,
    ...overrides,
  };
}
