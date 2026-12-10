/**
 * Production entries. Artisans submit their own output (identity from token);
 * supervisors may submit on behalf. Creating an entry requires attendance on
 * the work date (`NO_ATTENDANCE` 409). Verification updates batch progress and,
 * when every routing task is fully verified, moves batch → `PENDING_QC` and
 * order → `QUALITY_CHECK`.
 */
import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { nextSequence, padSequence } from '../../common/utils/sequence.js';
import { pagination, pageMeta, safeSort } from '../../common/utils/pagination.js';
import { withTransaction } from '../../common/utils/withTransaction.js';
import { auditService } from '../../common/audit/audit.service.js';
import { TASK_ENTRY_LETTERS } from '../../config/constants.js';
import * as ordersService from '../orders/orders.service.js';
import * as productsService from '../masterdata/products.service.js';
import { WorkAssignment } from './workAssignment.model.js';
import { ProductionEntry } from './productionEntry.model.js';
import { ProductionBatch } from './productionBatch.model.js';
import { AttendanceRecord } from '../workforce/attendanceRecord.model.js';
import { serializeEntry } from './batches.service.js';

const SORT_FIELDS = ['entryNo', 'workDateKey', 'qty', 'status', 'createdAt', 'updatedAt'];

function todayKey() { return ordersService.dateKeyIST(); }

function entryLetter(taskCode) {
  return TASK_ENTRY_LETTERS[taskCode] ?? String(taskCode ?? 'X').slice(0, 1).toUpperCase();
}

async function allocateEntryNo(taskCode) {
  for (;;) {
    const seq = await nextSequence(`entry:${taskCode}`);
    const entryNo = `E-${entryLetter(taskCode)}${padSequence(seq, 1)}`;
    if (!(await ProductionEntry.exists({ entryNo }))) return entryNo;
  }
}

/**
 * @param {{assignmentId:string, qty:number, workDate:string, artisanId?:string, clientRequestId?:string}} input
 * @param {{actorId?:string|null, actorRole?:string|null, artisanId?:string|null, requestId?:string|null}} context
 */
export async function createEntry(input, context = {}) {
  const actorId = context.actorId ?? null;
  const actorRole = context.actorRole ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'actorId is required');
  assertObjectId(String(actorId), 'actorId');

  let artisanId = context.artisanId ?? null;
  if (actorRole === 'ARTISAN') {
    if (!artisanId) throw new AppError('FORBIDDEN', 403, 'Artisan account is not linked to an artisan record');
  } else {
    if (!input.artisanId) throw new AppError('VALIDATION_ERROR', 422, 'artisanId is required when submitting on behalf');
    artisanId = input.artisanId;
  }
  assertObjectId(String(artisanId), 'artisanId');

  if (!Number.isInteger(input.qty) || input.qty < 1) throw new AppError('VALIDATION_ERROR', 422, 'qty must be an integer >= 1');
  if (input.workDate > todayKey()) throw new AppError('VALIDATION_ERROR', 422, 'workDate cannot be in the future');

  if (input.clientRequestId) {
    const existing = await ProductionEntry.findOne({ clientRequestId: input.clientRequestId }).lean();
    if (existing) return { ...serializeEntry(existing), replayed: true };
  }

  const assignment = await WorkAssignment.findById(input.assignmentId);
  if (!assignment) throw AppError.notFound('Assignment not found');
  if (String(assignment.artisanId) !== String(artisanId)) {
    throw new AppError('FORBIDDEN', 403, 'Assignment does not belong to this artisan');
  }

  const batch = await ProductionBatch.findById(assignment.batchId);
  if (!batch) throw AppError.notFound('Batch not found');
  if (batch.status !== 'IN_PROGRESS') {
    throw new AppError('INVALID_STATE', 409, `Production entries require an IN_PROGRESS batch; current status ${batch.status}`);
  }

  const attendance = await AttendanceRecord.findOne({ artisanId, dateKey: input.workDate }).lean();
  if (!attendance || !['PRESENT', 'HALF_DAY'].includes(attendance.status)) {
    throw new AppError('NO_ATTENDANCE', 409, 'Attendance is required on the work date');
  }

  const totals = await ProductionEntry.aggregate([
    { $match: { assignmentId: new mongoose.Types.ObjectId(String(input.assignmentId)), status: { $ne: 'REJECTED' } } },
    { $group: { _id: null, total: { $sum: '$qty' } } },
  ]);
  const alreadySubmitted = Number(totals[0]?.total ?? 0);
  if (alreadySubmitted + input.qty > assignment.assignedQty) {
    throw new AppError('VALIDATION_ERROR', 422, `Cumulative quantity exceeds assignedQty (remaining ${assignment.assignedQty - alreadySubmitted})`);
  }

  const entryNo = await allocateEntryNo(assignment.taskCode);
  const created = await ProductionEntry.create({
    entryNo,
    batchId: assignment.batchId,
    assignmentId: assignment._id,
    artisanId,
    taskCode: assignment.taskCode,
    workDateKey: input.workDate,
    qty: input.qty,
    status: 'SUBMITTED',
    submittedBy: actorId,
    clientRequestId: input.clientRequestId ?? null,
  });

  await auditService.log({
    actorId,
    actorRole,
    action: 'ENTRY_SUBMITTED',
    entityType: 'productionEntries',
    entityId: created._id,
    summary: `Entry ${created.entryNo} submitted (${input.qty} ${assignment.taskCode})`,
    after: { entryNo, batchNo: batch.batchNo, taskCode: assignment.taskCode, qty: input.qty, artisanId },
    requestId: context.requestId ?? null,
  });

  return { ...serializeEntry(created), replayed: false };
}

/** @param {object} query @param {{artisanId?:string|null}} [options] */
export async function listEntries(query = {}, options = {}) {
  const filter = {};
  if (query.batchId) filter.batchId = query.batchId;
  if (query.status) filter.status = query.status;
  if (query.assignmentId) filter.assignmentId = query.assignmentId;
  filter.artisanId = options.artisanId ?? query.artisanId;
  if (!filter.artisanId) delete filter.artisanId;
  const { page, limit, skip } = pagination(query);
  const sort = safeSort(query.sort, SORT_FIELDS, '-createdAt');
  const [docs, total] = await Promise.all([
    ProductionEntry.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    ProductionEntry.countDocuments(filter),
  ]);
  return { items: docs.map(serializeEntry), meta: pageMeta(total, page, limit) };
}

async function recomputeBatchProgress(batch, session = null) {
  const sums = await ProductionEntry.aggregate([
    { $match: { batchId: new mongoose.Types.ObjectId(String(batch._id)), status: 'VERIFIED' } },
    { $group: { _id: '$taskCode', qty: { $sum: '$verifiedQty' } } },
  ]).session(session);
  const byTask = new Map(sums.map((s) => [String(s._id), Number(s.qty ?? 0)]));
  const product = await productsService.getProduct(String(batch.productId));
  const routing = [...(product.routing ?? [])].sort((a, b) => a.sequence - b.sequence);

  if (!batch.progress.verifiedByTask) batch.progress.verifiedByTask = new Map();
  for (const task of routing) {
    batch.progress.verifiedByTask.set(task.taskCode, Number(byTask.get(task.taskCode) ?? 0));
  }
  const allComplete = routing.length > 0 && routing.every((task) => Number(byTask.get(task.taskCode) ?? 0) >= batch.plannedQty);
  return { routing, allComplete, verifiedByTask: Object.fromEntries(byTask) };
}

/**
 * Verify one submitted entry. `verifiedQty` defaults to `qty`.
 * @param {string} entryId
 * @param {{verifiedQty?:number}} input
 * @param {object} [context]
 */
export async function verifyEntry(entryId, input = {}, context = {}) {
  assertObjectId(entryId);
  const actorId = context.actorId ?? context.actor?.id ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'actorId is required');

  return withTransaction(async (session) => {
    const entry = await ProductionEntry.findById(entryId).session(session);
    if (!entry) throw AppError.notFound('Production entry not found');
    const batch = await ProductionBatch.findById(entry.batchId).session(session);
    if (!batch) throw AppError.notFound('Batch not found');

    if (entry.status === 'VERIFIED') {
      const progress = await recomputeBatchProgress(batch, session);
      return {
        entryNo: entry.entryNo,
        status: entry.status,
        verifiedQty: entry.verifiedQty,
        batch: { batchNo: batch.batchNo, status: batch.status, verifiedByTask: progress.verifiedByTask },
        orderStatus: null,
        replayed: true,
      };
    }
    if (entry.status !== 'SUBMITTED') throw new AppError('INVALID_STATE', 409, `Only SUBMITTED entries can be verified; current status ${entry.status}`);

    const verifiedQty = input.verifiedQty ?? entry.qty;
    if (!Number.isInteger(verifiedQty) || verifiedQty < 1 || verifiedQty > entry.qty) {
      throw new AppError('VALIDATION_ERROR', 422, 'verifiedQty must be an integer between 1 and qty');
    }
    entry.status = 'VERIFIED';
    entry.verifiedQty = verifiedQty;
    entry.verifiedBy = actorId;
    entry.verifiedAt = new Date();
    await entry.save({ session });

    const progress = await recomputeBatchProgress(batch, session);
    let orderStatus = null;
    if (progress.allComplete && batch.status === 'IN_PROGRESS') {
      batch.status = 'PENDING_QC';
      batch.statusHistory.push({ from: 'IN_PROGRESS', to: 'PENDING_QC', at: new Date(), by: actorId, reason: 'All routing tasks verified' });
      orderStatus = (await ordersService.markQualityCheck(String(batch.orderId), {
        actorId,
        actorRole: context.actorRole ?? context.actor?.role ?? null,
        requestId: context.requestId ?? null,
        reason: `Batch ${batch.batchNo} fully verified`,
        session,
      })).status;
    }
    await batch.save({ session });

    await auditService.log({
      actorId,
      actorRole: context.actorRole ?? context.actor?.role ?? null,
      action: 'ENTRY_VERIFIED',
      entityType: 'productionEntries',
      entityId: entry._id,
      summary: `Entry ${entry.entryNo} verified (${verifiedQty})`,
      before: { status: 'SUBMITTED' },
      after: { status: 'VERIFIED', verifiedQty, batchStatus: batch.status, orderStatus },
      requestId: context.requestId ?? null,
    });

    return {
      entryNo: entry.entryNo,
      status: entry.status,
      verifiedQty,
      batch: { batchNo: batch.batchNo, status: batch.status, verifiedByTask: progress.verifiedByTask },
      orderStatus,
      replayed: false,
    };
  });
}

/**
 * Verify many; partial success is reported, never hidden.
 * @param {string[]} ids @param {object} [context]
 */
export async function verifyEntriesBulk(ids, context = {}) {
  const verified = [];
  const failed = [];
  for (const id of ids) {
    try {
      const result = await verifyEntry(id, {}, context);
      verified.push(result);
    } catch (err) {
      if (err instanceof AppError) failed.push({ id, code: err.code, message: err.message });
      else failed.push({ id, code: 'INTERNAL_ERROR', message: 'Verification failed' });
    }
  }
  return { verified, failed, summary: { verified: verified.length, failed: failed.length } };
}

/** @param {string} entryId @param {{reason:string}} input @param {object} [context] */
export async function rejectEntry(entryId, input = {}, context = {}) {
  assertObjectId(entryId);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason) throw new AppError('VALIDATION_ERROR', 422, 'Reject reason is required');
  const actorId = context.actorId ?? context.actor?.id ?? null;
  const entry = await ProductionEntry.findById(entryId);
  if (!entry) throw AppError.notFound('Production entry not found');
  if (entry.status === 'REJECTED') return { ...serializeEntry(entry), replayed: true };
  if (entry.status !== 'SUBMITTED') throw new AppError('INVALID_STATE', 409, `Only SUBMITTED entries can be rejected; current status ${entry.status}`);
  entry.status = 'REJECTED';
  entry.rejectReason = reason.slice(0, 500);
  entry.verifiedBy = actorId;
  entry.verifiedAt = new Date();
  await entry.save();
  await auditService.log({
    actorId,
    actorRole: context.actorRole ?? context.actor?.role ?? null,
    action: 'ENTRY_REJECTED',
    entityType: 'productionEntries',
    entityId: entry._id,
    summary: `Entry ${entry.entryNo} rejected`,
    before: { status: 'SUBMITTED' },
    after: { status: 'REJECTED', reason },
    requestId: context.requestId ?? null,
  });
  return { ...serializeEntry(entry), replayed: false };
}

/**
 * Attribute a quality defect on a `VERIFIED` entry (`heldQty` for REWORK, `scrappedQty` for SCRAP).
 * @param {string} entryId
 * @param {{batchId:string, reworkDelta?:number, scrapDelta?:number, session?:import('mongoose').ClientSession|null}} options
 */
export async function applyDefectHold(entryId, options) {
  assertObjectId(entryId);
  const session = options.session ?? null;
  const reworkDelta = Number(options.reworkDelta ?? 0);
  const scrapDelta = Number(options.scrapDelta ?? 0);
  const entry = await ProductionEntry.findById(entryId).session(session);
  if (!entry) throw new AppError('VALIDATION_ERROR', 422, 'Tagged productionEntryId not found');
  if (String(entry.batchId) !== String(options.batchId)) {
    throw new AppError('VALIDATION_ERROR', 422, 'Tagged productionEntryId does not belong to this batch');
  }
  if (entry.status !== 'VERIFIED') {
    throw new AppError('VALIDATION_ERROR', 422, 'Tagged productionEntryId must be VERIFIED');
  }
  const nextHeld = Number(entry.heldQty ?? 0) + reworkDelta;
  const nextScrap = Number(entry.scrappedQty ?? 0) + scrapDelta;
  if (nextHeld + nextScrap > Number(entry.verifiedQty ?? 0)) {
    throw new AppError('VALIDATION_ERROR', 422, `Defect quantities exceed verifiedQty for ${entry.entryNo}`);
  }
  entry.heldQty = nextHeld;
  entry.scrappedQty = nextScrap;
  await entry.save({ session });
  return serializeEntry(entry);
}

/**
 * Release held units on a `VERIFIED` entry during reinspection (accepted or scrapped).
 * @param {string} entryId
 * @param {{batchId:string, acceptedDelta?:number, scrapDelta?:number, session?:import('mongoose').ClientSession|null}} options
 */
export async function releaseReworkHold(entryId, options) {
  assertObjectId(entryId);
  const session = options.session ?? null;
  const acceptedDelta = Number(options.acceptedDelta ?? 0);
  const scrapDelta = Number(options.scrapDelta ?? 0);
  const total = acceptedDelta + scrapDelta;
  const entry = await ProductionEntry.findById(entryId).session(session);
  if (!entry) throw new AppError('VALIDATION_ERROR', 422, 'Reinspection productionEntryId not found');
  if (String(entry.batchId) !== String(options.batchId)) {
    throw new AppError('VALIDATION_ERROR', 422, 'Reinspection productionEntryId does not belong to this batch');
  }
  if (Number(entry.heldQty ?? 0) < total) {
    throw new AppError('VALIDATION_ERROR', 422, `Reinspection quantity (${total}) exceeds heldQty (${entry.heldQty}) for ${entry.entryNo}`);
  }
  entry.heldQty = Number(entry.heldQty ?? 0) - total;
  entry.scrappedQty = Number(entry.scrappedQty ?? 0) + scrapDelta;
  await entry.save({ session });
  return serializeEntry(entry);
}

/** Query VERIFIED entries within a date range (for wage preview/run). */
export async function listVerifiedEntriesInPeriod({ from, to, artisanId } = {}) {
  const filter = { status: 'VERIFIED' };
  if (artisanId) {
    assertObjectId(artisanId, 'artisanId');
    filter.artisanId = artisanId;
  }
  const docs = await ProductionEntry.find(filter).sort({ workDateKey: 1, createdAt: 1 }).lean();
  return docs
    .filter((d) => (!from || d.workDateKey >= from) && (!to || d.workDateKey <= to))
    .map(serializeEntry);
}

/** Atomically record newly generated wage quantity on a production entry. */
export async function incrementWageGeneratedQty(entryId, { deltaQty, expectedPrevGenerated, session = null }) {
  assertObjectId(entryId);
  const updated = await ProductionEntry.findOneAndUpdate(
    { _id: entryId, status: 'VERIFIED', wageGeneratedQty: expectedPrevGenerated },
    { $inc: { wageGeneratedQty: deltaQty } },
    { new: true, session },
  );
  return updated ? serializeEntry(updated) : null;
}

export { serializeEntry };
