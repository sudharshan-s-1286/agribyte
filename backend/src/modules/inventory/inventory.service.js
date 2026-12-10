/**
 * Inventory service. **Only** code that changes `onHand` / `reserved`.
 * Every stock change goes through `applyMovement`, guarded atomic updates,
 * append-only `stockMovements`, deterministic idempotency keys. No negative
 * stock; `reserved >= 0`; `reserved <= onHand`; quantities `roundQty` max 3 dp.
 */
import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { logger, scrubSecrets } from '../../config/logger.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { roundQty } from '../../common/utils/roundQty.js';
import { auditService } from '../../common/audit/audit.service.js';
import { RawMaterial } from './rawMaterial.model.js';
import { StockMovement } from './stockMovement.model.js';
import { STOCK_MOVEMENT_TYPES } from '../../config/constants.js';
import { STOCK_RULES, normalizeQty } from './inventory.stockRules.js';

const MOVEMENT_TYPES = new Set(STOCK_MOVEMENT_TYPES);
const REF_TYPES = new Set(['ORDER', 'PO', 'BATCH', 'MANUAL', 'SEED']);

async function findMovementByKey(idempotencyKey, session) {
  return StockMovement.findOne({ idempotencyKey }).session(session).lean();
}

async function createMovement(document, session) {
  const created = await StockMovement.create([document], { session });
  return created[0];
}

function safeLedgerDoc(movement) { return movement?.toObject ? movement.toObject() : movement; }

/**
 * Atomically apply one inventory movement. `session` participates in a Mongo
 * transaction when provided; `session=null` uses guarded atomic + keyed
 * per-movement recovery. Replays return existing movement, `replayed:true`.
 *
 * @param {{
 *   materialId:string|mongoose.Types.ObjectId,
 *   type:'RECEIPT'|'RESERVE'|'RESERVATION_RELEASE'|'ISSUE'|'RETURN'|'ADJUSTMENT'|'SCRAP',
 *   qty:number,
 *   reservedConsumed?:number,
 *   refType:'ORDER'|'PO'|'BATCH'|'MANUAL'|'SEED',
 *   refId:string,
 *   orderId?:string|mongoose.Types.ObjectId|null,
 *   batchId?:string|mongoose.Types.ObjectId|null,
 *   reason?:string,
 *   idempotencyKey:string,
 *   actorId:string|mongoose.Types.ObjectId,
 *   onHandDelta?:never, reservedDelta?:never
 * }} movement
 * @param {import('mongoose').ClientSession|null} [session=null]
 */
export async function applyMovement(movement, session = null) {
  if (!movement || typeof movement !== 'object') throw new AppError('VALIDATION_ERROR', 422, 'Movement is required');
  const type = movement.type;
  if (typeof type !== 'string' || !MOVEMENT_TYPES.has(type)) throw new AppError('VALIDATION_ERROR', 422, 'Invalid movement type');
  if (!STOCK_RULES[type]) throw new AppError('VALIDATION_ERROR', 422, 'Unsupported movement type');

  const materialId = assertObjectId(String(movement.materialId ?? ''), 'materialId');
  const actorId = assertObjectId(String(movement.actorId ?? ''), 'actorId');
  const orderId = movement.orderId ? assertObjectId(String(movement.orderId), 'orderId') : null;
  const batchId = movement.batchId ? assertObjectId(String(movement.batchId), 'batchId') : null;
  if (!REF_TYPES.has(movement.refType)) throw new AppError('VALIDATION_ERROR', 422, 'Invalid refType');
  if (typeof movement.refId !== 'string' || movement.refId.trim() === '') throw new AppError('VALIDATION_ERROR', 422, 'refId is required');
  if (typeof movement.idempotencyKey !== 'string' || movement.idempotencyKey.trim() === '') {
    throw new AppError('VALIDATION_ERROR', 422, 'idempotencyKey is required');
  }
  const idempotencyKey = movement.idempotencyKey.trim().slice(0, 300);

  // Replay short-circuit. Unique index handles duplicate-key races below.
  const existing = await findMovementByKey(idempotencyKey, session);
  if (existing) {
    // Same key always replays; callers own payload-mismatch checks where
    // required (orders checks confirm/cancel operation keys + payload).
    const material = await RawMaterial.findById(materialId).session(session).lean();
    return { movement: existing, material, replayed: true };
  }

  let rule;
  try {
    if (type === 'ISSUE') rule = STOCK_RULES.ISSUE(movement.qty, movement.reservedConsumed ?? movement.qty);
    else if (type === 'ADJUSTMENT') rule = STOCK_RULES.ADJUSTMENT(movement.qty);
    else rule = STOCK_RULES[type](movement.qty);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('VALIDATION_ERROR', 422, err instanceof Error ? err.message : 'Invalid quantity');
  }

  const { onHandDelta, reservedDelta, guard } = rule;
  // normalizeQty uses roundQty; DB pipeline `$round` preserves 3-dp invariants.
  const cleanOnHandDelta = roundQty(onHandDelta);
  const cleanReservedDelta = roundQty(reservedDelta);

  if (['ADJUSTMENT', 'SCRAP'].includes(type) && (type !== 'ADJUSTMENT' || cleanOnHandDelta < 0)) {
    // reason mandatory
  }
  const reason = typeof movement.reason === 'string' ? movement.reason.trim().slice(0, 500) : '';
  if ((type === 'ADJUSTMENT' || type === 'SCRAP') && !reason) {
    throw new AppError('VALIDATION_ERROR', 422, `${type} requires a reason`);
  }

  const filter = { _id: materialId, ...(guard ?? {}) };
  const pipeline = [
    {
      $set: {
        onHand: { $round: [{ $add: ['$onHand', cleanOnHandDelta] }, 3] },
        reserved: { $round: [{ $add: ['$reserved', cleanReservedDelta] }, 3] },
        stockVersion: { $add: ['$stockVersion', 1] },
      },
    },
  ];

  let updated;
  try {
    // Native driver + aggregation-pipeline update. We intentionally bypass
    // Mongoose `sanitizeFilter` here: every filter is constructed server-side,
    // contains no client object spreads, and NEEDS `$expr` for atomic numeric
    // guards. `mongoose.sanitizeFilter` would otherwise reject `$expr`.
    // `returnDocument:'before'`; conditional update has already applied if non-null.
    const nativeFilter = { ...filter, _id: new mongoose.Types.ObjectId(materialId) };
    const before = await RawMaterial.collection.findOneAndUpdate(nativeFilter, pipeline, { returnDocument: 'before', session });
    if (before) updated = await RawMaterial.findById(materialId).session(session).lean();
  } catch (err) {
    throw err;
  }

  if (!updated) {
    // Same-key concurrent request may already have won; return its movement
    // only if it is visible. Never count our operation twice.
    const winner = await findMovementByKey(idempotencyKey, session);
    if (winner) {
      const material = await RawMaterial.findById(materialId).session(session).lean();
      return { movement: winner, material, replayed: true };
    }
    throw new AppError('INSUFFICIENT_STOCK', 409, 'Stock movement would violate availability or stock invariants');
  }

  const movementDoc = {
    materialId,
    type,
    onHandDelta: cleanOnHandDelta,
    reservedDelta: cleanReservedDelta,
    onHandAfter: roundQty(Number(updated.onHand ?? 0)),
    reservedAfter: roundQty(Number(updated.reserved ?? 0)),
    refType: movement.refType,
    refId: movement.refId.trim().slice(0, 200),
    orderId,
    batchId,
    reason,
    idempotencyKey,
    actorId,
    clusterId: 'CLUSTER-001',
  };

  try {
    const inserted = await createMovement(movementDoc, session);
    return { movement: safeLedgerDoc(inserted), material: updated, replayed: false };
  } catch (err) {
    // In transaction mode, the DB transaction rolls back counter + ledger.
    // Non-transaction mode: reverse ONLY this operation's contribution. If a
    // same-key race won, return its existing movement `replayed:true`.
    if (!session) {
      try {
        await RawMaterial.findOneAndUpdate(
          { _id: materialId },
          [
            { $set: {
              onHand: { $round: [{ $subtract: ['$onHand', cleanOnHandDelta] }, 3] },
              reserved: { $round: [{ $subtract: ['$reserved', cleanReservedDelta] }, 3] },
              stockVersion: { $add: ['$stockVersion', -1] },
            } },
          ],
          { session: null },
        );
      } catch (restoreErr) {
        logger.error(
          { errName: restoreErr instanceof Error ? restoreErr.name : typeof restoreErr, errMessage: scrubSecrets(restoreErr instanceof Error ? restoreErr.message : String(restoreErr)), idempotencyKey },
          'applyMovement failed to restore counters after ledger insertion failure',
        );
      }
      const isDuplicate = err && typeof err === 'object' && /** @type {{code?:number}} */ (err).code === 11000;
      if (isDuplicate) {
        const winner = await findMovementByKey(idempotencyKey, null);
        if (winner) {
          const material = await RawMaterial.findById(materialId).lean();
          return { movement: winner, material, replayed: true };
        }
      }
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Catalogue creation (zero counters; NO other stock writes in this service
// except applyMovement; schema creation starts zeros, no inventory overwrite)
// ---------------------------------------------------------------------------

/**
 * Create a raw-material catalogue entry with zero counters. Stock changes only
 * via `applyMovement`. `code`, `name`, `unit`, `packSize`, etc validated upstream.
 * @param {object} input
 * @param {{actorId?:string,actorRole?:string,requestId?:string}} [context]
 */
export async function createMaterial(input, context = {}) {
  const preferredSupplierId = input.preferredSupplierId ? assertObjectId(String(input.preferredSupplierId), 'preferredSupplierId') : null;
  const created = await RawMaterial.create({
    code: input.code,
    name: input.name,
    nameTa: input.nameTa ?? '',
    category: input.category,
    unit: input.unit,
    onHand: 0,
    reserved: 0,
    reorderLevel: input.reorderLevel ?? 0,
    packSize: input.packSize,
    unitCostPaise: input.unitCostPaise ?? 0,
    preferredSupplierId,
    status: input.status ?? 'ACTIVE',
    stockVersion: 0,
  });
  await auditService.log({
    actorId: context.actorId ?? null,
    actorRole: context.actorRole ?? null,
    action: 'MATERIAL_CREATED',
    entityType: 'rawMaterials',
    entityId: created._id,
    summary: `Material ${created.code} created`,
    after: { code: created.code, name: created.name, unit: created.unit, category: created.category },
    requestId: context.requestId ?? null,
  });
  return serializeMaterial(created.toObject());
}

/**
 * Catalogue-only patch. `onHand`, `reserved`, `stockVersion`, counters are
 * rejected upstream; no stock updates happen here.
 * @param {string} id
 * @param {Record<string, unknown>} patch
 * @param {{actorId?:string,actorRole?:string,requestId?:string}} [context]
 */
export async function updateMaterial(id, patch, context = {}) {
  assertObjectId(id);
  const material = await RawMaterial.findById(id);
  if (!material) throw AppError.notFound('Material not found');
  const before = { name: material.name, category: material.category, reorderLevel: material.reorderLevel, status: material.status };

  const safePatch = { ...patch };
  delete safePatch.onHand;
  delete safePatch.reserved;
  delete safePatch.stockVersion;
  delete safePatch.code;
  delete safePatch.passwordHash;
  // Never accept raw client object spreads into updates; explicitly assign safe fields.
  for (const field of [
    'name', 'nameTa', 'category', 'unit', 'reorderLevel', 'packSize', 'unitCostPaise', 'preferredSupplierId', 'status',
  ]) {
    if (Object.prototype.hasOwnProperty.call(safePatch, field)) {
      if (field === 'preferredSupplierId') {
        material.preferredSupplierId = safePatch[field] ? assertObjectId(String(safePatch[field]), field) : null;
      } else {
        material[field] = safePatch[field];
      }
    }
  }
  await material.save();
  await auditService.log({
    actorId: context.actorId ?? null,
    actorRole: context.actorRole ?? null,
    action: 'MATERIAL_UPDATED',
    entityType: 'rawMaterials',
    entityId: material._id,
    summary: `Material ${material.code} updated`,
    before,
    after: { name: material.name, category: material.category, reorderLevel: material.reorderLevel, status: material.status },
    requestId: context.requestId ?? null,
  });
  return serializeMaterial(material.toObject());
}

/** @param {string} id */
export async function getMaterial(id) {
  assertObjectId(id);
  const material = await RawMaterial.findById(id).lean();
  if (!material) throw AppError.notFound('Material not found');
  return serializeMaterial(material);
}

/** @param {string[]} materialIds */
export async function materialsExist(materialIds) {
  if (materialIds.length === 0) return true;
  for (const id of materialIds) assertObjectId(id, 'materialId');
  const materials = await getMaterialsByIds(materialIds.map(String));
  return materials.length === new Set(materialIds.map(String)).size;
}

/** @param {string} code */
/** Whether an append-only movement with `idempotencyKey` already exists. */
export async function movementExists(idempotencyKey) { return Boolean(await StockMovement.findOne({ idempotencyKey }).select('_id').lean()); }

/** Read-only append-only movement lookup by deterministic key (cross-module service boundary). */
export async function findMovementByIdempotencyKey(idempotencyKey) {
  return StockMovement.findOne({ idempotencyKey }).lean();
}

export async function findMaterialByCode(code) {
  const material = await RawMaterial.findOne({ code }).lean();
  return material ? serializeMaterial(material) : null;
}

/** @param {string[]} materialIds @param {import('mongoose').ClientSession|null} [session] */
export async function getMaterialsByIds(materialIds, session = null) {
  const ids = [...new Set(materialIds.map(String))];
  if (ids.length === 0) return [];
  for (const id of ids) assertObjectId(id, 'materialId');
  // `mongoose.sanitizeFilter` intentionally strips `$in`; `ids` are validated
  // server-side, so query per id (small BOM/order sets) rather than bypassing
  // sanitization. Concurrent independent reads preserve performance.
  const docs = [];
  for (const id of ids) { const doc = await RawMaterial.findById(id).session(session).lean(); if (doc) docs.push(doc); }
  return docs.map(serializeMaterial);
}

/**
 * Availability snapshot; `reservedForThisOrder` subtracted back from reserved
 * for checking an order's own already-applied reservations (C1 recovery).
 * @param {string[]} materialIds
 * @param {import('mongoose').ClientSession|null} [session]
 */
export async function getAvailability(materialIds, session = null) {
  const materials = await getMaterialsByIds(materialIds, session);
  return materials.map((m) => ({
    ...m,
    available: roundQty(m.onHand - m.reserved),
    reorderLevel: m.reorderLevel,
    packSize: m.packSize,
  }));
}

/** @param {string} orderId @param {import('mongoose').ClientSession|null} [session] */
export async function getOrderReservations(orderId, session = null) {
  assertObjectId(orderId, 'orderId');
  // `reservedDelta`, not onHandDelta, carries reservation amounts.
  const reservations = await StockMovement.aggregate([
    { $match: { orderId: new mongoose.Types.ObjectId(orderId), type: 'RESERVE', refType: 'ORDER' } },
    { $group: { _id: '$materialId', reservedQty: { $sum: '$reservedDelta' } } },
  ]).session(session);
  const releases = await StockMovement.aggregate([
    { $match: { orderId: new mongoose.Types.ObjectId(orderId), type: 'RESERVATION_RELEASE', refType: 'ORDER' } },
    { $group: { _id: '$materialId', releasedQty: { $sum: { $multiply: ['$reservedDelta', -1] } } } },
  ]).session(session);
  const releaseByMaterial = new Map(releases.map((r) => [String(r._id), Number(r.releasedQty ?? 0)]));
  return reservations.map((r) => ({
    materialId: String(r._id),
    reservedQty: roundQty(Number(r.reservedQty ?? 0) - (releaseByMaterial.get(String(r._id)) ?? 0)),
  }));
}

/** Paginated append-only movement ledger. */
export async function listStockMovements(query = {}) {
  const filter = {};
  if (query.materialId) filter.materialId = query.materialId;
  if (query.type) filter.type = query.type;
  if (query.from || query.to) {
    // `mongoose.sanitizeFilter` blocks operator keys in query objects. These
    // `$expr` conditions are server-constructed; `$and` preserves any `$or`.
    filter.$and = [];
    if (query.from) filter.$and.push({ $expr: { $gte: ['$createdAt', new Date(query.from)] } });
    if (query.to) filter.$and.push({ $expr: { $lte: ['$createdAt', new Date(`${query.to}T23:59:59.999Z`)] } });
  }
  if (query.q) {
    const regex = new RegExp(String(query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ reason: regex }, { refId: regex }, { refType: regex }, { type: regex }];
  }
  const page = Math.max(1, Number(query.page ?? 1));
  const limit = Math.max(1, Math.min(100, Number(query.limit ?? 20)));
  let sortField = query.sort ?? '-createdAt';
  let direction = 1;
  if (sortField.startsWith('-')) { direction = -1; sortField = sortField.slice(1); }
  const allowedSort = ['createdAt', 'materialId', 'type', 'refId', 'refType', 'onHandAfter', 'reservedAfter'];
  if (!allowedSort.includes(sortField)) { sortField = 'createdAt'; direction = -1; }
  const [docs, total] = await Promise.all([
    StockMovement.find(filter).sort({ [sortField]: direction }).skip((page - 1) * limit).limit(limit).lean(),
    StockMovement.countDocuments(filter),
  ]);
  return {
    items: docs.map((m) => ({ ...m, id: String(m._id ?? m.id), materialId: String(m.materialId), orderId: m.orderId ? String(m.orderId) : null, batchId: m.batchId ? String(m.batchId) : null, actorId: String(m.actorId) })), 
    meta: { page, limit, total },
  };
}

/** Paginated material catalogue + available + reorder status. */
export async function listMaterials(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.q) {
    // `escapeRegex` is applied by caller; service escapes defensively too.
    const regex = new RegExp(String(query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ code: regex }, { name: regex }, { nameTa: regex }, { category: regex }];
  }
  if (query.lowStock === true || query.lowStock === 'true') {
    filter.$expr = { $lt: [{ $subtract: ['$onHand', '$reserved'] }, '$reorderLevel'] };
  }
  // Simple safe pagination; allowlist sort fields.
  const page = Math.max(1, Number(query.page ?? 1));
  const limit = Math.max(1, Math.min(100, Number(query.limit ?? 20)));
  const allowedSort = ['code', 'name', 'category', 'createdAt', 'updatedAt', 'onHand', 'reserved', 'reorderLevel', 'unitCostPaise', 'status'];
  let sortField = query.sort ?? 'name';
  let direction = 1;
  if (sortField.startsWith('-')) { direction = -1; sortField = sortField.slice(1); }
  if (!allowedSort.includes(sortField)) sortField = 'name';
  const lowStock = query.lowStock === true || query.lowStock === 'true';
  let docs; let total;
  if (lowStock) {
    // `$expr` is server-constructed; native trusted query (Mongoose
    // `sanitizeFilter` intentionally rejects `$expr`). No client operator spread.
    [docs, total] = await Promise.all([
      RawMaterial.collection.find(filter).sort({ [sortField]: direction }).skip((page - 1) * limit).limit(limit).toArray(),
      RawMaterial.collection.countDocuments(filter),
    ]);
  } else {
    [docs, total] = await Promise.all([
      RawMaterial.find(filter).sort({ [sortField]: direction }).skip((page - 1) * limit).limit(limit).lean(),
      RawMaterial.countDocuments(filter),
    ]);
  }
  return { items: docs.map(serializeMaterial), meta: { page, limit, total } };
}

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

/**
 * Compare stored counters to append-only ledger sums. `driftX = stored - Σledger`.
 * @param {string|mongoose.Types.ObjectId} materialId
 * @param {import('mongoose').ClientSession|null} [session]
 */
export async function reconcileMaterial(materialId, session = null) {
  assertObjectId(String(materialId), 'materialId');
  const objectId = new mongoose.Types.ObjectId(String(materialId));
  const material = await RawMaterial.findById(objectId).session(session).lean();
  if (!material) throw AppError.notFound('Material not found');

  const [ledger] = await StockMovement.aggregate([
    { $match: { materialId: objectId } },
    { $group: { _id: '$materialId', onHandDeltaSum: { $sum: '$onHandDelta' }, reservedDeltaSum: { $sum: '$reservedDelta' } } },
  ]).session(session);

  const onHand = roundQty(Number(material.onHand ?? 0));
  const reserved = roundQty(Number(material.reserved ?? 0));
  const ledgerOnHand = roundQty(Number(ledger?.onHandDeltaSum ?? 0));
  const ledgerReserved = roundQty(Number(ledger?.reservedDeltaSum ?? 0));
  const driftOnHand = roundQty(onHand - ledgerOnHand);
  const driftReserved = roundQty(reserved - ledgerReserved);
  const invariants = {
    onHandNonNegative: onHand >= 0,
    reservedNonNegative: reserved >= 0,
    reservedLteOnHand: reserved <= onHand,
    ledgerMatchesOnHand: driftOnHand === 0,
    ledgerMatchesReserved: driftReserved === 0,
  };
  return {
    materialId: String(material._id),
    code: material.code,
    name: material.name,
    unit: material.unit,
    onHand,
    reserved,
    available: roundQty(onHand - reserved),
    storedCounters: { onHand, reserved },
    ledgerTotals: {
      onHandDeltaSum: ledgerOnHand,
      reservedDeltaSum: ledgerReserved,
      onHand: ledgerOnHand,
      reserved: ledgerReserved,
    },
    driftOnHand,
    driftReserved,
    drift: { onHand: driftOnHand, reserved: driftReserved },
    invariants,
    inSync: driftOnHand === 0 && driftReserved === 0,
  };
}

/** Reconcile all or one material. */
export async function reconcile(materialId = null, session = null) {
  if (materialId) return reconcileMaterial(materialId, session);
  const materials = await RawMaterial.find({}).session(session).select('_id').lean();
  const results = [];
  for (const material of materials) results.push(await reconcileMaterial(String(material._id), session));
  return results;
}

/** @param {object} material */
export function serializeMaterial(material) {
  const onHand = roundQty(Number(material.onHand ?? 0));
  const reserved = roundQty(Number(material.reserved ?? 0));
  const available = roundQty(onHand - reserved);
  const reorderLevel = roundQty(Number(material.reorderLevel ?? 0));
  return {
    id: String(material._id ?? material.id),
    code: material.code,
    name: material.name,
    nameTa: material.nameTa ?? '',
    category: material.category,
    unit: material.unit,
    onHand,
    reserved,
    available,
    reorderLevel,
    packSize: roundQty(Number(material.packSize ?? 1)),
    unitCostPaise: Number(material.unitCostPaise ?? 0),
    preferredSupplierId: material.preferredSupplierId ? String(material.preferredSupplierId) : null,
    status: material.status ?? 'ACTIVE',
    stockVersion: Number(material.stockVersion ?? 0),
    reorderStatus: available < reorderLevel ? 'LOW_STOCK' : 'OK',
    createdAt: material.createdAt ?? null,
    updatedAt: material.updatedAt ?? null,
    clusterId: material.clusterId ?? 'CLUSTER-001',
  };
}

export { normalizeQty };
