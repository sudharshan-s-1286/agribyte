/**
 * M6 quality inspections: INITIAL (from PENDING_QC) and REINSPECTION (from REWORK).
 * Enforces defect attribution fairness: only defects with `productionEntryId`
 * affect an artisan's `heldQty` or `scrappedQty`; untagged defects are absorbed
 * by the cluster.
 */
import { createHash } from 'node:crypto';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { pagination, pageMeta } from '../../common/utils/pagination.js';
import { nextSequence, padSequence } from '../../common/utils/sequence.js';
import { withTransaction } from '../../common/utils/withTransaction.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as batchesService from '../production/batches.service.js';
import * as productionEntriesService from '../production/productionEntries.service.js';
import * as ordersService from '../orders/orders.service.js';
import { QualityInspection } from './qualityInspection.model.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function serializeInspection(doc) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    inspectionNo: raw.inspectionNo,
    batchId: String(raw.batchId),
    type: raw.type,
    inspectedQty: Number(raw.inspectedQty),
    acceptedQty: Number(raw.acceptedQty),
    rejectedQty: Number(raw.rejectedQty),
    reworkQty: Number(raw.reworkQty),
    scrapQty: Number(raw.scrapQty),
    defects: (raw.defects ?? []).map((d) => ({
      category: d.category,
      qty: Number(d.qty),
      disposition: d.disposition,
      productionEntryId: d.productionEntryId ? String(d.productionEntryId) : null,
      note: d.note ?? '',
    })),
    reinspectionItems: (raw.reinspectionItems ?? []).map((item) => ({
      productionEntryId: item.productionEntryId ? String(item.productionEntryId) : null,
      acceptedQty: Number(item.acceptedQty),
      scrapQty: Number(item.scrapQty),
    })),
    inspectorId: String(raw.inspectorId),
    inspectedAt: raw.inspectedAt,
    createdAt: raw.createdAt ?? null,
  };
}

async function allocateInspectionNo() {
  for (;;) {
    const seq = await nextSequence('qualityInspection');
    const inspectionNo = `QI-${padSequence(seq, 4)}`;
    if (!(await QualityInspection.exists({ inspectionNo }))) return inspectionNo;
  }
}

function hashPayload(batchId, body) {
  return createHash('sha256').update(JSON.stringify({ batchId: String(batchId), body })).digest('hex');
}

export async function listQueue(query = {}) {
  return batchesService.listQualityQueue(query);
}

export async function listInspections(query = {}) {
  const filter = {};
  if (query.batchId) {
    assertObjectId(query.batchId, 'batchId');
    filter.batchId = query.batchId;
  }
  if (query.type) filter.type = query.type;
  const { page, limit, skip } = pagination(query);
  const [docs, total] = await Promise.all([
    QualityInspection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    QualityInspection.countDocuments(filter),
  ]);
  return { items: docs.map(serializeInspection), meta: pageMeta(total, page, limit) };
}

export async function hasInitialInspection(batchId) {
  assertObjectId(batchId);
  return Boolean(await QualityInspection.exists({ batchId, type: 'INITIAL' }));
}

/**
 * Record an INITIAL or REINSPECTION quality inspection for a batch.
 * @param {string} batchId
 * @param {object} input
 * @param {{idempotencyKey:string, actorId:string, actorRole?:string|null, requestId?:string|null}} context
 */
export async function createInspection(batchId, input, context = {}) {
  assertObjectId(batchId);
  const key = String(context.idempotencyKey ?? '').trim();
  if (!UUID_RE.test(key)) throw new AppError('VALIDATION_ERROR', 422, 'Idempotency-Key must be a valid UUID');
  const actorId = context.actorId ?? context.actor?.id ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'inspectorId is required');
  assertObjectId(String(actorId), 'actorId');

  const payloadHash = hashPayload(batchId, input);
  const existing = await QualityInspection.findOne({ idempotencyKey: key });
  if (existing) {
    if (existing.payloadHash !== payloadHash) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Idempotency-Key was already used with a different payload');
    }
    const batch = await batchesService.getBatch(String(existing.batchId));
    const order = await ordersService.getOrder(String(batch.orderId));
    return { ...serializeInspection(existing), batch, orderStatus: order.status, replayed: true };
  }

  const batch = await batchesService.getBatch(batchId);
  const inspectedQty = Number(input.inspectedQty);
  const acceptedQty = Number(input.acceptedQty);
  const rejectedQty = inspectedQty - acceptedQty;
  const defects = input.defects ?? [];
  const reinspectionItems = input.reinspectionItems ?? [];

  let reworkQty = 0;
  let scrapQty = 0;
  let nextStatus = batch.status;

  if (input.type === 'INITIAL') {
    if (batch.status !== 'PENDING_QC') {
      throw new AppError('INVALID_STATE', 409, `INITIAL inspection requires PENDING_QC; current status ${batch.status}`);
    }
    if (inspectedQty > batch.plannedQty) {
      throw new AppError('VALIDATION_ERROR', 422, 'inspectedQty cannot exceed batch plannedQty');
    }
    const defectSum = defects.reduce((sum, d) => sum + Number(d.qty), 0);
    if (defectSum !== rejectedQty) {
      throw new AppError('VALIDATION_ERROR', 422, `Sum of defects.qty (${defectSum}) must equal rejectedQty (${rejectedQty})`);
    }
    reworkQty = defects.filter((d) => d.disposition === 'REWORK').reduce((sum, d) => sum + Number(d.qty), 0);
    scrapQty = defects.filter((d) => d.disposition === 'SCRAP').reduce((sum, d) => sum + Number(d.qty), 0);
    if (reworkQty + scrapQty !== rejectedQty) {
      throw new AppError('VALIDATION_ERROR', 422, 'rejectedQty must equal reworkQty + scrapQty');
    }
    nextStatus = reworkQty > 0 ? 'REWORK' : 'QC_PASSED';
  } else {
    if (batch.status !== 'REWORK') {
      throw new AppError('INVALID_STATE', 409, `REINSPECTION requires REWORK; current status ${batch.status}`);
    }
    const outstanding = Number(batch.progress?.reworkOutstandingQty ?? 0);
    if (inspectedQty > outstanding) {
      throw new AppError('VALIDATION_ERROR', 422, `inspectedQty (${inspectedQty}) exceeds reworkOutstandingQty (${outstanding})`);
    }
    scrapQty = rejectedQty;
    reworkQty = 0;
    if (reinspectionItems.length > 0) {
      const itemsAccepted = reinspectionItems.reduce((sum, item) => sum + Number(item.acceptedQty), 0);
      const itemsScrap = reinspectionItems.reduce((sum, item) => sum + Number(item.scrapQty), 0);
      if (itemsAccepted !== acceptedQty || itemsScrap !== scrapQty) {
        throw new AppError('VALIDATION_ERROR', 422, 'reinspectionItems totals must match acceptedQty and scrapQty');
      }
    }
    nextStatus = outstanding - inspectedQty > 0 ? 'REWORK' : 'QC_PASSED';
  }

  const inspectionNo = await allocateInspectionNo();
  const entryHolds = [];

  const result = await withTransaction(async (session) => {
    const [created] = await QualityInspection.create(
      [
        {
          inspectionNo,
          batchId,
          type: input.type,
          inspectedQty,
          acceptedQty,
          rejectedQty,
          reworkQty,
          scrapQty,
          defects,
          reinspectionItems,
          inspectorId: actorId,
          inspectedAt: new Date(),
          idempotencyKey: key,
          payloadHash,
          appliedHolds: false,
          appliedOrder: false,
        },
      ],
      { session },
    );

    if (input.type === 'INITIAL') {
      for (const defect of defects) {
        if (!defect.productionEntryId) continue; // untagged defects: cluster absorbs loss
        const updatedEntry = await productionEntriesService.applyDefectHold(String(defect.productionEntryId), {
          batchId,
          reworkDelta: defect.disposition === 'REWORK' ? Number(defect.qty) : 0,
          scrapDelta: defect.disposition === 'SCRAP' ? Number(defect.qty) : 0,
          session,
        });
        entryHolds.push({ entryNo: updatedEntry.entryNo, heldQty: updatedEntry.heldQty, scrappedQty: updatedEntry.scrappedQty });
      }
    } else {
      for (const item of reinspectionItems) {
        if (!item.productionEntryId) continue;
        const updatedEntry = await productionEntriesService.releaseReworkHold(String(item.productionEntryId), {
          batchId,
          acceptedDelta: Number(item.acceptedQty),
          scrapDelta: Number(item.scrapQty),
          session,
        });
        entryHolds.push({ entryNo: updatedEntry.entryNo, heldQty: updatedEntry.heldQty, scrappedQty: updatedEntry.scrappedQty });
      }
    }

    const updatedBatch = await batchesService.applyInspectionResult(batchId, {
      type: input.type,
      inspectedQty,
      acceptedQty,
      rejectedQty,
      reworkQty,
      scrapQty,
      nextStatus,
      actorId,
      reason: `${input.type} inspection ${inspectionNo}`,
      session,
    });

    const updatedOrder = await ordersService.recordQualityOutcome(String(batch.orderId), {
      lineNo: batch.lineNo,
      acceptedDelta: acceptedQty,
      actorId,
      actorRole: context.actorRole ?? context.actor?.role ?? null,
      requestId: context.requestId ?? null,
      reason: `${input.type} inspection ${inspectionNo}`,
      session,
    });

    await QualityInspection.updateOne({ _id: created._id }, { $set: { appliedHolds: true, appliedOrder: true } }, { session });

    await auditService.log({
      actorId,
      actorRole: context.actorRole ?? context.actor?.role ?? null,
      action: 'QUALITY_INSPECTION_RECORDED',
      entityType: 'qualityInspections',
      entityId: created._id,
      summary: `${inspectionNo} (${input.type}) on ${batch.batchNo}: accepted ${acceptedQty}/${inspectedQty}`,
      after: { inspectionNo, type: input.type, inspectedQty, acceptedQty, rejectedQty, batchStatus: updatedBatch.status, orderStatus: updatedOrder.status },
      requestId: context.requestId ?? null,
    });

    return {
      ...serializeInspection(created),
      batch: updatedBatch,
      order: { acceptedQty: updatedOrder.lines.find((l) => l.lineNo === batch.lineNo)?.acceptedQty ?? 0, status: updatedOrder.status },
      entryHolds,
      replayed: false,
    };
  });

  return result;
}
