/**
 * M4 procurement service. Purchase orders are approved on creation; goods
 * receipt is full-only, idempotent, atomic, and writes `RECEIPT` movements via
 * `inventory.service.applyMovement` only. If the PO carries a source order that
 * is `AWAITING_MATERIALS`, the outstanding stored-plan shortage is auto-reserved
 * and the order advances to `READY_FOR_PRODUCTION` only when fully covered.
 */
import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { roundQty } from '../../common/utils/roundQty.js';
import { nextSequence, padSequence } from '../../common/utils/sequence.js';
import { pagination, pageMeta, escapeRegex, safeSort } from '../../common/utils/pagination.js';
import { withTransaction } from '../../common/utils/withTransaction.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as suppliersService from '../masterdata/suppliers.service.js';
import * as inventoryService from '../inventory/inventory.service.js';
import * as ordersService from '../orders/orders.service.js';
import { PurchaseOrder } from './purchaseOrder.model.js';

const SORT_FIELDS = ['poNo', 'expectedDate', 'status', 'totalPaise', 'createdAt', 'updatedAt'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function actorIdFrom(context = {}) { return context.actor?.id ?? context.actorId ?? null; }
function actorRoleFrom(context = {}) { return context.actor?.role ?? context.actorRole ?? null; }

function serializePurchaseOrder(po, materialsById = new Map()) {
  const raw = po?.toObject ? po.toObject() : po;
  return {
    id: String(raw._id ?? raw.id),
    poNo: raw.poNo,
    supplierId: String(raw.supplierId),
    supplierName: raw.supplierName ?? '',
    orderId: raw.orderId ? String(raw.orderId) : null,
    status: raw.status,
    lines: (raw.lines ?? []).map((line) => {
      const material = materialsById.get(String(line.materialId));
      return {
        materialId: String(line.materialId),
        code: material?.code ?? '',
        name: material?.name ?? '',
        unit: material?.unit ?? '',
        qtyOrdered: roundQty(Number(line.qtyOrdered ?? 0)),
        unitCostPaise: Number(line.unitCostPaise ?? 0),
        qtyReceived: roundQty(Number(line.qtyReceived ?? 0)),
        lineTotalPaise: Math.round(Number(line.qtyOrdered ?? 0) * Number(line.unitCostPaise ?? 0)),
      };
    }),
    totalPaise: Number(raw.totalPaise ?? 0),
    expectedDate: raw.expectedDate,
    receivedAt: raw.receivedAt ?? null,
    receivedBy: raw.receivedBy ? String(raw.receivedBy) : null,
    supplierInvoiceNo: raw.supplierInvoiceNo ?? '',
    note: raw.note ?? '',
    autoReserved: (raw.autoReserved ?? []).map((a) => ({
      materialId: String(a.materialId),
      code: a.code ?? '',
      qty: roundQty(Number(a.qty ?? 0)),
    })),
    orderStatusAfter: raw.orderStatusAfter ?? null,
    cancelReason: raw.cancelReason ?? '',
    cancelledAt: raw.cancelledAt ?? null,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

async function enrich(docs) {
  const materialIds = [...new Set(docs.flatMap((doc) => (doc.lines ?? []).map((line) => String(line.materialId))))];
  const materials = await inventoryService.getMaterialsByIds(materialIds);
  const materialsById = new Map(materials.map((m) => [m.id, m]));
  return docs.map((doc) => serializePurchaseOrder(doc, materialsById));
}

async function allocatePoNo() {
  for (;;) {
    const seq = await nextSequence('purchaseOrder');
    const poNo = `PO-${padSequence(seq, 4)}`;
    if (!(await PurchaseOrder.exists({ poNo }))) return poNo;
  }
}

/**
 * Create an APPROVED PO. No stock changes. Lines are snapshotted; unique
 * materials, positive 3-dp quantities and integer paise are enforced.
 * @param {object} input
 * @param {object} [context]
 */
export async function createPurchaseOrder(input, context = {}) {
  const supplier = await suppliersService.getSupplier(input.supplierId);
  if (supplier.status !== 'ACTIVE') throw new AppError('INVALID_STATE', 409, 'Supplier is inactive');

  let orderId = null;
  if (input.orderId) {
    const order = await ordersService.getOrder(input.orderId);
    if (order.status === 'CANCELLED' || order.status === 'COMPLETED') {
      throw new AppError('INVALID_STATE', 409, `Cannot raise a PO for a ${order.status} order`);
    }
    orderId = order.id;
  }

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 422, 'At least one purchase order line is required');
  }
  const seen = new Set();
  const lines = [];
  for (const line of input.lines) {
    const materialId = assertObjectId(String(line.materialId), 'materialId');
    if (seen.has(materialId)) throw new AppError('DUPLICATE', 409, 'Duplicate material in purchase order lines');
    seen.add(materialId);
    const [material] = await inventoryService.getMaterialsByIds([materialId]);
    if (!material) throw AppError.notFound(`Material ${materialId} not found`);
    if (material.status !== 'ACTIVE') throw new AppError('INVALID_STATE', 409, `Material ${material.code} is inactive`);
    const rawQty = Number(line.qty);
    if (!Number.isFinite(rawQty) || rawQty <= 0) throw new AppError('VALIDATION_ERROR', 422, 'qtyOrdered must be greater than zero');
    const qtyOrdered = roundQty(rawQty);
    if (Math.abs(qtyOrdered - rawQty) > 1e-9) throw new AppError('VALIDATION_ERROR', 422, 'qtyOrdered must have at most 3 decimal places');
    if (!Number.isInteger(line.unitCostPaise) || line.unitCostPaise < 0) {
      throw new AppError('VALIDATION_ERROR', 422, 'unitCostPaise must be integer paise >= 0');
    }
    lines.push({ materialId, qtyOrdered, unitCostPaise: line.unitCostPaise, qtyReceived: 0 });
  }

  const totalPaise = Math.round(lines.reduce((sum, line) => sum + line.qtyOrdered * line.unitCostPaise, 0));
  if (!Number.isInteger(totalPaise) || totalPaise < 0) throw new AppError('VALIDATION_ERROR', 422, 'totalPaise must be integer paise');

  const poNo = await allocatePoNo();
  const actorId = actorIdFrom(context);
  const created = await PurchaseOrder.create({
    poNo,
    supplierId: supplier.id,
    supplierName: supplier.name,
    orderId,
    status: 'APPROVED',
    lines,
    totalPaise,
    expectedDate: input.expectedDate,
    note: input.note ?? '',
  });

  await auditService.log({
    actorId,
    actorRole: actorRoleFrom(context),
    action: 'PO_CREATED',
    entityType: 'purchaseOrders',
    entityId: created._id,
    summary: `Purchase order ${created.poNo} created`,
    after: { poNo, supplierNo: supplier.supplierNo, totalPaise, lineCount: lines.length, orderId },
    requestId: context.requestId ?? null,
  });

  const [serialized] = await enrich([created.toObject()]);
  return serialized;
}

/** @param {string} id */
export async function getPurchaseOrder(id) {
  assertObjectId(id);
  const po = await PurchaseOrder.findById(id).lean();
  if (!po) throw AppError.notFound('Purchase order not found');
  const [serialized] = await enrich([po]);
  return serialized;
}

/** @param {object} query */
export async function listPurchaseOrders(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.supplierId) filter.supplierId = query.supplierId;
  if (query.orderId) filter.orderId = query.orderId;
  if (query.q) {
    const regex = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ poNo: regex }, { supplierName: regex }, { supplierInvoiceNo: regex }, { note: regex }];
  }
  const { page, limit, skip } = pagination(query);
  const sort = safeSort(query.sort, SORT_FIELDS, '-createdAt');
  const [docs, total] = await Promise.all([
    PurchaseOrder.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    PurchaseOrder.countDocuments(filter),
  ]);
  return { items: await enrich(docs), meta: pageMeta(total, page, limit) };
}

function receivePayloadHash(poId, key, body) {
  return createHash('sha256').update(JSON.stringify({ poId: String(poId), key, body: body ?? {} })).digest('hex');
}

async function buildReceiveResponse(po, replayed, session = null) {
  const raw = po?.toObject ? po.toObject() : po;
  const [serialized] = await enrich([raw]);
  const receipts = [];
  for (const line of raw.lines ?? []) {
    const key = `PO:${raw._id}:RECEIPT:${String(line.materialId)}`;
    const movement = await inventoryService.findMovementByIdempotencyKey(key);
    const material = serialized.lines.find((l) => l.materialId === String(line.materialId));
    receipts.push({
      materialId: String(line.materialId),
      code: material?.code ?? '',
      qty: roundQty(Number(line.qtyReceived ?? 0)),
      onHandAfter: roundQty(Number(movement?.onHandAfter ?? 0)),
    });
  }
  void session;
  return {
    poNo: raw.poNo,
    status: raw.status,
    receipts,
    autoReserved: serialized.autoReserved,
    orderStatus: raw.orderStatusAfter ?? null,
    purchaseOrder: serialized,
    replayed,
  };
}

/**
 * Full goods receipt. Conditional `APPROVED→RECEIVED` claim has one winner.
 * Writes one `RECEIPT` per line; auto-reserves the source order's stored
 * shortage and advances it when fully covered. Replays the same key safely.
 *
 * @param {string} id
 * @param {{supplierInvoiceNo?:string,note?:string}} input
 * @param {{idempotencyKey:string, actorId?:string|null, actorRole?:string|null, requestId?:string|null}} options
 */
export async function receivePurchaseOrder(id, input = {}, options = {}, _retry = 0) {
  assertObjectId(id);
  const key = String(options.idempotencyKey ?? '').trim();
  if (!UUID_RE.test(key)) throw new AppError('VALIDATION_ERROR', 422, 'Idempotency-Key must be a valid UUID');
  const actorId = options.actorId ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'actorId is required');
  assertObjectId(String(actorId), 'actorId');
  const body = { supplierInvoiceNo: input.supplierInvoiceNo ?? '', note: input.note ?? '' };
  const payloadHash = receivePayloadHash(id, key, body);

  try {
    return await withTransaction(async (session) => {
    let po = await PurchaseOrder.findById(id).session(session);
    if (!po) throw AppError.notFound('Purchase order not found');

    const keyOwner = await PurchaseOrder.findOne({ receiveIdempotencyKey: key }).session(session);
    if (keyOwner && String(keyOwner._id) !== String(po._id)) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Idempotency key was already used for a different request');
    }
    const keyMatches = po.receiveIdempotencyKey === key;
    if (keyMatches && po.receivePayloadHash && po.receivePayloadHash !== payloadHash) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Idempotency key was reused with a different payload');
    }
    if (keyMatches && po.status === 'RECEIVED') return buildReceiveResponse(po, true, session);
    if (keyMatches && po.receiveClaimToken) {
      // Another request owns an in-progress receipt with this key. Never
      // re-claim it concurrently; wait for it to finish, then replay.
      throw new AppError('RECEIPT_IN_PROGRESS', 409, 'Receipt already in progress; retry with the same Idempotency-Key');
    }
    if (!keyMatches && po.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE', 409, `Only APPROVED purchase orders can be received; current status ${po.status}`);
    }
    if (!keyMatches && po.receiveIdempotencyKey) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Another receipt key was already used');
    }

    const claimFilter = keyMatches
      ? { _id: po._id, status: 'APPROVED', receiveIdempotencyKey: key }
      : { _id: po._id, status: 'APPROVED', receiveIdempotencyKey: null };
    const claimToken = randomUUID();
    const claimed = await PurchaseOrder.findOneAndUpdate(
      claimFilter,
      {
        $set: {
          receiveIdempotencyKey: key,
          receivePayloadHash: payloadHash,
          receiveClaimToken: claimToken,
          receiveRequestedBy: actorId,
          receiveRequestId: options.requestId ?? null,
        },
      },
      { new: true, session },
    );
    if (!claimed) {
      const current = await PurchaseOrder.findById(id).session(session);
      if (current?.receiveIdempotencyKey === key && current.status === 'RECEIVED') {
        return buildReceiveResponse(current, true, session);
      }
      if (current?.receiveIdempotencyKey && current.receiveIdempotencyKey !== key) {
        throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Another receipt is in progress or completed');
      }
      // Same key, but the other request has not committed yet (transaction
      // snapshot may also be stale). Retry outside the transaction; never
      // process the receipt twice.
      throw new AppError('RECEIPT_IN_PROGRESS', 409, 'Receipt already in progress; retry with the same Idempotency-Key');
    }
    po = claimed;

    const receipts = [];
    for (const line of po.lines ?? []) {
      const qty = roundQty(Number(line.qtyOrdered ?? 0));
      const result = await inventoryService.applyMovement(
        {
          materialId: String(line.materialId),
          type: 'RECEIPT',
          qty,
          refType: 'PO',
          refId: String(po._id),
          orderId: po.orderId ? String(po.orderId) : null,
          reason: `Goods receipt for ${po.poNo}`,
          idempotencyKey: `PO:${po._id}:RECEIPT:${String(line.materialId)}`,
          actorId: String(actorId),
        },
        session,
      );
      line.qtyReceived = qty;
      receipts.push({
        materialId: String(line.materialId),
        qty,
        onHandAfter: roundQty(Number(result.material?.onHand ?? 0)),
      });
    }

    let autoReserved = [];
    let orderStatusAfter = null;
    if (po.orderId) {
      const auto = await ordersService.autoReserveAfterReceipt(String(po.orderId), {
        actorId,
        actorRole: options.actorRole ?? null,
        requestId: options.requestId ?? null,
        reason: `Auto-reserve after receipt ${po.poNo}`,
        sourceRef: String(po._id),
        session,
      });
      autoReserved = auto.autoReserved;
      orderStatusAfter = auto.orderStatus;
    }

    po.autoReserved = autoReserved;
    po.orderStatusAfter = orderStatusAfter;
    po.status = 'RECEIVED';
    po.receivedAt = new Date();
    po.receivedBy = actorId;
    po.supplierInvoiceNo = body.supplierInvoiceNo;
    po.note = body.note;
    await po.save({ session });

    await auditService.log({
      actorId,
      actorRole: options.actorRole ?? null,
      action: 'PO_RECEIVED',
      entityType: 'purchaseOrders',
      entityId: po._id,
      summary: `Purchase order ${po.poNo} received`,
      before: { status: 'APPROVED' },
      after: {
        status: 'RECEIVED',
        supplierInvoiceNo: body.supplierInvoiceNo,
        lineCount: po.lines.length,
        autoReserved,
        orderStatus: orderStatusAfter,
      },
      requestId: options.requestId ?? null,
    });

    const [serialized] = await enrich([po.toObject()]);
    return {
      poNo: serialized.poNo,
      status: serialized.status,
      receipts: receipts.map((r) => {
        const line = serialized.lines.find((l) => l.materialId === r.materialId);
        return { materialId: r.materialId, code: line?.code ?? '', qty: r.qty, onHandAfter: r.onHandAfter };
      }),
      autoReserved: serialized.autoReserved,
      orderStatus: serialized.orderStatusAfter,
      purchaseOrder: serialized,
      replayed: false,
    };
    });
  } catch (err) {
    if (err instanceof AppError && err.code === 'RECEIPT_IN_PROGRESS') {
      if (_retry < 40) {
        await new Promise((resolve) => { setTimeout(resolve, 25); });
        return receivePurchaseOrder(id, input, options, _retry + 1);
      }
      throw new AppError('INVALID_STATE', 409, 'Receipt already in progress; retry with the same Idempotency-Key');
    }
    // Non-transaction mode: a concurrent same-key receipt may have updated the
    // material counter but not yet inserted its ledger row, so the guarded
    // reserve can momentarily fail. Retrying replays the winner safely.
    if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK' && _retry < 40) {
      await new Promise((resolve) => { setTimeout(resolve, 25); });
      return receivePurchaseOrder(id, input, options, _retry + 1);
    }
    throw err;
  }
}

/**
 * Cancel an APPROVED PO. `RECEIVED`/`CANCELLED` are terminal. No stock change
 * (an APPROVED PO has not touched stock).
 * @param {string} id
 * @param {{reason:string}} input
 * @param {object} [context]
 */
export async function cancelPurchaseOrder(id, input = {}, context = {}) {
  assertObjectId(id);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason) throw new AppError('VALIDATION_ERROR', 422, 'Cancellation reason is required');
  const actorId = actorIdFrom(context);
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'actorId is required');
  assertObjectId(String(actorId), 'actorId');

  return withTransaction(async (session) => {
    const po = await PurchaseOrder.findById(id).session(session);
    if (!po) throw AppError.notFound('Purchase order not found');
    if (po.status === 'CANCELLED') {
      const [serialized] = await enrich([po.toObject()]);
      return { purchaseOrder: serialized, replayed: true };
    }
    if (po.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE', 409, `Only APPROVED purchase orders can be cancelled; current status ${po.status}`);
    }
    po.status = 'CANCELLED';
    po.cancelReason = reason.slice(0, 500);
    po.cancelledAt = new Date();
    await po.save({ session });
    await auditService.log({
      actorId,
      actorRole: actorRoleFrom(context),
      action: 'PO_CANCELLED',
      entityType: 'purchaseOrders',
      entityId: po._id,
      summary: `Purchase order ${po.poNo} cancelled`,
      before: { status: 'APPROVED' },
      after: { status: 'CANCELLED', reason },
      requestId: context.requestId ?? null,
    });
    const [serialized] = await enrich([po.toObject()]);
    return { purchaseOrder: serialized, replayed: false };
  });
}

/** Exposed for tests; never logs key values. */
export function newReceiveKey() { return randomUUID(); }

export { serializePurchaseOrder };
