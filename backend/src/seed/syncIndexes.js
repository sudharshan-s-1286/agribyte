/**
 * `npm run db:indexes` — build indexes explicitly (autoIndex is OFF in
 * production). Safe to re-run; `syncIndexes` drops obsolete indexes on these
 * collections only.
 */
import mongoose from 'mongoose';
import { User } from '../modules/auth/user.model.js';
import { AuditLog } from '../common/audit/auditLog.model.js';
import { ArtisanReference } from './artisanReference.model.js';
import { Artisan } from '../modules/artisans/artisan.model.js';
import { Customer } from '../modules/masterdata/customer.model.js';
import { Product } from '../modules/masterdata/product.model.js';
import { BillsOfMaterials } from '../modules/masterdata/billsOfMaterials.model.js';
import { Supplier } from '../modules/masterdata/supplier.model.js';
import { RawMaterial } from '../modules/inventory/rawMaterial.model.js';
import { StockMovement } from '../modules/inventory/stockMovement.model.js';
import { Order } from '../modules/orders/order.model.js';
import { PurchaseOrder } from '../modules/procurement/purchaseOrder.model.js';
import { ProductionBatch } from '../modules/production/productionBatch.model.js';
import { WorkAssignment } from '../modules/production/workAssignment.model.js';
import { ProductionEntry } from '../modules/production/productionEntry.model.js';
import { AttendanceRecord } from '../modules/workforce/attendanceRecord.model.js';
import { QualityInspection } from '../modules/quality/qualityInspection.model.js';
import { WageRate } from '../modules/wages/wageRate.model.js';
import { WageEntry } from '../modules/wages/wageEntry.model.js';
import { PaymentRecord } from '../modules/wages/paymentRecord.model.js';
import { Counter } from '../common/utils/sequence.js';
import { loadDotEnv } from '../config/env.js';

async function main() {
  loadDotEnv();
  const mongodbUri = process.env.MONGODB_URI?.trim();
  if (!mongodbUri) {
    throw new Error('MONGODB_URI is not configured. Cannot build indexes.');
  }
  await mongoose.connect(mongodbUri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
  try {
    await User.syncIndexes();
    await AuditLog.syncIndexes();
    await ArtisanReference.syncIndexes();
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
    console.log('indexes synced: users, auditLogs, artisans, customers, products, billsOfMaterials, suppliers, rawMaterials, stockMovements, orders, purchaseOrders, productionBatches, workAssignments, productionEntries, attendanceRecords, qualityInspections, wageRates, wageEntries, paymentRecords, counters');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
