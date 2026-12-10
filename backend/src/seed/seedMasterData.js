/**
 * M2 master-data seed (Blueprint Section 24). Idempotent, stable keys,
 * no overwrites, no collection drops, no stock-counter writes, no secrets.
 * Fictional demo data only. Materials created with zero counters; M3 opening
 * stock is separately seeded through `applyMovement`.
 */
import mongoose from 'mongoose';
import { AppError } from '../common/errors/AppError.js';
import * as customersService from '../modules/masterdata/customers.service.js';
import * as productsService from '../modules/masterdata/products.service.js';
import * as suppliersService from '../modules/masterdata/suppliers.service.js';
import * as inventoryService from '../modules/inventory/inventory.service.js';
import { loadDotEnv } from '../config/env.js';

export const M2_ROUTING = Object.freeze([
  { taskCode: 'WEAVING', sequence: 1 },
  { taskCode: 'DYEING', sequence: 2 },
  { taskCode: 'FINISHING', sequence: 3 },
]);

export const M2_CUSTOMERS = Object.freeze([
  { customerNo: 'CUST-001', name: 'Kovai Home Linens', type: 'WHOLESALE', phone: '9000010001' },
  { customerNo: 'CUST-002', name: 'Green Leaf Residency', type: 'INSTITUTION', phone: '9000010002' },
  { customerNo: 'CUST-003', name: 'Annai Gift Mart', type: 'RETAIL', phone: '9000010003' },
]);

export const M2_PRODUCTS = Object.freeze([
  { sku: 'TWL-001', name: 'Handloom Cotton Towel', sellingPricePaise: 26000, routing: M2_ROUTING, nameTa: 'கைத்தறி பருத்தித் துண்டு', category: 'TEXTILE' },
  { sku: 'TWL-002', name: 'Handloom Hand Towel', sellingPricePaise: 15000, routing: M2_ROUTING, nameTa: 'கைத்தறி கைக்குடை', category: 'TEXTILE' },
]);

export const M2_MATERIALS = Object.freeze([
  { code: 'RM-YARN40', name: 'Cotton yarn 40s', nameTa: '', category: 'YARN', unit: 'kg', reorderLevel: 10, packSize: 5, unitCostPaise: 32000 },
  { code: 'RM-DYE-RX', name: 'Reactive dye', nameTa: '', category: 'DYE', unit: 'kg', reorderLevel: 2, packSize: 1, unitCostPaise: 60000 },
  { code: 'RM-BORD', name: 'Border thread', nameTa: '', category: 'THREAD', unit: 'kg', reorderLevel: 1, packSize: 0.5, unitCostPaise: 40000 },
  { code: 'RM-BAG', name: 'Packaging bag', nameTa: '', category: 'PACKAGING', unit: 'pc', reorderLevel: 20, packSize: 50, unitCostPaise: 300 },
]);

export const TWL001_BOM = Object.freeze([
  { materialCode: 'RM-YARN40', qtyPerUnit: 0.30, unit: 'kg', wastagePercent: 5 },
  { materialCode: 'RM-DYE-RX', qtyPerUnit: 0.012, unit: 'kg', wastagePercent: 10 },
  { materialCode: 'RM-BORD', qtyPerUnit: 0.020, unit: 'kg', wastagePercent: 5 },
  { materialCode: 'RM-BAG', qtyPerUnit: 1, unit: 'pc', wastagePercent: 0 },
]);

export const TWL002_BOM = Object.freeze([
  { materialCode: 'RM-YARN40', qtyPerUnit: 0.18, unit: 'kg', wastagePercent: 5 },
  { materialCode: 'RM-DYE-RX', qtyPerUnit: 0.008, unit: 'kg', wastagePercent: 10 },
  { materialCode: 'RM-BORD', qtyPerUnit: 0.012, unit: 'kg', wastagePercent: 5 },
  { materialCode: 'RM-BAG', qtyPerUnit: 1, unit: 'pc', wastagePercent: 0 },
]);

function sortLines(lines) { return [...lines].sort((a, b) => a.materialId.localeCompare(b.materialId)); }
function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

/**
 * Seed against connected mongoose. Returns created/skipped/conflicts.
 * Existing records are checked + preserved; conflicts are reported, never fixed.
 * @param {{actorId?:string,actorRole?:string,requestId?:string}} [context]
 */
export async function seedMasterData(context = {}) {
  const report = { created: 0, skipped: 0, conflicts: [], conflictingRecords: [], createdRecords: [], skippedRecords: [] };
  const markCreated = (kind, key) => { report.created += 1; report.createdRecords.push(`${kind}:${key}`); };
  const markSkipped = (kind, key) => { report.skipped += 1; report.skippedRecords.push(`${kind}:${key}`); };
  const markConflict = (kind, key, message) => { const item = { kind, key, message }; report.conflicts.push(item); report.conflictingRecords.push(item); };

  // Customers
  for (const customer of M2_CUSTOMERS) {
    const existing = await customersService.findCustomerByNo(customer.customerNo);
    if (existing) {
      if (existing.name === customer.name && existing.type === customer.type && existing.phone === customer.phone) markSkipped('customer', customer.customerNo);
      else markConflict('customer', customer.customerNo, 'Existing customer differs; preserved unchanged');
      continue;
    }
    await customersService.createDemoCustomerIfAbsent({ name: customer.name, type: customer.type, phone: customer.phone }, customer.customerNo, context);
    markCreated('customer', customer.customerNo);
  }

  // Products
  for (const product of M2_PRODUCTS) {
    const existing = await productsService.findProductBySku(product.sku);
    if (existing) {
      const expectedRouting = [...product.routing].sort((a, b) => a.sequence - b.sequence);
      const actualRouting = [...(existing.routing ?? [])].sort((a, b) => a.sequence - b.sequence);
      if (existing.name === product.name && existing.sellingPricePaise === product.sellingPricePaise && sameJson(actualRouting, expectedRouting)) markSkipped('product', product.sku);
      else markConflict('product', product.sku, 'Existing product differs; preserved unchanged');
      continue;
    }
    await productsService.createDemoProductIfAbsent({ ...product, routing: [...product.routing], status: 'ACTIVE' }, context);
    markCreated('product', product.sku);
  }

  // Raw materials in inventory; zeros; no stock changes.
  for (const material of M2_MATERIALS) {
    const existing = await inventoryService.findMaterialByCode(material.code);
    if (existing) {
      if (existing.name === material.name && existing.unit === material.unit && existing.packSize === material.packSize && existing.unitCostPaise === material.unitCostPaise) markSkipped('material', material.code);
      else markConflict('material', material.code, 'Existing material catalogue fields differ; preserved unchanged');
      continue;
    }
    await inventoryService.createMaterial({ ...material, status: 'ACTIVE' }, context);
    markCreated('material', material.code);
  }

  const materialByCode = new Map();
  for (const material of M2_MATERIALS) {
    const found = await inventoryService.findMaterialByCode(material.code);
    if (found) materialByCode.set(material.code, found);
  }

  // Suppliers.
  const allMaterialIds = [...materialByCode.values()].map((m) => m.id);
  const dyeId = materialByCode.get('RM-DYE-RX')?.id;
  const borderId = materialByCode.get('RM-BORD')?.id;

  const supplierDefs = [
    { supplierNo: 'SUP-001', name: 'Kongu Textile Supplies', phone: '9000020001', materialIds: allMaterialIds, leadTimeDays: 2 },
    { supplierNo: 'SUP-002', name: 'Annai Dyes & Chemicals', phone: '9000020002', materialIds: [dyeId, borderId].filter(Boolean), leadTimeDays: 3 },
  ];
  for (const supplier of supplierDefs) {
    const existing = await suppliersService.findSupplierByNo(supplier.supplierNo);
    if (existing) { markSkipped('supplier', supplier.supplierNo); continue; }
    await suppliersService.createDemoSupplierIfAbsent({ name: supplier.name, phone: supplier.phone, materialIds: supplier.materialIds, leadTimeDays: supplier.leadTimeDays }, supplier.supplierNo, context);
    markCreated('supplier', supplier.supplierNo);
  }

  // BOMs.
  async function seedBom(sku, bomDefs, kind) {
    const product = await productsService.findProductBySku(sku);
    if (!product) { markConflict('bom', sku, 'Product missing; BOM not created'); return; }
    const lines = [];
    for (const line of bomDefs) {
      const material = materialByCode.get(line.materialCode);
      if (!material) { markConflict('bom', sku, `Missing material ${line.materialCode}`); return; }
      lines.push({ materialId: material.id, qtyPerUnit: line.qtyPerUnit, unit: line.unit, wastagePercent: line.wastagePercent });
    }
    const active = await productsService.getActiveBom(product.id);
    if (active) {
      const expected = sortLines(lines);
      const actual = sortLines(active.lines ?? []);
      if (sameJson(actual, expected)) markSkipped('bom', sku);
      else markConflict('bom', sku, `Existing ACTIVE BOM version ${active.version} differs; preserved unchanged`);
      return;
    }
    // `kind` labels report; product+material+version are stable keys.
    void kind;
    await productsService.updateBom(product.id, lines, context);
    markCreated('bom', sku);
  }

  await seedBom('TWL-001', TWL001_BOM, 'TWL-001');
  await seedBom('TWL-002', TWL002_BOM, 'TWL-002');

  return report;
}

/** Verify no non-M2 later modules touched; utility for tests. */
export function m2SeedScopeNote() { return 'M2 only; stock counters remain zero unless M3 opening seed separately uses applyMovement.'; }

/** `npm run seed:m2`; refuses non-erp DB by default for safety. */
async function main() {
  loadDotEnv();
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error('MONGODB_URI is required. No writes attempted.');
  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) throw new Error('MONGODB_URI must be a MongoDB URI.');
  let uriDbName = '';
  try { uriDbName = new URL(uri).pathname.replace(/^\//, '').split('/')[0] || ''; } catch { /* safe */ }
  const allowNonErp = process.env.SEED_ALLOW_NON_ERP === 'true'; // explicit local/test override only
  if (uriDbName !== 'erp' && !allowNonErp) throw new Error('Refusing seed: effective database name must be exactly "erp". No writes attempted.');

  await mongoose.connect(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
  try {
    const connectedDbName = mongoose.connection.name;
    if (connectedDbName !== 'erp' && !allowNonErp) throw new Error('Refusing seed: connected database name must be exactly "erp". No M2 records inserted.');
    const result = await seedMasterData();
    console.log(JSON.stringify({ dbName: connectedDbName, ...result }, null, 2)); // no secrets / URI
  } finally { await mongoose.disconnect(); }
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('seedMasterData.js');
if (invokedDirectly) main().catch((err) => { console.error(err instanceof Error ? err.message : String(err)); process.exitCode = 1; });

// Re-export AppError type usefully for scripts (no side effects).
export { AppError };
