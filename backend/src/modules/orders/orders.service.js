/** Orders service. DRAFT → confirmed / cancelled / material-plan states; no later modules. */
import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { roundQty } from '../../common/utils/roundQty.js';
import { nextSequence, padSequence } from '../../common/utils/sequence.js';
import { pagination, pageMeta, escapeRegex, safeSort } from '../../common/utils/pagination.js';
import { withTransaction } from '../../common/utils/withTransaction.js';
import { auditService } from '../../common/audit/audit.service.js';
import { ORDER_TRANSITIONS } from '../../config/constants.js';
import * as customersService from '../masterdata/customers.service.js';
import * as productsService from '../masterdata/products.service.js';
import * as inventoryService from '../inventory/inventory.service.js';
import { computeMaterialPlan } from '../inventory/inventory.calc.js';
import { Order } from './order.model.js';

const SORT_FIELDS = ['orderNo', 'orderDate', 'deadline', 'status', 'totalPaise', 'createdAt', 'updatedAt', 'customerName'];
const CANCELLABLE = new Set(['DRAFT', 'CONFIRMED', 'AWAITING_MATERIALS', 'READY_FOR_PRODUCTION', 'CANCELLED']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Calendar day key in IST (Blueprint Section 12.1). */
export function dateKeyIST(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function todayDateKey() { return dateKeyIST(); }

function validateDateKey(value, field = 'date') {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AppError('VALIDATION_ERROR', 422, `${field} must be YYYY-MM-DD`);
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new AppError('VALIDATION_ERROR', 422, `${field} is not a valid calendar date`);
  return value;
}

function serializeOrder(order) {
  const raw = order?.toObject ? order.toObject() : order;
  return {
    id: String(raw._id ?? raw.id),
    orderNo: raw.orderNo,
    customerId: String(raw.customerId),
    customerNo: raw.customerNo ?? '',
    customerName: raw.customerName ?? '',
    status: raw.status,
    orderDate: raw.orderDate,
    deadline: raw.deadline,
    lines: (raw.lines ?? []).map((line) => ({ ...line, productId: String(line.productId), qty: Number(line.qty), unitPricePaise: Number(line.unitPricePaise), acceptedQty: Number(line.acceptedQty ?? 0), bomVersion: Number(line.bomVersion) })),
    materialPlan: (raw.materialPlan ?? []).map((m) => ({ ...m, materialId: String(m.materialId) })),
    planCheckedAt: raw.planCheckedAt ?? null,
    totalPaise: Number(raw.totalPaise ?? 0),
    statusHistory: raw.statusHistory ?? [],
    cancelReason: raw.cancelReason ?? '',
    cancelledAt: raw.cancelledAt ?? null,
    deliveredAt: raw.deliveredAt ?? null,
    deliveryNote: raw.deliveryNote ?? '',
    notes: raw.notes ?? '',
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
    // internal keys are not secrets, but not needed in API output
    replayed: raw.replayed,
  };
}

/** `orders.service.transition()` — whitelist, single status-change gate. */
export function transition(order, to, actorId = null, reason = '') {
  if (!order || typeof order !== 'object') throw new AppError('VALIDATION_ERROR', 422, 'Order is required');
  const from = order.status;
  const allowed = ORDER_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) throw new AppError('INVALID_STATE', 409, `Order cannot transition from ${from} to ${to}`);
  const entry = { from, to, at: new Date(), by: actorId ?? null, reason: reason ?? '' };
  order.status = to;
  order.statusHistory = [...(order.statusHistory ?? []), entry];
  return entry;
}

export const transitionOrder = transition;

async function allocateOrderNo(orderDate) {
  const year = orderDate.slice(0, 4);
  for (;;) {
    const seq = await nextSequence(`order:${year}`);
    const orderNo = `ORD-${year}-${padSequence(seq, 4)}`;
    if (!(await Order.exists({ orderNo }))) return orderNo;
  }
}

async function getActiveCustomer(customerId) {
  const customer = await customersService.getCustomer(assertObjectId(customerId, 'customerId'));
  if (customer.status !== 'ACTIVE') throw new AppError('INVALID_STATE', 409, 'Customer is inactive');
  return customer;
}

async function getActiveProduct(productId) {
  const product = await productsService.findProductByIdForService(assertObjectId(productId, 'productId'));
  if (!product) throw AppError.notFound('Product not found');
  if (product.status !== 'ACTIVE') throw new AppError('INVALID_STATE', 409, 'Product is inactive');
  return product;
}

/**
 * Build + snapshot DRAFT lines. Input `qty` integer; `unitPricePaise` optional.
 * `orderQty`, SKU, name, BOM version snapshots. Active BOM required.
 */
async function buildLineSnapshots(linesInput) {
  if (!Array.isArray(linesInput) || linesInput.length < 1 || linesInput.length > 20) throw new AppError('VALIDATION_ERROR', 422, 'Orders require 1–20 lines');
  const lines = [];
  for (let index = 0; index < linesInput.length; index += 1) {
    const input = linesInput[index];
    const product = await getActiveProduct(input.productId);
    if (!Number.isInteger(input.qty) || input.qty < 1) throw new AppError('VALIDATION_ERROR', 422, 'Line qty must be an integer >= 1');
    if (input.unitPricePaise !== undefined && (!Number.isInteger(input.unitPricePaise) || input.unitPricePaise < 0)) throw new AppError('VALIDATION_ERROR', 422, 'unitPricePaise must be integer paise >= 0');
    const activeBom = await productsService.getActiveBom(String(product._id));
    if (!activeBom) throw new AppError('INVALID_STATE', 409, `No active BOM for product ${product.sku}`);
    lines.push({
      lineNo: index + 1,
      productId: String(product._id),
      sku: product.sku,
      productName: product.name,
      qty: input.qty,
      unitPricePaise: input.unitPricePaise ?? Number(product.sellingPricePaise ?? 0),
      bomVersion: Number(activeBom.version),
      acceptedQty: 0,
    });
  }
  return lines;
}

function calculateTotalPaise(lines) { return lines.reduce((sum, line) => sum + Number(line.qty) * Number(line.unitPricePaise), 0); }

/**
 * @param {object} input
 * @param {{actor?:{id?:string,role?:string},requestId?:string,actorId?:string,actorRole?:string}} [context]
 */
export async function createOrder(input, context = {}) {
  const customer = await getActiveCustomer(input.customerId);
  const orderDate = todayDateKey();
  const deadline = validateDateKey(input.deadline, 'deadline');
  if (deadline < orderDate) throw new AppError('VALIDATION_ERROR', 422, 'deadline cannot precede orderDate');
  const lines = await buildLineSnapshots(input.lines);
  const totalPaise = calculateTotalPaise(lines);
  if (!Number.isInteger(totalPaise) || totalPaise < 0) throw new AppError('VALIDATION_ERROR', 422, 'totalPaise must be integer paise');
  const orderNo = await allocateOrderNo(orderDate);
  const actorId = context.actor?.id ?? context.actorId ?? null;
  const created = await Order.create({
    orderNo,
    customerId: customer.id,
    customerNo: customer.customerNo,
    customerName: customer.name,
    status: 'DRAFT',
    orderDate,
    deadline,
    lines,
    materialPlan: [],
    totalPaise,
    statusHistory: [{ from: 'DRAFT', to: 'DRAFT', at: new Date(), by: actorId, reason: 'Order created' }],
    notes: input.notes ?? '',
  });
  await auditService.log({
    actorId, actorRole: context.actor?.role ?? context.actorRole ?? null, action: 'ORDER_CREATED', entityType: 'orders', entityId: created._id,
    summary: `Order ${created.orderNo} created`, after: { orderNo, customerNo: created.customerNo, totalPaise, lineCount: lines.length }, requestId: context.requestId ?? null,
  });
  return serializeOrder(created);
}

export async function getOrder(id) { assertObjectId(id); const order = await Order.findById(id).lean(); if (!order) throw AppError.notFound('Order not found'); return serializeOrder(order); }

/** @param {{page?:number,limit?:number,q?:string,status?:string,sort?:string}} query */
export async function listOrders(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.q) { const regex = new RegExp(escapeRegex(query.q), 'i'); filter.$or = [{ orderNo: regex }, { customerName: regex }, { customerNo: regex }, { 'lines.sku': regex }, { 'lines.productName': regex }]; }
  const { page, limit, skip } = pagination(query);
  const sort = safeSort(query.sort, SORT_FIELDS, '-createdAt');
  const [docs, total] = await Promise.all([Order.find(filter).sort(sort).skip(skip).limit(limit).lean(), Order.countDocuments(filter)]);
  return { items: docs.map(serializeOrder), meta: pageMeta(total, page, limit) };
}

/** DRAFT-only edit; `lines` rebuild snapshots; deadline validated; no redesign. */
export async function updateOrder(id, patch, context = {}) {
  assertObjectId(id);
  const order = await Order.findById(id);
  if (!order) throw AppError.notFound('Order not found');
  if (order.status !== 'DRAFT') throw new AppError('INVALID_STATE', 409, 'Only DRAFT orders can be edited');
  const before = { totalPaise: order.totalPaise, deadline: order.deadline, lineCount: order.lines.length };
  if (Object.prototype.hasOwnProperty.call(patch, 'lines')) { order.lines = await buildLineSnapshots(patch.lines); order.totalPaise = calculateTotalPaise(order.lines); }
  if (Object.prototype.hasOwnProperty.call(patch, 'deadline')) {
    const deadline = validateDateKey(patch.deadline, 'deadline');
    if (deadline < order.orderDate) throw new AppError('VALIDATION_ERROR', 422, 'deadline cannot precede orderDate');
    order.deadline = deadline;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'notes')) order.notes = patch.notes ?? '';
  await order.save();
  await auditService.log({ actorId: context.actor?.id ?? context.actorId ?? null, actorRole: context.actor?.role ?? context.actorRole ?? null, action: 'ORDER_UPDATED', entityType: 'orders', entityId: order._id, summary: `Order ${order.orderNo} updated`, before, after: { totalPaise: order.totalPaise, deadline: order.deadline, lineCount: order.lines.length }, requestId: context.requestId ?? null });
  return serializeOrder(order);
}

async function gatherOrderRequirements(order, session = null) {
  void session;
  /** @type {Map<string,{materialId:string,code:string,name:string,unit:string,requiredQty:number}>} */
  const byMaterial = new Map();
  for (const line of order.lines ?? []) {
    const exploded = await productsService.explodeBom(String(line.productId), Number(line.qty), Number(line.bomVersion));
    for (const material of exploded.lines ?? []) {
      const key = material.materialId;
      const existing = byMaterial.get(key);
      if (existing) existing.requiredQty = roundQty(existing.requiredQty + Number(material.requiredQty ?? 0));
      else byMaterial.set(key, { materialId: key, code: material.code, name: material.name ?? material.code, unit: material.unit, requiredQty: roundQty(Number(material.requiredQty ?? 0)) });
    }
  }
  return [...byMaterial.values()];
}

async function buildMaterialPlan(order, session = null) {
  const requirements = await gatherOrderRequirements(order, session);
  if (requirements.length === 0) throw new AppError('INVALID_STATE', 409, 'No BOM materials found for order');
  const materials = await inventoryService.getMaterialsByIds(requirements.map((r) => r.materialId), session);
  const materialById = new Map(materials.map((m) => [m.id, m]));
  const reservedForOrder = await inventoryService.getOrderReservations(String(order._id), session);
  const reservedByMaterial = new Map(reservedForOrder.map((r) => [r.materialId, Number(r.reservedQty ?? 0)]));

  const inputs = requirements.map((requirement) => {
    const material = materialById.get(requirement.materialId);
    if (!material) throw new AppError('INVALID_STATE', 409, `Material ${requirement.code} no longer exists`);
    const reservedForThisOrder = roundQty(reservedByMaterial.get(requirement.materialId) ?? 0);
    const available = roundQty(Number(material.onHand ?? 0) - (Number(material.reserved ?? 0) - reservedForThisOrder));
    return {
      materialId: requirement.materialId,
      code: requirement.code,
      name: requirement.name,
      unit: requirement.unit,
      requiredQty: requirement.requiredQty,
      available,
      reservedForThisOrder,
      reorderLevel: Number(material.reorderLevel ?? 0),
      packSize: Number(material.packSize ?? 1),
    };
  });

  // computeMaterialPlan handles `requiredQty` overrides with orderQty=1.
  const planned = computeMaterialPlan(inputs, 1);
  return planned.map((p) => ({
    projectedAfter: p.projectedAfter,
    available: p.available,
    materialId: p.materialId,
    code: p.code,
    name: p.name,
    unit: p.unit,
    requiredQty: p.requiredQty,
    availableAtCheck: p.available,
    shortage: p.shortage,
    reservedQty: 0,
    issuedQty: 0,
    status: p.status,
    recommendedQty: p.recommendedQty,
    reorderLevel: p.reorderLevel,
    packSize: p.packSize,
  }));
}

function checkMaterialsResponse(order, plan) {
  const shortageCount = plan.filter((m) => m.shortage > 0).length;
  return {
    orderId: String(order._id ?? order.id),
    orderNo: order.orderNo,
    plan,
    summary: { shortageCount, canReserveAll: shortageCount === 0 },
    materialPlan: plan,
  };
}

/** Read-only check; no stock movement; no order mutation; no stock reservation. */
export async function checkMaterials(orderId) {
  assertObjectId(orderId);
  const order = await Order.findById(orderId);
  if (!order) throw AppError.notFound('Order not found');
  if (order.status !== 'DRAFT') throw new AppError('INVALID_STATE', 409, 'Only DRAFT orders can check materials in M3');
  const plan = await buildMaterialPlan(order, null);
  return checkMaterialsResponse(order, plan);
}

function payloadHashFor(orderId, key, body = {}) { return createHash('sha256').update(JSON.stringify({ orderId, key, body })).digest('hex'); }

function confirmResponse(order, replayed = false) {
  const raw = order?.toObject ? order.toObject() : order;
  const materialPlan = raw.materialPlan ?? [];
  return {
    orderNo: raw.orderNo,
    status: raw.status,
    reserved: materialPlan.filter((m) => Number(m.reservedQty ?? 0) > 0).map((m) => ({ materialId: String(m.materialId), code: m.code, qty: Number(m.reservedQty ?? 0) })),
    shortages: materialPlan.filter((m) => Number(m.shortage ?? 0) > 0).map((m) => ({ materialId: String(m.materialId), code: m.code, qty: Number(m.shortage ?? 0) })),
    materialPlan,
    order: serializeOrder({ ...raw, replayed }),
    replayed,
  };
}

/**
 * Confirm + reserve. `Idempotency-Key` UUID; payload hash stores operation
 * identity. Transaction mode atomic; fallback uses conditional + keyed steps +
 * order-last update; retries replay completed per-material `applyMovement`.
 * @param {string} orderId
 * @param {{idempotencyKey:string, actorId?:string|null, actorRole?:string|null, requestId?:string|null}} options
 */
export async function confirmOrder(orderId, options, _retry = 0) {
  assertObjectId(orderId);
  const key = String(options.idempotencyKey ?? '').trim();
  if (!UUID_RE.test(key)) throw new AppError('VALIDATION_ERROR', 422, 'Idempotency-Key must be a valid UUID');
  const actorId = options.actorId ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'actorId is required');
  assertObjectId(String(actorId), 'actorId');
  const payloadHash = payloadHashFor(orderId, key, {});

  return withTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw AppError.notFound('Order not found');

    const keyOwner = await Order.findOne({ confirmIdempotencyKey: key }).session(session);
    if (keyOwner && String(keyOwner._id) !== String(order._id)) throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Idempotency key was already used for a different request');

    const keyMatches = order.confirmIdempotencyKey === key;
    if (_retry > 0 && keyMatches) {
      if (order.status !== 'DRAFT') return confirmResponse(order, true);
      if (_retry < 40) {
        await new Promise((resolve) => { setTimeout(resolve, 25); });
        return confirmOrder(orderId, options, _retry + 1);
      }
      throw new AppError('INVALID_STATE', 409, 'Confirmation already in progress; retry with the same Idempotency-Key');
    }
    if (keyMatches) {
      if (order.confirmPayloadHash && order.confirmPayloadHash !== payloadHash) throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Idempotency key was reused with a different payload');
      if (order.status !== 'DRAFT') return confirmResponse(order, true);
    } else if (order.status !== 'DRAFT') {
      throw new AppError('INVALID_STATE', 409, `Only DRAFT orders can be confirmed; current status ${order.status}`);
    } else if (order.confirmIdempotencyKey) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Another confirmation key was already used');
    }

    // Atomically acquire/reclaim processing claim. Only `claimed` truthy means
    // THIS request owns reservation processing. `confirmationClaimToken`
    // distinguishes concurrent in-progress calls from crashed/partial retries.
    const claimToken = randomUUID();
    const claimFilter = keyMatches
      ? { _id: order._id, status: 'DRAFT', confirmIdempotencyKey: key, confirmationClaimToken: order.confirmationClaimToken ?? null }
      : { _id: order._id, status: 'DRAFT', confirmIdempotencyKey: null };
    const claimed = await Order.findOneAndUpdate(
      claimFilter,
      { $set: { confirmIdempotencyKey: key, confirmPayloadHash: payloadHash, confirmationClaimToken: claimToken, confirmRequestedBy: actorId, confirmRequestId: options.requestId ?? null } },
      { new: true, session },
    );
    if (!claimed) {
      const current = await Order.findById(order._id).session(session);
      if (current?.confirmIdempotencyKey === key) {
        if (current.status !== 'DRAFT') return confirmResponse(current, true);
        // Another request holds claim. Wait + retry; NEVER process concurrently.
        if (!session && _retry < 40) {
          await new Promise((resolve) => { setTimeout(resolve, 25); });
          return confirmOrder(orderId, options, _retry + 1);
        }
        throw new AppError('INVALID_STATE', 409, 'Confirmation already in progress; retry with the same Idempotency-Key');
      } else if (current?.confirmIdempotencyKey) throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Another confirmation is in progress or completed');
      else if (current && current.status !== 'DRAFT') throw new AppError('INVALID_STATE', 409, 'Order is no longer DRAFT');
      else throw new AppError('INVALID_STATE', 409, 'Unable to claim order confirmation');
    }
    const confirmedOrder = claimed;

    // Retry recovery + concurrency: reconstruct reservations already applied
    // for THIS order before computing pre-reservation availability (C1).
    const materialPlan = await buildMaterialPlan(confirmedOrder, session);
    const planWithReserved = [];

    for (const item of materialPlan) {
      const materialId = item.materialId;
      const requiredQty = roundQty(item.requiredQty);
      const availableAtCheck = roundQty(item.availableAtCheck);
      const reserveQty = roundQty(Math.max(0, Math.min(requiredQty, availableAtCheck)));
      const idempotencyKey = `ORDER:${confirmedOrder._id}:RESERVE:${materialId}`;

      if (reserveQty > 0) {
        await inventoryService.applyMovement(
          {
            materialId,
            type: 'RESERVE',
            qty: reserveQty,
            refType: 'ORDER',
            refId: String(confirmedOrder._id),
            orderId: String(confirmedOrder._id),
            reason: `Reserve material for ${confirmedOrder.orderNo}`,
            idempotencyKey,
            actorId, // server-derived authenticated actor; never client input
          },
          session,
        );
      }

      planWithReserved.push({ ...item, reservedQty: reserveQty, shortage: roundQty(Math.max(0, requiredQty - availableAtCheck)), issuedQty: 0 });
    }

    const hasShortage = planWithReserved.some((m) => Number(m.shortage ?? 0) > 0);
    const finalStatus = hasShortage ? 'AWAITING_MATERIALS' : 'READY_FOR_PRODUCTION';
    const orderToSave = await Order.findById(confirmedOrder._id).session(session);
    if (!orderToSave) throw AppError.notFound('Order not found');
    orderToSave.materialPlan = planWithReserved;
    orderToSave.planCheckedAt = new Date();
    transition(orderToSave, finalStatus, actorId, 'Materials checked + reserved');
    await orderToSave.save({ session });

    await auditService.log({
      actorId, actorRole: options.actorRole ?? null, action: 'ORDER_CONFIRMED', entityType: 'orders', entityId: orderToSave._id,
      summary: `Order ${orderToSave.orderNo} confirmed + reserved`, before: { status: 'DRAFT' }, after: { status: finalStatus, materialPlanCount: planWithReserved.length }, requestId: options.requestId ?? null,
    });

    return confirmResponse(orderToSave, false);
  });
}

/** Cancel pre-production order; release only this order's recorded reservations. */
export async function cancelOrder(orderId, input, context = {}) {
  assertObjectId(orderId);
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (!reason) throw new AppError('VALIDATION_ERROR', 422, 'Cancellation reason is required');
  const actorId = context.actor?.id ?? context.actorId ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'actorId is required');
  assertObjectId(String(actorId), 'actorId');

  return withTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw AppError.notFound('Order not found');
    if (order.status === 'CANCELLED') return { order: serializeOrder(order), replayed: true };
    if (!CANCELLABLE.has(order.status)) throw new AppError('INVALID_STATE', 409, `Cancellation blocked from ${order.status}`);
    if (order.status === 'IN_PRODUCTION' || ['QUALITY_CHECK', 'READY_FOR_DELIVERY', 'COMPLETED'].includes(order.status)) throw new AppError('INVALID_STATE', 409, 'Cancellation after IN_PRODUCTION is blocked');

    const fromStatus = order.status;
    if (order.status !== 'DRAFT') {
      for (const item of order.materialPlan ?? []) {
        const reservedQty = roundQty(Number(item.reservedQty ?? 0));
        if (reservedQty <= 0) continue;
        await inventoryService.applyMovement(
          {
            materialId: String(item.materialId), type: 'RESERVATION_RELEASE', qty: reservedQty,
            refType: 'ORDER', refId: String(order._id), orderId: String(order._id), reason,
            idempotencyKey: `ORDER:${order._id}:RESERVATION_RELEASE:${String(item.materialId)}`, actorId: String(actorId ?? ''),
          },
          session,
        );
      }
    }
    transition(order, 'CANCELLED', actorId, reason);
    order.cancelReason = reason.slice(0, 500);
    order.cancelledAt = new Date();
    await order.save({ session });
    await auditService.log({ actorId, actorRole: context.actor?.role ?? context.actorRole ?? null, action: 'ORDER_CANCELLED', entityType: 'orders', entityId: order._id, summary: `Order ${order.orderNo} cancelled`, before: { status: fromStatus }, after: { status: 'CANCELLED', reason }, requestId: context.requestId ?? null });
    return { order: serializeOrder(order), replayed: false };
  });
}

/** `READY_FOR_DELIVERY → COMPLETED`; no production/quality shortcuts. */
export async function deliverOrder(orderId, input = {}, context = {}) {
  assertObjectId(orderId);
  const actorId = context.actor?.id ?? context.actorId ?? null;
  return withTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw AppError.notFound('Order not found');
    if (order.status === 'COMPLETED') return { order: serializeOrder(order), replayed: true };
    if (order.status !== 'READY_FOR_DELIVERY') throw new AppError('INVALID_STATE', 409, `Only READY_FOR_DELIVERY orders can be delivered; current status ${order.status}`);
    transition(order, 'COMPLETED', actorId, 'Order delivered');
    order.deliveredAt = new Date();
    order.deliveryNote = input.note ?? '';
    await order.save({ session });
    await auditService.log({ actorId, actorRole: context.actor?.role ?? context.actorRole ?? null, action: 'ORDER_DELIVERED', entityType: 'orders', entityId: order._id, summary: `Order ${order.orderNo} delivered`, before: { status: 'READY_FOR_DELIVERY' }, after: { status: 'COMPLETED' }, requestId: context.requestId ?? null });
    return { order: serializeOrder(order), replayed: false };
  });
}

/** UUID helper for API clients/tests; key is not secret. */
export function newIdempotencyKey() { return randomUUID(); }

// ---------------------------------------------------------------------------
// M4/M5 cross-module service boundary helpers. Only `orders` reads/writes the
// `Order` model; other modules call these functions, never the model.
// ---------------------------------------------------------------------------

/**
 * Read-only recommendation inputs (C1 pre-reservation view) for the AI route.
 * No stock changes, no order mutation.
 * @param {string} orderId
 */
export async function getRecommendationInputs(orderId) {
  assertObjectId(orderId);
  const order = await Order.findById(orderId);
  if (!order) throw AppError.notFound('Order not found');
  const plan = await buildMaterialPlan(order, null);
  return {
    order: serializeOrder(order),
    items: plan.map((p) => ({
      materialId: p.materialId,
      code: p.code,
      name: p.name,
      unit: p.unit,
      requiredQty: p.requiredQty,
      available: p.available,
      reorderLevel: p.reorderLevel ?? 0,
      packSize: p.packSize ?? 1,
    })),
  };
}

/**
 * Auto-reserve the outstanding stored `materialPlan` shortage after a goods
 * receipt. Uses the stored plan (not a recomputation) and only the remaining
 * `requiredQty - reservedQty`; never over-reserves. Advances the order to
 * `READY_FOR_PRODUCTION` only when every plan line is fully reserved.
 *
 * @param {string} orderId
 * @param {{actorId?:string|null, actorRole?:string|null, requestId?:string|null, reason?:string, sourceRef?:string|null, session?:import('mongoose').ClientSession|null}} [options]
 */
export async function autoReserveAfterReceipt(orderId, options = {}) {
  assertObjectId(orderId);
  const session = options.session ?? null;
  const actorId = options.actorId ?? null;
  const order = await Order.findById(orderId).session(session);
  if (!order) throw AppError.notFound('Order not found');
  if (order.status !== 'AWAITING_MATERIALS') return { autoReserved: [], orderStatus: order.status };

  const autoReserved = [];
  for (const item of order.materialPlan ?? []) {
    const requiredQty = roundQty(Number(item.requiredQty ?? 0));
    const currentReserved = roundQty(Number(item.reservedQty ?? 0));
    const remaining = roundQty(requiredQty - currentReserved);
    if (remaining <= 0) continue;

    const [material] = await inventoryService.getMaterialsByIds([String(item.materialId)], session);
    if (!material) throw new AppError('INVALID_STATE', 409, `Material ${item.code} no longer exists`);
    const available = roundQty(Number(material.onHand ?? 0) - Number(material.reserved ?? 0));
    const reserveQty = roundQty(Math.min(remaining, Math.max(0, available)));
    if (reserveQty <= 0) continue;

    await inventoryService.applyMovement(
      {
        materialId: String(item.materialId),
        type: 'RESERVE',
        qty: reserveQty,
        refType: 'ORDER',
        refId: String(order._id),
        orderId: String(order._id),
        reason: options.reason ?? `Auto-reserve after goods receipt for ${order.orderNo}`,
        // Include the receipt source so a later PO receipt can reserve more
        // without replaying (and mis-counting) this one.
        idempotencyKey: `ORDER:${order._id}:AUTORESERVE:${options.sourceRef ? String(options.sourceRef) : 'MANUAL'}:${String(item.materialId)}`,
        actorId: String(actorId ?? ''),
      },
      session,
    );
    item.reservedQty = roundQty(currentReserved + reserveQty);
    autoReserved.push({ materialId: String(item.materialId), code: item.code, qty: reserveQty });
  }

  const hasShortage = (order.materialPlan ?? []).some(
    (m) => roundQty(Number(m.requiredQty ?? 0) - Number(m.reservedQty ?? 0)) > 0,
  );
  if (!hasShortage && order.status === 'AWAITING_MATERIALS') {
    transition(order, 'READY_FOR_PRODUCTION', actorId, 'Materials fully reserved after goods receipt');
  }
  await order.save({ session });

  if (autoReserved.length > 0) {
    await auditService.log({
      actorId,
      actorRole: options.actorRole ?? null,
      action: 'ORDER_MATERIALS_RESERVED',
      entityType: 'orders',
      entityId: order._id,
      summary: `Order ${order.orderNo} auto-reserved after receipt`,
      after: { orderStatus: order.status, autoReserved },
      requestId: options.requestId ?? null,
    });
  }
  return { autoReserved, orderStatus: order.status };
}

/**
 * Record material issue against the order's stored plan (`issuedQty`) and move
 * the order into production on the first issue.
 *
 * @param {string} orderId
 * @param {{consumed:{materialId:string,qty:number}[], batchId:string, actorId?:string|null, actorRole?:string|null, requestId?:string|null, session?:import('mongoose').ClientSession|null}} options
 */
export async function recordBatchIssue(orderId, options) {
  assertObjectId(orderId);
  const session = options.session ?? null;
  const order = await Order.findById(orderId).session(session);
  if (!order) throw AppError.notFound('Order not found');
  if (!['READY_FOR_PRODUCTION', 'IN_PRODUCTION'].includes(order.status)) {
    throw new AppError('INVALID_STATE', 409, `Order cannot issue materials from ${order.status}`);
  }
  const consumed = options.consumed ?? [];
  for (const issue of consumed) {
    const item = (order.materialPlan ?? []).find((m) => String(m.materialId) === String(issue.materialId));
    if (item) item.issuedQty = roundQty(Number(item.issuedQty ?? 0) + Number(issue.qty ?? 0));
  }
  const fromStatus = order.status;
  if (order.status === 'READY_FOR_PRODUCTION') {
    transition(order, 'IN_PRODUCTION', options.actorId ?? null, 'Materials issued to batch');
  }
  await order.save({ session });
  await auditService.log({
    actorId: options.actorId ?? null,
    actorRole: options.actorRole ?? null,
    action: 'ORDER_MATERIALS_ISSUED',
    entityType: 'orders',
    entityId: order._id,
    summary: `Materials issued for ${order.orderNo} (batch ${options.batchId})`,
    before: { status: fromStatus },
    after: { status: order.status, batchId: options.batchId, materialCount: consumed.length },
    requestId: options.requestId ?? null,
  });
  return serializeOrder(order);
}

/**
 * Move an `IN_PRODUCTION` order to `QUALITY_CHECK` when every routing task of a
 * batch is fully verified. Idempotent for an order already in `QUALITY_CHECK`.
 * @param {string} orderId
 * @param {{actorId?:string|null, actorRole?:string|null, requestId?:string|null, reason?:string, session?:import('mongoose').ClientSession|null}} [options]
 */
export async function markQualityCheck(orderId, options = {}) {
  assertObjectId(orderId);
  const session = options.session ?? null;
  const order = await Order.findById(orderId).session(session);
  if (!order) throw AppError.notFound('Order not found');
  if (order.status === 'QUALITY_CHECK') return serializeOrder(order);
  if (order.status !== 'IN_PRODUCTION') {
    throw new AppError('INVALID_STATE', 409, `Order cannot move to QUALITY_CHECK from ${order.status}`);
  }
  transition(order, 'QUALITY_CHECK', options.actorId ?? null, options.reason ?? 'Production batch verified');
  await order.save({ session });
  await auditService.log({
    actorId: options.actorId ?? null,
    actorRole: options.actorRole ?? null,
    action: 'ORDER_STATUS_CHANGED',
    entityType: 'orders',
    entityId: order._id,
    summary: `Order ${order.orderNo} moved to quality check`,
    before: { status: 'IN_PRODUCTION' },
    after: { status: 'QUALITY_CHECK' },
    requestId: options.requestId ?? null,
  });
  return serializeOrder(order);
}

/**
 * Update `order.lines[].acceptedQty` from a batch quality inspection and move
 * `QUALITY_CHECK → IN_PRODUCTION` (rework/shortfall) or `QUALITY_CHECK → READY_FOR_DELIVERY`
 * when every order line has `acceptedQty >= qty`.
 * @param {string} orderId
 * @param {{lineNo:number, acceptedDelta:number, actorId?:string|null, actorRole?:string|null, requestId?:string|null, reason?:string, session?:import('mongoose').ClientSession|null}} options
 */
export async function recordQualityOutcome(orderId, options) {
  assertObjectId(orderId);
  const session = options.session ?? null;
  const order = await Order.findById(orderId).session(session);
  if (!order) throw AppError.notFound('Order not found');

  const line = (order.lines ?? []).find((l) => l.lineNo === options.lineNo);
  if (!line) throw new AppError('INVALID_STATE', 409, 'Order line not found');

  const acceptedDelta = Number(options.acceptedDelta ?? 0);
  if (acceptedDelta > 0) {
    line.acceptedQty = Math.min(Number(line.qty), Number(line.acceptedQty ?? 0) + acceptedDelta);
  }

  const allAccepted = (order.lines ?? []).every((l) => Number(l.acceptedQty ?? 0) >= Number(l.qty));
  const fromStatus = order.status;
  if (allAccepted && order.status !== 'READY_FOR_DELIVERY' && order.status !== 'COMPLETED') {
    if (order.status === 'IN_PRODUCTION') {
      transition(order, 'QUALITY_CHECK', options.actorId ?? null, options.reason ?? 'Reinspection completed');
    }
    if (order.status === 'QUALITY_CHECK') {
      transition(order, 'READY_FOR_DELIVERY', options.actorId ?? null, options.reason ?? 'All units accepted in QC');
    }
  } else if (!allAccepted && order.status === 'QUALITY_CHECK') {
    transition(order, 'IN_PRODUCTION', options.actorId ?? null, options.reason ?? 'Quality rework or shortfall');
  }

  await order.save({ session });
  if (fromStatus !== order.status || acceptedDelta > 0) {
    await auditService.log({
      actorId: options.actorId ?? null,
      actorRole: options.actorRole ?? null,
      action: 'ORDER_QUALITY_UPDATED',
      entityType: 'orders',
      entityId: order._id,
      summary: `Order ${order.orderNo} acceptedQty=${line.acceptedQty}/${line.qty}, status=${order.status}`,
      before: { status: fromStatus },
      after: { status: order.status, lineNo: line.lineNo, acceptedQty: line.acceptedQty },
      requestId: options.requestId ?? null,
    });
  }
  return serializeOrder(order);
}

export { serializeOrder };
