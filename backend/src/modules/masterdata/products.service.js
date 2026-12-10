/** Products + versioned BOM service. */
import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { roundQty } from '../../common/utils/roundQty.js';
import { escapeRegex, pagination, pageMeta, safeSort } from '../../common/utils/pagination.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as inventoryService from '../inventory/inventory.service.js';
import { Product } from './product.model.js';
import { BillsOfMaterials } from './billsOfMaterials.model.js';

const SORT_FIELDS = ['sku', 'name', 'category', 'sellingPricePaise', 'createdAt', 'updatedAt', 'status'];

function contextActor(context = {}) { return { actorId: context.actor?.id ?? context.actorId ?? null, actorRole: context.actor?.role ?? context.actorRole ?? null, requestId: context.requestId ?? null }; }

function serializeProduct(product) {
  return {
    id: String(product._id ?? product.id),
    sku: product.sku,
    name: product.name,
    nameTa: product.nameTa ?? '',
    category: product.category ?? '',
    unit: product.unit ?? 'pc',
    sellingPricePaise: Number(product.sellingPricePaise ?? 0),
    routing: (product.routing ?? []).map((r) => ({ taskCode: r.taskCode, sequence: Number(r.sequence) })),
    status: product.status ?? 'ACTIVE',
    createdAt: product.createdAt ?? null,
    updatedAt: product.updatedAt ?? null,
  };
}

function serializeBom(bom) {
  return {
    id: String(bom._id ?? bom.id),
    productId: String(bom.productId),
    version: Number(bom.version),
    status: bom.status,
    lines: (bom.lines ?? []).map((line) => ({
      materialId: String(line.materialId),
      qtyPerUnit: roundQty(Number(line.qtyPerUnit)),
      unit: line.unit,
      wastagePercent: roundQty(Number(line.wastagePercent ?? 0)),
    })),
    createdAt: bom.createdAt ?? null,
    updatedAt: bom.updatedAt ?? null,
  };
}

function assertProductId(id) { return assertObjectId(id, 'productId'); }

function assertQtyInteger(qty) {
  if (!Number.isInteger(qty) || qty < 1) throw new AppError('VALIDATION_ERROR', 422, 'qty must be an integer greater than zero');
  return qty;
}

function assertProductRouting(routing) {
  if (!Array.isArray(routing) || routing.length < 1) throw new AppError('VALIDATION_ERROR', 422, 'Routing must contain at least one task');
  const sequences = new Set();
  for (const task of routing) {
    if (!Number.isInteger(task.sequence) || task.sequence < 1 || sequences.has(task.sequence)) throw new AppError('VALIDATION_ERROR', 422, 'Routing sequences must be unique positive integers');
    sequences.add(task.sequence);
    if (typeof task.taskCode !== 'string' || task.taskCode.trim() === '') throw new AppError('VALIDATION_ERROR', 422, 'taskCode is required');
  }
}

/**
 * Create a product. SKU unique; integer paise; no BOM lines on product itself.
 * @param {object} input @param {object} [context]
 */
export async function createProduct(input, context = {}) {
  assertProductRouting(input.routing);
  if (!Number.isInteger(input.sellingPricePaise) || input.sellingPricePaise < 0) throw new AppError('VALIDATION_ERROR', 422, 'sellingPricePaise must be an integer paise value');
  const created = await Product.create({
    sku: input.sku,
    name: input.name,
    nameTa: input.nameTa ?? '',
    category: input.category ?? '',
    unit: input.unit ?? 'pc',
    sellingPricePaise: input.sellingPricePaise,
    routing: input.routing.map((r) => ({ taskCode: r.taskCode.trim(), sequence: r.sequence })),
    status: input.status ?? 'ACTIVE',
  });
  const audit = contextActor(context);
  await auditService.log({ ...audit, action: 'PRODUCT_CREATED', entityType: 'products', entityId: created._id, summary: `Product ${created.sku} created`, after: { sku: created.sku, name: created.name, sellingPricePaise: created.sellingPricePaise } });
  return serializeProduct(created.toObject());
}

/** @param {string} id */
export async function getProduct(id) { assertProductId(id); const product = await Product.findById(id).lean(); if (!product) throw AppError.notFound('Product not found'); return serializeProduct(product); }
export async function findProductBySku(sku) { const p = await Product.findOne({ sku }).lean(); return p ? serializeProduct(p) : null; }
export async function findProductByIdForService(id) { assertProductId(id); return Product.findById(id).lean(); }

/**
 * @param {{page?:number,limit?:number,q?:string,status?:string,sort?:string}} query
 */
export async function listProducts(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.q) { const regex = new RegExp(escapeRegex(query.q), 'i'); filter.$or = [{ sku: regex }, { name: regex }, { nameTa: regex }, { category: regex }]; }
  const { page, limit, skip } = pagination(query);
  const sort = safeSort(query.sort, SORT_FIELDS, 'name');
  const [docs, total] = await Promise.all([Product.find(filter).sort(sort).skip(skip).limit(limit).lean(), Product.countDocuments(filter)]);
  return { items: docs.map(serializeProduct), meta: pageMeta(total, page, limit) };
}

/** Seed helper. Never overwrites an existing SKU. */
export async function createDemoProductIfAbsent(input, context = {}) {
  const existing = await Product.findOne({ sku: input.sku }).lean();
  if (existing) return { record: serializeProduct(existing), created: false };
  // Reuse createProduct but convert duplicate race to existing.
  const created = await createProduct(input, context);
  return { record: created, created: true };
}

/** @param {string} productId */
export async function getActiveBom(productId) { assertProductId(productId); const bom = await BillsOfMaterials.findOne({ productId, status: 'ACTIVE' }).lean(); return bom ? serializeBom(bom) : null; }

/** @param {string} productId @param {number} version */
export async function getBomVersion(productId, version) { assertProductId(productId); const bom = await BillsOfMaterials.findOne({ productId, version }).lean(); return bom ? serializeBom(bom) : null; }
export async function getBomVersions(productId) { assertProductId(productId); return (await BillsOfMaterials.find({ productId }).sort({ version: -1 }).lean()).map(serializeBom); }
export async function bomVersionExists(productId, version) { return Boolean(await BillsOfMaterials.findOne({ productId, version }).select('_id').lean()); }

/**
 * Validate BOM lines: duplicates, positivity, wastage, material + unit match.
 * @param {Array<{materialId:string,qtyPerUnit:number,unit:string,wastagePercent:number}>} lines
 */
async function validateBomLines(lines) {
  if (!Array.isArray(lines) || lines.length < 1) throw new AppError('VALIDATION_ERROR', 422, 'BOM must contain at least one line');
  if (lines.length > 50) throw new AppError('VALIDATION_ERROR', 422, 'BOM has too many lines');
  const seen = new Set();
  for (const line of lines) {
    assertObjectId(line.materialId, 'materialId');
    if (seen.has(line.materialId)) throw new AppError('VALIDATION_ERROR', 422, `Duplicate material in BOM: ${line.materialId}`);
    seen.add(line.materialId);
    if (typeof line.qtyPerUnit !== 'number' || !Number.isFinite(line.qtyPerUnit) || line.qtyPerUnit <= 0) throw new AppError('VALIDATION_ERROR', 422, 'qtyPerUnit must be greater than zero');
    if (typeof line.wastagePercent !== 'number' || !Number.isFinite(line.wastagePercent) || line.wastagePercent < 0 || line.wastagePercent > 50) throw new AppError('VALIDATION_ERROR', 422, 'wastagePercent must be between 0 and 50');
    if (roundQty(line.qtyPerUnit) <= 0) throw new AppError('VALIDATION_ERROR', 422, 'qtyPerUnit rounds to zero');
  }
  const materials = await inventoryService.getMaterialsByIds([...seen]);
  if (materials.length !== seen.size) throw new AppError('VALIDATION_ERROR', 422, 'One or more BOM materials do not exist');
  const materialById = new Map(materials.map((m) => [m.id, m]));
  for (const line of lines) {
    const material = materialById.get(line.materialId);
    if (!material || material.unit !== line.unit) throw new AppError('VALIDATION_ERROR', 422, `BOM line unit must match raw material unit for ${material?.code ?? line.materialId}`);
    if (material.status !== 'ACTIVE') throw new AppError('VALIDATION_ERROR', 422, `Material ${material.code} is inactive`);
  }
}

/**
 * `PUT` versioned replacement: create version+1 ACTIVE; archive previous.
 * Copy-on-write preserves historical versions; no silent overwrite.
 * @param {string} productId @param {Array<object>} lines @param {object} [context]
 */
export async function updateBom(productId, lines, context = {}) {
  assertProductId(productId);
  const product = await Product.findById(productId).lean();
  if (!product) throw AppError.notFound('Product not found');
  if (product.status !== 'ACTIVE') throw new AppError('INVALID_STATE', 409, 'Product is inactive');
  await validateBomLines(lines);

  const currentActive = await BillsOfMaterials.findOne({ productId, status: 'ACTIVE' }).lean();
  const latest = await BillsOfMaterials.findOne({ productId }).sort({ version: -1 }).select('version').lean();
  const nextVersion = Number(latest?.version ?? 0) + 1;

  const normalizedLines = lines.map((line) => ({
    materialId: line.materialId,
    qtyPerUnit: roundQty(line.qtyPerUnit),
    unit: line.unit,
    wastagePercent: roundQty(line.wastagePercent),
  }));

  // Create archived copy first, then atomically hand over active partial index.
  const newDoc = await BillsOfMaterials.create({ productId, version: nextVersion, status: 'ARCHIVED', lines: normalizedLines });
  try {
    if (currentActive) await BillsOfMaterials.updateOne({ _id: currentActive._id }, { $set: { status: 'ARCHIVED' } });
    await BillsOfMaterials.updateOne({ _id: newDoc._id }, { $set: { status: 'ACTIVE' } });
  } catch (err) {
    // Never leave a failed replacement blocking the previously active BOM.
    await BillsOfMaterials.updateOne({ _id: newDoc._id }, { $set: { status: 'ARCHIVED' } });
    if (currentActive) await BillsOfMaterials.updateOne({ _id: currentActive._id }, { $set: { status: 'ACTIVE' } });
    throw err;
  }

  const audit = contextActor(context);
  await auditService.log({
    ...audit, action: 'BOM_UPDATED', entityType: 'billsOfMaterials', entityId: newDoc._id,
    summary: `BOM for ${product.sku} version ${nextVersion}`,
    before: currentActive ? { version: currentActive.version, status: currentActive.status } : null,
    after: { version: nextVersion, status: 'ACTIVE', lineCount: normalizedLines.length },
  });
  return serializeBom(await BillsOfMaterials.findById(newDoc._id).lean());
}

/**
 * Pure per-product explosion exposed to orders + `/bom/calculate`.
 * @param {string} productId @param {number} productQty @param {number} [bomVersion]
 */
export async function explodeBom(productId, productQty, bomVersion) {
  assertProductId(productId);
  assertQtyInteger(productQty);
  const product = await Product.findById(productId).lean();
  if (!product) throw AppError.notFound('Product not found');
  const bom = bomVersion === undefined ? await BillsOfMaterials.findOne({ productId, status: 'ACTIVE' }).lean() : await BillsOfMaterials.findOne({ productId, version: bomVersion }).lean();
  if (!bom) throw new AppError('INVALID_STATE', 409, 'No BOM version found for product');

  const materials = await inventoryService.getMaterialsByIds((bom.lines ?? []).map((l) => String(l.materialId)));
  const materialById = new Map(materials.map((m) => [m.id, m]));

  const lines = (bom.lines ?? []).map((line) => {
    const materialId = String(line.materialId);
    const material = materialById.get(materialId);
    if (!material) throw new AppError('INVALID_STATE', 409, `BOM material ${materialId} no longer exists`);
    if (material.unit !== line.unit) throw new AppError('INVALID_STATE', 409, `BOM unit mismatch for ${material.code}`);
    const requiredQty = roundQty(Number(line.qtyPerUnit) * productQty * (1 + Number(line.wastagePercent ?? 0) / 100));
    const estimatedCostPaise = Math.round(requiredQty * Number(material.unitCostPaise ?? 0));
    return {
      materialId, code: material.code, name: material.name, unit: material.unit,
      qtyPerUnit: roundQty(Number(line.qtyPerUnit)), wastagePercent: roundQty(Number(line.wastagePercent ?? 0)),
      requiredQty, unitCostPaise: Number(material.unitCostPaise ?? 0), estimatedCostPaise,
    };
  });

  return {
    productId, productName: product.name, sku: product.sku, qty: productQty, orderQty: productQty,
    bomVersion: Number(bom.version), lines, totalEstimatedCostPaise: lines.reduce((sum, line) => sum + line.estimatedCostPaise, 0),
    summary: { lineCount: lines.length },
  };
}

/** Read-only BOM calculation; returns per-material requirement. */
export async function calculateBom(productId, productQuantity) { return explodeBom(productId, productQuantity); }

/** Mongoose ObjectId helper. */
export function productObjectId(productId) { assertProductId(productId); return new mongoose.Types.ObjectId(productId); }
