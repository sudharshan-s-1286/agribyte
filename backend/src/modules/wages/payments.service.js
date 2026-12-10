/**
 * M6 payment recording and forward-recovery reconciliation (Blueprint Section 12.7).
 * Five-layer duplicate payment prevention:
 *   1) Frontend single-submit + stable UUID per open form
 *   2) Unique `paymentRecords.idempotencyKey` (replay vs 409 IDEMPOTENCY_KEY_REUSED)
 *   3) Unique multikey index on `paymentRecords.wageEntryIds`
 *   4) Conditional `WageEntry.updateMany` (status=PENDING, paymentId=null) checking modifiedCount
 *   5) `PAYMENT_RECORDED` audit log
 */
import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { pagination, pageMeta } from '../../common/utils/pagination.js';
import { nextSequence, padSequence } from '../../common/utils/sequence.js';
import { withTransaction } from '../../common/utils/withTransaction.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as artisansService from '../artisans/artisans.service.js';
import { WageEntry } from './wageEntry.model.js';
import { PaymentRecord } from './paymentRecord.model.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function serializePayment(doc, extras = {}) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    paymentNo: raw.paymentNo,
    artisanId: String(raw.artisanId),
    artisanNo: extras.artisanNo ?? undefined,
    artisanName: extras.artisanName ?? undefined,
    wageEntryIds: (raw.wageEntryIds ?? []).map(String),
    totalPaise: Number(raw.totalPaise),
    method: raw.method,
    referenceNo: raw.referenceNo ?? '',
    paidAt: raw.paidAt,
    paidBy: String(raw.paidBy),
    status: raw.status,
    note: raw.note ?? '',
    createdAt: raw.createdAt ?? null,
  };
}

async function allocatePaymentNo() {
  for (;;) {
    const seq = await nextSequence('paymentRecord');
    const paymentNo = `PAY-${padSequence(seq, 4)}`;
    if (!(await PaymentRecord.exists({ paymentNo }))) return paymentNo;
  }
}

function hashPaymentPayload(input) {
  const normalized = {
    artisanId: String(input.artisanId),
    wageEntryIds: [...input.wageEntryIds].map(String).sort(),
    method: input.method,
    referenceNo: input.referenceNo ?? '',
    note: input.note ?? '',
  };
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

/**
 * Record an artisan wage payment (`POST /api/payments`).
 * @param {object} input
 * @param {{idempotencyKey:string, actorId:string, actorRole?:string|null, requestId?:string|null}} context
 */
export async function createPayment(input, context = {}) {
  const key = String(context.idempotencyKey ?? '').trim();
  if (!UUID_RE.test(key)) throw new AppError('VALIDATION_ERROR', 422, 'Idempotency-Key must be a valid UUID');
  const actorId = context.actorId ?? context.actor?.id ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'paidBy is required');
  assertObjectId(String(actorId), 'actorId');
  assertObjectId(input.artisanId, 'artisanId');

  const payloadHash = hashPaymentPayload(input);
  const existingByKey = await PaymentRecord.findOne({ idempotencyKey: key }).lean();
  if (existingByKey) {
    if (existingByKey.payloadHash !== payloadHash) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Idempotency-Key was reused with a different payload');
    }
    if (existingByKey.status === 'INITIATED') {
      return reconcilePayment(String(existingByKey._id), context);
    }
    return { ...serializePayment(existingByKey), replayed: true };
  }

  const artisan = await artisansService.getArtisanForService(input.artisanId);
  for (const weId of input.wageEntryIds) assertObjectId(weId, 'wageEntryId');
  const wageEntries = (await Promise.all(input.wageEntryIds.map((id) => WageEntry.findById(id).lean()))).filter(Boolean);
  if (wageEntries.length !== input.wageEntryIds.length) {
    throw new AppError('NOT_FOUND', 404, 'One or more wage entries not found');
  }
  for (const we of wageEntries) {
    if (String(we.artisanId) !== String(input.artisanId)) {
      throw new AppError('VALIDATION_ERROR', 422, `Wage entry ${we.wageNo} does not belong to artisan ${artisan.artisanNo}`);
    }
    if (we.status !== 'PENDING' || we.paymentId) {
      throw new AppError('ALREADY_PAID', 409, `${we.wageNo} is already paid`);
    }
  }

  // Server re-reads and sums totalPaise — never trusts client total.
  const totalPaise = wageEntries.reduce((sum, we) => sum + Number(we.amountPaise), 0);
  const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
  if (Number.isNaN(paidAt.getTime())) throw new AppError('VALIDATION_ERROR', 422, 'Invalid paidAt date');

  const paymentNo = await allocatePaymentNo();

  try {
    const result = await withTransaction(async (session) => {
      const initialStatus = session ? 'RECORDED' : 'INITIATED';
      const [created] = await PaymentRecord.create(
        [
          {
            paymentNo,
            artisanId: input.artisanId,
            wageEntryIds: input.wageEntryIds,
            totalPaise,
            method: input.method,
            referenceNo: input.referenceNo ?? '',
            paidAt,
            paidBy: actorId,
            status: initialStatus,
            idempotencyKey: key,
            payloadHash,
            note: input.note ?? '',
          },
        ],
        { session },
      );

      const wageObjectIds = input.wageEntryIds.map((id) => new mongoose.Types.ObjectId(String(id)));
      const updateRes = await WageEntry.collection.updateMany(
        {
          _id: { $in: wageObjectIds },
          artisanId: new mongoose.Types.ObjectId(String(input.artisanId)),
          status: 'PENDING',
          paymentId: null,
        },
        { $set: { status: 'PAID', paymentId: created._id, paidAt } },
        { session },
      );

      if (updateRes.modifiedCount !== input.wageEntryIds.length) {
        throw new AppError('ALREADY_PAID', 409, 'One or more wage entries were already paid concurrently');
      }

      if (!session) {
        await PaymentRecord.updateOne({ _id: created._id }, { $set: { status: 'RECORDED' } });
        created.status = 'RECORDED';
      }

      await auditService.log({
        actorId,
        actorRole: context.actorRole ?? context.actor?.role ?? null,
        action: 'PAYMENT_RECORDED',
        entityType: 'paymentRecords',
        entityId: created._id,
        summary: `${paymentNo} ₹${(totalPaise / 100).toFixed(2)} to ${artisan.artisanNo}`,
        after: {
          paymentNo,
          artisanId: String(input.artisanId),
          wageEntryIds: input.wageEntryIds.map(String),
          totalPaise,
          method: input.method,
        },
        requestId: context.requestId ?? null,
      });

      return { ...serializePayment(created, { artisanNo: artisan.artisanNo, artisanName: artisan.name }), replayed: false };
    });

    return result;
  } catch (err) {
    if (err?.code === 11000) {
      const byKey = await PaymentRecord.findOne({ idempotencyKey: key }).lean();
      if (byKey) {
        if (byKey.payloadHash !== payloadHash) {
          throw new AppError('IDEMPOTENCY_KEY_REUSED', 409, 'Idempotency-Key was reused with a different payload');
        }
        return { ...serializePayment(byKey), replayed: true };
      }
      throw new AppError('ALREADY_PAID', 409, 'One or more wage entries are already linked to another payment');
    }
    throw err;
  }
}

/**
 * Idempotent forward-recovery for an `INITIATED` payment (`POST /api/payments/:id/reconcile`).
 */
export async function reconcilePayment(paymentId, context = {}) {
  assertObjectId(paymentId);
  const payment = await PaymentRecord.findById(paymentId);
  if (!payment) throw AppError.notFound('Payment not found');
  if (payment.status === 'RECORDED') {
    return { ...serializePayment(payment), replayed: true };
  }

  const paidAt = payment.paidAt ?? new Date();
  await WageEntry.collection.updateMany(
    {
      _id: { $in: payment.wageEntryIds },
      artisanId: payment.artisanId,
      status: 'PENDING',
      paymentId: null,
    },
    { $set: { status: 'PAID', paymentId: payment._id, paidAt } },
  );

  const settledCount = await WageEntry.collection.countDocuments({
    _id: { $in: payment.wageEntryIds },
    paymentId: payment._id,
    status: 'PAID',
  });
  if (settledCount !== payment.wageEntryIds.length) {
    throw new AppError('ALREADY_PAID', 409, 'Unable to reconcile: some wage entries belong to another payment');
  }

  payment.status = 'RECORDED';
  await payment.save();

  await auditService.log({
    actorId: context.actorId ?? context.actor?.id ?? null,
    actorRole: context.actorRole ?? context.actor?.role ?? null,
    action: 'PAYMENT_RECORDED',
    entityType: 'paymentRecords',
    entityId: payment._id,
    summary: `${payment.paymentNo} reconciled`,
    after: { paymentNo: payment.paymentNo, status: 'RECORDED', totalPaise: payment.totalPaise },
    requestId: context.requestId ?? null,
  });

  return { ...serializePayment(payment), replayed: false };
}

export async function listPayments(query = {}, options = {}) {
  const filter = {};
  if (options.artisanId) {
    filter.artisanId = options.artisanId;
  } else if (query.artisanId) {
    assertObjectId(query.artisanId, 'artisanId');
    filter.artisanId = query.artisanId;
  }
  if (query.status) filter.status = query.status;

  const { page, limit, skip } = pagination(query);
  const [docs, total] = await Promise.all([
    PaymentRecord.find(filter).sort({ paidAt: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    PaymentRecord.countDocuments(filter),
  ]);

  const artisanCache = new Map();
  const items = [];
  for (const doc of docs) {
    let artisan = artisanCache.get(String(doc.artisanId));
    if (!artisan) {
      artisan = await artisansService.getArtisanForService(String(doc.artisanId));
      artisanCache.set(String(doc.artisanId), artisan);
    }
    items.push(serializePayment(doc, { artisanNo: artisan.artisanNo, artisanName: artisan.name }));
  }
  return { items, meta: pageMeta(total, page, limit) };
}

export async function getPayment(id, options = {}) {
  assertObjectId(id);
  const filter = { _id: id };
  if (options.artisanId) filter.artisanId = options.artisanId;
  const doc = await PaymentRecord.findOne(filter).lean();
  if (!doc) throw AppError.notFound('Payment not found');
  const artisan = await artisansService.getArtisanForService(String(doc.artisanId));
  return serializePayment(doc, { artisanNo: artisan.artisanNo, artisanName: artisan.name });
}
