/**
 * M5 production batches + work assignments. Materials are issued once through
 * `inventory.service.applyMovement` (`ISSUE`, consuming the order reservation).
 * The first assignment moves the batch to `IN_PROGRESS`.
 */
import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { roundQty } from '../../common/utils/roundQty.js';
import { nextSequence, padSequence } from '../../common/utils/sequence.js';
import { pagination, pageMeta, escapeRegex, safeSort } from '../../common/utils/pagination.js';
import { withTransaction } from '../../common/utils/withTransaction.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as authService from '../auth/auth.service.js';
import * as ordersService from '../orders/orders.service.js';
import * as productsService from '../masterdata/products.service.js';
import * as inventoryService from '../inventory/inventory.service.js';
import * as artisansService from '../artisans/artisans.service.js';
import { ProductionBatch } from './productionBatch.model.js';
import { WorkAssignment } from './workAssignment.model.js';
import { ProductionEntry } from './productionEntry.model.js';

const SORT_FIELDS = ['batchNo', 'plannedStart', 'status', 'plannedQty', 'createdAt', 'updatedAt'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function todayKey() { return ordersService.dateKeyIST(); }
function actorIdFrom(context = {}) { return context.actor?.id ?? context.actorId ?? null; }
function actorRoleFrom(context = {}) { return context.actor?.role ?? context.actorRole ?? null; }

function verifiedTaskObject(value) {
  if (!value) return {};
  if (value instanceof Map) return Object.fromEntries([...value.entries()].map(([k, v]) => [k, roundQty(Number(v ?? 0))]));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, roundQty(Number(v ?? 0))]));
}

/** @param {object} doc */
export function serializeBatch(doc) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    batchNo: raw.batchNo,
    orderId: String(raw.orderId),
    orderNo: raw.orderNo ?? '',
    lineNo: Number(raw.lineNo),
    productId: String(raw.productId),
    sku: raw.sku ?? '',
    productName: raw.productName ?? '',
    routing: (raw.routing ?? [])
      .map((r) => ({ taskCode: r.taskCode, sequence: Number(r.sequence) }))
      .sort((a, b) => a.sequence - b.sequence),
    plannedQty: Number(raw.plannedQty),
    status: raw.status,
    supervisorId: raw.supervisorId ? String(raw.supervisorId) : null,
    plannedStart: raw.plannedStart,
    startedAt: raw.startedAt ?? null,
    closedAt: raw.closedAt ?? null,
    materialsIssued: (raw.materialsIssued ?? []).map((m) => ({
      materialId: String(m.materialId),
      code: m.code ?? '',
      qty: roundQty(Number(m.qty ?? 0)),
      movementIds: (m.movementIds ?? []).map(String),
    })),
    progress: {
      verifiedByTask: verifiedTaskObject(raw.progress?.verifiedByTask),
      inspectedQty: Number(raw.progress?.inspectedQty ?? 0),
      acceptedQty: Number(raw.progress?.acceptedQty ?? 0),
      rejectedQty: Number(raw.progress?.rejectedQty ?? 0),
      reworkOutstandingQty: Number(raw.progress?.reworkOutstandingQty ?? 0),
      scrapQty: Number(raw.progress?.scrapQty ?? 0),
    },
    statusHistory: raw.statusHistory ?? [],
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

async function allocateBatchNo() {
  for (;;) {
    const seq = await nextSequence('productionBatch');
    const batchNo = `BATCH-${padSequence(seq, 4)}`;
    if (!(await ProductionBatch.exists({ batchNo }))) return batchNo;
  }
}

/**
 * @param {object} input `{orderId,lineNo,plannedQty,plannedStart,supervisorId}`
 * @param {object} [context]
 */
export async function createBatch(input, context = {}) {
  const order = await ordersService.getOrder(input.orderId);
  if (!['READY_FOR_PRODUCTION', 'IN_PRODUCTION'].includes(order.status)) {
    throw new AppError('INVALID_STATE', 409, `Order must be READY_FOR_PRODUCTION or IN_PRODUCTION; current status ${order.status}`);
  }
  const line = (order.lines ?? []).find((l) => l.lineNo === input.lineNo);
  if (!line) throw new AppError('VALIDATION_ERROR', 422, `Order line ${input.lineNo} not found`);

  if (!Number.isInteger(input.plannedQty) || input.plannedQty < 1) {
    throw new AppError('VALIDATION_ERROR', 422, 'plannedQty must be an integer >= 1');
  }
  const allocated = await ProductionBatch.aggregate([
    { $match: { orderId: new mongoose.Types.ObjectId(order.id), lineNo: input.lineNo, status: { $ne: 'CANCELLED' } } },
    { $group: { _id: null, total: { $sum: '$plannedQty' } } },
  ]);
  const alreadyPlanned = Number(allocated[0]?.total ?? 0);
  const remaining = Number(line.qty) - alreadyPlanned;
  if (input.plannedQty > remaining) {
    throw new AppError('VALIDATION_ERROR', 422, `plannedQty exceeds remaining line quantity (${remaining})`);
  }

  const actorId = actorIdFrom(context);
  const actorRole = actorRoleFrom(context);
  let resolvedSupervisorId = input.supervisorId ?? null;
  if (!resolvedSupervisorId && actorRole === 'SUPERVISOR' && actorId) {
    resolvedSupervisorId = String(actorId);
  }
  if (resolvedSupervisorId) {
    const supervisor = await authService.findActiveUserForAuth(String(resolvedSupervisorId));
    if (!supervisor) throw new AppError('VALIDATION_ERROR', 422, 'supervisorId must be an active user');
    if (supervisor.role !== 'SUPERVISOR') throw new AppError('VALIDATION_ERROR', 422, 'supervisorId must reference an active SUPERVISOR user');
  } else if (actorRole === 'ADMIN' || actorRole === 'MANAGER') {
    throw new AppError('VALIDATION_ERROR', 422, 'supervisorId is required');
  }

  const product = await productsService.getProduct(String(line.productId));
  const routing = [...(product.routing ?? [])]
    .map((r) => ({ taskCode: r.taskCode, sequence: Number(r.sequence) }))
    .sort((a, b) => a.sequence - b.sequence);
  if (routing.length === 0) {
    throw new AppError('INVALID_STATE', 409, 'Product has no routing tasks configured');
  }

  const batchNo = await allocateBatchNo();
  const created = await ProductionBatch.create({
    batchNo,
    orderId: order.id,
    orderNo: order.orderNo,
    lineNo: input.lineNo,
    productId: line.productId,
    sku: line.sku,
    productName: line.productName,
    routing,
    plannedQty: input.plannedQty,
    status: 'PLANNED',
    supervisorId: resolvedSupervisorId,
    plannedStart: input.plannedStart,
    progress: { verifiedByTask: new Map() },
    statusHistory: [{ from: 'PLANNED', to: 'PLANNED', at: new Date(), by: actorId, reason: 'Batch created' }],
  });

  await auditService.log({
    actorId,
    actorRole: actorRoleFrom(context),
    action: 'BATCH_CREATED',
    entityType: 'productionBatches',
    entityId: created._id,
    summary: `Batch ${created.batchNo} created for ${order.orderNo}`,
    after: { batchNo, orderNo: order.orderNo, lineNo: input.lineNo, plannedQty: input.plannedQty },
    requestId: context.requestId ?? null,
  });

  return serializeBatch(created);
}

/** @param {string} id */
export async function getBatch(id, options = {}) {
  assertObjectId(id);
  const batch = await ProductionBatch.findById(id).lean();
  if (!batch) throw AppError.notFound('Batch not found');
  if (options.artisanId) {
    const owned = await WorkAssignment.exists({ batchId: id, artisanId: options.artisanId });
    if (!owned) throw AppError.notFound('Batch not found');
  }
  const assignments = await WorkAssignment.find({ batchId: id }).sort({ createdAt: 1 }).lean();
  const entries = await ProductionEntry.find({ batchId: id }).sort({ createdAt: 1 }).lean();
  const serialized = serializeBatch(batch);
  if (!serialized.routing || serialized.routing.length === 0) {
    const product = await productsService.getProduct(String(batch.productId));
    serialized.routing = [...(product.routing ?? [])]
      .map((r) => ({ taskCode: r.taskCode, sequence: Number(r.sequence) }))
      .sort((a, b) => a.sequence - b.sequence);
    if (serialized.routing.length === 0) {
      throw new AppError('INVALID_STATE', 409, 'Product routing missing for batch');
    }
  }
  return {
    ...serialized,
    assignments: assignments.map(serializeAssignment),
    entries: entries.map(serializeEntry),
  };
}

/** @param {object} query */
export async function listBatches(query = {}, options = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.orderId) filter.orderId = query.orderId;
  const { page, limit, skip } = pagination(query);
  if (options.artisanId) {
    const batchIds = await WorkAssignment.find({ artisanId: options.artisanId }).distinct('batchId');
    if (batchIds.length === 0) return { items: [], meta: pageMeta(0, page, limit) };
    // `sanitizeFilter` wraps field-level operators (`_id: { $in }`) in `$eq` (→ CastError → 422)
    // and rejects top-level `$expr`, so match plain `_id` equalities; `$and` keeps the `q` `$or`.
    filter.$and = [{ $or: batchIds.map((id) => ({ _id: id })) }];
  }
  if (query.q) {
    const regex = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ batchNo: regex }, { orderNo: regex }, { sku: regex }, { productName: regex }];
  }
  const sort = safeSort(query.sort, SORT_FIELDS, '-createdAt');
  const [docs, total] = await Promise.all([
    ProductionBatch.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    ProductionBatch.countDocuments(filter),
  ]);
  return { items: docs.map(serializeBatch), meta: pageMeta(total, page, limit) };
}

/**
 * Issue BOM materials for `plannedQty`, consuming the order reservation.
 * Idempotent; transitions batch PLANNED→MATERIAL_ISSUED and order→IN_PRODUCTION.
 * @param {string} batchId
 * @param {{idempotencyKey:string, actorId?:string|null, actorRole?:string|null, requestId?:string|null}} options
 */
export async function issueMaterials(batchId, options = {}, _retry = 0) {
  assertObjectId(batchId);
  const key = String(options.idempotencyKey ?? '').trim();
  if (!UUID_RE.test(key)) throw new AppError('VALIDATION_ERROR', 422, 'Idempotency-Key must be a valid UUID');
  const actorId = options.actorId ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'actorId is required');
  assertObjectId(String(actorId), 'actorId');
  const payloadHash = createHash('sha256').update(JSON.stringify({ batchId: String(batchId), key })).digest('hex');

  try {
    return await withTransaction(async (session) => {
    let batch = await ProductionBatch.findById(batchId).session(session);
    if (!batch) throw AppError.notFound('Batch not found');

    const keyMatches = batch.issueIdempotencyKey === key;
    if (keyMatches && batch.issuePayloadHash && batch.issuePayloadHash !== payloadHash) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Idempotency key was reused with a different payload');
    }
    if (keyMatches && ['MATERIAL_ISSUED', 'IN_PROGRESS', 'PENDING_QC', 'REWORK', 'QC_PASSED', 'CLOSED'].includes(batch.status)) {
      return issueResponse(batch, true);
    }
    if (keyMatches && batch.issueClaimToken) {
      throw new AppError('ISSUE_IN_PROGRESS', 409, 'Material issue already in progress; retry with the same Idempotency-Key');
    }
    if (!keyMatches && batch.status !== 'PLANNED') {
      throw new AppError('INVALID_STATE', 409, `Only PLANNED batches can issue materials; current status ${batch.status}`);
    }
    if (!keyMatches && batch.issueIdempotencyKey) throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Another issue key was already used');

    const claimFilter = keyMatches
      ? { _id: batch._id, status: 'PLANNED', issueIdempotencyKey: key }
      : { _id: batch._id, status: 'PLANNED', issueIdempotencyKey: null };
    const claimed = await ProductionBatch.findOneAndUpdate(
      claimFilter,
      { $set: { issueIdempotencyKey: key, issuePayloadHash: payloadHash, issueClaimToken: randomUUID(), issueRequestedBy: actorId } },
      { new: true, session },
    );
    if (!claimed) {
      const current = await ProductionBatch.findById(batchId).session(session);
      if (current?.issueIdempotencyKey === key && current.status !== 'PLANNED') return issueResponse(current, true);
      if (current?.issueIdempotencyKey && current.issueIdempotencyKey !== key) {
        throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Another issue is in progress or completed');
      }
      throw new AppError('ISSUE_IN_PROGRESS', 409, 'Material issue already in progress; retry with the same Idempotency-Key');
    }
    batch = claimed;

    const order = await ordersService.getOrder(String(batch.orderId));
    const line = (order.lines ?? []).find((l) => l.lineNo === batch.lineNo);
    if (!line) throw new AppError('INVALID_STATE', 409, 'Order line no longer exists');

    const exploded = await productsService.explodeBom(String(batch.productId), batch.plannedQty, line.bomVersion);
    const issued = [];
    const consumedForOrder = [];
    for (const material of exploded.lines ?? []) {
      const requiredQty = roundQty(Number(material.requiredQty ?? 0));
      if (requiredQty <= 0) continue;
      const planItem = (order.materialPlan ?? []).find((p) => String(p.materialId) === String(material.materialId));
      const reservedRemaining = planItem ? roundQty(Math.max(0, Number(planItem.reservedQty ?? 0) - Number(planItem.issuedQty ?? 0))) : 0;
      const reservedConsumed = roundQty(Math.min(requiredQty, reservedRemaining));
      const result = await inventoryService.applyMovement(
        {
          materialId: String(material.materialId),
          type: 'ISSUE',
          qty: requiredQty,
          reservedConsumed,
          refType: 'BATCH',
          refId: String(batch._id),
          batchId: String(batch._id),
          orderId: String(batch.orderId),
          reason: `Issue materials for ${batch.batchNo}`,
          idempotencyKey: `BATCH:${batch._id}:ISSUE:${String(material.materialId)}`,
          actorId: String(actorId),
        },
        session,
      );
      const movementId = result.movement?._id ?? result.movement?.id;
      batch.materialsIssued.push({
        materialId: material.materialId,
        code: material.code,
        qty: requiredQty,
        movementIds: movementId ? [movementId] : [],
      });
      issued.push({ materialId: String(material.materialId), code: material.code, qty: requiredQty, reservedConsumed });
      if (reservedConsumed > 0) consumedForOrder.push({ materialId: String(material.materialId), qty: reservedConsumed });
    }

    batch.status = 'MATERIAL_ISSUED';
    batch.statusHistory.push({ from: 'PLANNED', to: 'MATERIAL_ISSUED', at: new Date(), by: actorId, reason: 'Materials issued' });
    await batch.save({ session });

    const updatedOrder = await ordersService.recordBatchIssue(String(batch.orderId), {
      consumed: consumedForOrder,
      batchId: String(batch._id),
      actorId,
      actorRole: options.actorRole ?? null,
      requestId: options.requestId ?? null,
      session,
    });

    await auditService.log({
      actorId,
      actorRole: options.actorRole ?? null,
      action: 'BATCH_MATERIALS_ISSUED',
      entityType: 'productionBatches',
      entityId: batch._id,
      summary: `Materials issued for ${batch.batchNo}`,
      before: { status: 'PLANNED' },
      after: { status: 'MATERIAL_ISSUED', issued },
      requestId: options.requestId ?? null,
    });

    return {
      batch: serializeBatch(batch),
      order: updatedOrder,
      issued,
      orderStatus: updatedOrder.status,
      replayed: false,
    };
    });
  } catch (err) {
    if (err instanceof AppError && err.code === 'ISSUE_IN_PROGRESS') {
      if (_retry < 40) {
        await new Promise((resolve) => { setTimeout(resolve, 25); });
        return issueMaterials(batchId, options, _retry + 1);
      }
      throw new AppError('INVALID_STATE', 409, 'Material issue already in progress; retry with the same Idempotency-Key');
    }
    // Non-transaction mode: a concurrent same-key issue may have consumed the
    // reservation counter but not yet written its ledger row. Retry replays it.
    if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK' && _retry < 40) {
      await new Promise((resolve) => { setTimeout(resolve, 25); });
      return issueMaterials(batchId, options, _retry + 1);
    }
    throw err;
  }
}

async function issueResponse(batch, replayed) {
  const issued = (batch.materialsIssued ?? []).map((m) => ({
    materialId: String(m.materialId),
    code: m.code ?? '',
    qty: roundQty(Number(m.qty ?? 0)),
    reservedConsumed: roundQty(Number(m.qty ?? 0)),
  }));
  return { batch: serializeBatch(batch), issued, replayed };
}

function serializeAssignment(doc) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    batchId: String(raw.batchId),
    artisanId: String(raw.artisanId),
    taskCode: raw.taskCode,
    assignedQty: Number(raw.assignedQty),
    status: raw.status,
    assignedBy: raw.assignedBy ? String(raw.assignedBy) : null,
    assignedOnKey: raw.assignedOnKey ?? '',
    createdAt: raw.createdAt ?? null,
  };
}

function serializeEntry(doc) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    entryNo: raw.entryNo,
    batchId: String(raw.batchId),
    assignmentId: String(raw.assignmentId),
    artisanId: String(raw.artisanId),
    taskCode: raw.taskCode,
    workDateKey: raw.workDateKey,
    qty: Number(raw.qty),
    status: raw.status,
    verifiedQty: Number(raw.verifiedQty ?? 0),
    heldQty: Number(raw.heldQty ?? 0),
    scrappedQty: Number(raw.scrappedQty ?? 0),
    wageGeneratedQty: Number(raw.wageGeneratedQty ?? 0),
    rejectReason: raw.rejectReason ?? '',
    createdAt: raw.createdAt ?? null,
  };
}

/**
 * Assign a task to an artisan. Skill match and per-task quantity cap enforced.
 * The first assignment moves `MATERIAL_ISSUED → IN_PROGRESS`.
 * @param {string} batchId
 * @param {{artisanId:string, taskCode:string, assignedQty:number}} input
 * @param {object} [context]
 */
export async function createAssignment(batchId, input, context = {}) {
  assertObjectId(batchId);
  const batch = await ProductionBatch.findById(batchId);
  if (!batch) throw AppError.notFound('Batch not found');
  if (batch.status === 'CANCELLED') throw new AppError('INVALID_STATE', 409, 'Batch is cancelled');
  if (!['MATERIAL_ISSUED', 'IN_PROGRESS'].includes(batch.status)) {
    throw new AppError('INVALID_STATE', 409, `Assignments require MATERIAL_ISSUED or IN_PROGRESS; current status ${batch.status}`);
  }

  const artisan = await artisansService.getArtisanForService(input.artisanId);
  if (artisan.status !== 'ACTIVE') throw new AppError('INVALID_STATE', 409, 'Artisan is inactive');
  if (!(artisan.skills ?? []).includes(input.taskCode)) {
    throw new AppError('VALIDATION_ERROR', 422, `Artisan does not have the ${input.taskCode} skill`);
  }

  const line = await getBatchLine(batch);
  const routingCodes = (line.routing ?? []).map((r) => r.taskCode);
  if (!routingCodes.includes(input.taskCode)) {
    throw new AppError('VALIDATION_ERROR', 422, `Task ${input.taskCode} is not in the product routing`);
  }

  if (!Number.isInteger(input.assignedQty) || input.assignedQty < 1) {
    throw new AppError('VALIDATION_ERROR', 422, 'assignedQty must be an integer >= 1');
  }
  const existing = await WorkAssignment.exists({ batchId, artisanId: input.artisanId, taskCode: input.taskCode });
  if (existing) throw new AppError('DUPLICATE', 409, 'This artisan already has this task on the batch');

  const totals = await WorkAssignment.aggregate([
    { $match: { batchId: new mongoose.Types.ObjectId(String(batchId)), taskCode: input.taskCode, status: { $ne: 'CANCELLED' } } },
    { $group: { _id: null, total: { $sum: '$assignedQty' } } },
  ]);
  const alreadyAssigned = Number(totals[0]?.total ?? 0);
  if (alreadyAssigned + input.assignedQty > batch.plannedQty) {
    throw new AppError('VALIDATION_ERROR', 422, `Assigned quantity exceeds planned quantity for ${input.taskCode} (remaining ${batch.plannedQty - alreadyAssigned})`);
  }

  const actorId = actorIdFrom(context);
  const assignment = await WorkAssignment.create({
    batchId,
    artisanId: input.artisanId,
    taskCode: input.taskCode,
    assignedQty: input.assignedQty,
    status: 'ASSIGNED',
    assignedBy: actorId,
    assignedOnKey: todayKey(),
  });

  if (batch.status === 'MATERIAL_ISSUED') {
    const from = batch.status;
    batch.status = 'IN_PROGRESS';
    batch.startedAt = new Date();
    batch.statusHistory.push({ from, to: 'IN_PROGRESS', at: new Date(), by: actorId, reason: 'First assignment' });
    await batch.save();
  }

  await auditService.log({
    actorId,
    actorRole: actorRoleFrom(context),
    action: 'ASSIGNMENT_CREATED',
    entityType: 'workAssignments',
    entityId: assignment._id,
    summary: `Assigned ${input.assignedQty} ${input.taskCode} to ${artisan.artisanNo}`,
    after: { batchNo: batch.batchNo, artisanNo: artisan.artisanNo, taskCode: input.taskCode, assignedQty: input.assignedQty },
    requestId: context.requestId ?? null,
  });

  return serializeAssignment(assignment);
}

async function getBatchLine(batch) {
  const order = await ordersService.getOrder(String(batch.orderId));
  const line = (order.lines ?? []).find((l) => l.lineNo === batch.lineNo);
  if (!line) throw new AppError('INVALID_STATE', 409, 'Order line no longer exists');
  const product = await productsService.getProduct(String(batch.productId));
  return { ...line, routing: product.routing ?? [] };
}

/** @param {string} batchId @param {{artisanId?:string|null}} [options] */
export async function listAssignments(batchId, options = {}) {
  assertObjectId(batchId);
  const filter = { batchId };
  if (options.artisanId) filter.artisanId = options.artisanId;
  const docs = await WorkAssignment.find(filter).sort({ createdAt: 1 }).lean();
  return docs.map(serializeAssignment);
}

/** Cross-module service check; avoids another module reading this model. */
export async function batchExists(batchId, session = null) {
  assertObjectId(batchId);
  return Boolean(await ProductionBatch.exists({ _id: batchId }).session(session));
}

/** Assignments across batches for one artisan (My Work). */
export async function listAssignmentsForArtisan(artisanId, query = {}) {
  assertObjectId(artisanId);
  const filter = { artisanId };
  if (query.status) filter.status = query.status;
  const { page, limit, skip } = pagination(query);
  const [docs, total] = await Promise.all([
    WorkAssignment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    WorkAssignment.countDocuments(filter),
  ]);
  const items = [];
  for (const doc of docs) {
    const batch = await ProductionBatch.findById(doc.batchId).lean();
    items.push({
      ...serializeAssignment(doc),
      batchNo: batch?.batchNo ?? '',
      batchStatus: batch?.status ?? '',
      sku: batch?.sku ?? '',
      productName: batch?.productName ?? '',
      plannedStart: batch?.plannedStart ?? null,
    });
  }
  return { items, meta: pageMeta(total, page, limit) };
}

/** Batches awaiting initial inspection or reinspection (`PENDING_QC`, `REWORK`). */
export async function listQualityQueue(query = {}) {
  // `sanitizeFilter` wraps field-level operators like `{ status: { $in } }` in
  // `$eq` (→ CastError → 422), so use a top-level `$or` of plain equalities.
  const filter = query.status ? { status: query.status } : { $or: [{ status: 'PENDING_QC' }, { status: 'REWORK' }] };
  const { page, limit, skip } = pagination(query);
  const [docs, total] = await Promise.all([
    ProductionBatch.find(filter).sort({ updatedAt: 1 }).skip(skip).limit(limit).lean(),
    ProductionBatch.countDocuments(filter),
  ]);
  return { items: docs.map(serializeBatch), meta: pageMeta(total, page, limit) };
}

/**
 * Update batch progress counters and status from a quality inspection.
 * @param {string} batchId
 * @param {object} options
 */
export async function applyInspectionResult(batchId, options) {
  assertObjectId(batchId);
  const session = options.session ?? null;
  const batch = await ProductionBatch.findById(batchId).session(session);
  if (!batch) throw AppError.notFound('Batch not found');

  if (!batch.progress) batch.progress = {};
  if (options.type === 'INITIAL') {
    batch.progress.inspectedQty = Number(options.inspectedQty ?? 0);
    batch.progress.acceptedQty = Number(options.acceptedQty ?? 0);
    batch.progress.rejectedQty = Number(options.rejectedQty ?? 0);
    batch.progress.reworkOutstandingQty = Number(options.reworkQty ?? 0);
    batch.progress.scrapQty = Number(options.scrapQty ?? 0);
  } else {
    batch.progress.acceptedQty = Number(batch.progress.acceptedQty ?? 0) + Number(options.acceptedQty ?? 0);
    batch.progress.scrapQty = Number(batch.progress.scrapQty ?? 0) + Number(options.scrapQty ?? 0);
    batch.progress.reworkOutstandingQty = Math.max(
      0,
      Number(batch.progress.reworkOutstandingQty ?? 0) - Number(options.acceptedQty ?? 0) - Number(options.scrapQty ?? 0),
    );
  }

  const from = batch.status;
  if (options.nextStatus && options.nextStatus !== from) {
    batch.status = options.nextStatus;
    batch.statusHistory.push({
      from,
      to: options.nextStatus,
      at: new Date(),
      by: options.actorId ?? null,
      reason: options.reason ?? 'Quality inspection',
    });
  }
  await batch.save({ session });
  return serializeBatch(batch);
}

/** Close a `QC_PASSED` batch (`QC_PASSED -> CLOSED`). */
export async function closeBatch(batchId, context = {}) {
  assertObjectId(batchId);
  const batch = await ProductionBatch.findById(batchId);
  if (!batch) throw AppError.notFound('Batch not found');
  if (batch.status === 'CLOSED') return serializeBatch(batch);
  if (batch.status !== 'QC_PASSED') {
    throw new AppError('INVALID_STATE', 409, `Only QC_PASSED batches can be closed; current status ${batch.status}`);
  }
  const actorId = actorIdFrom(context);
  batch.status = 'CLOSED';
  batch.closedAt = new Date();
  batch.statusHistory.push({ from: 'QC_PASSED', to: 'CLOSED', at: new Date(), by: actorId, reason: 'Batch closed' });
  await batch.save();
  await auditService.log({
    actorId,
    actorRole: actorRoleFrom(context),
    action: 'BATCH_CLOSED',
    entityType: 'productionBatches',
    entityId: batch._id,
    summary: `Batch ${batch.batchNo} closed`,
    before: { status: 'QC_PASSED' },
    after: { status: 'CLOSED' },
    requestId: context.requestId ?? null,
  });
  return serializeBatch(batch);
}

/** Load batches by ids for cross-module wage/report enrichment. */
export async function getBatchesByIds(ids = []) {
  const unique = [...new Set(ids.map(String))];
  if (!unique.length) return [];
  for (const id of unique) assertObjectId(id, 'batchId');
  const docs = (await Promise.all(unique.map((id) => ProductionBatch.findById(id).lean()))).filter(Boolean);
  return docs.map(serializeBatch);
}

export { serializeAssignment, serializeEntry };
