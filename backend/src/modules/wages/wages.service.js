/**
 * M6 wage rates (immutable, effective-dated) + deterministic wage preview & run.
 * Eligibility: entry VERIFIED and batch status in {REWORK, QC_PASSED, CLOSED}
 * (covered by an INITIAL inspection). Payable = verified - held - scrapped - generated.
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { pagination, pageMeta } from '../../common/utils/pagination.js';
import { nextSequence, padSequence } from '../../common/utils/sequence.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as productsService from '../masterdata/products.service.js';
import * as artisansService from '../artisans/artisans.service.js';
import * as batchesService from '../production/batches.service.js';
import * as productionEntriesService from '../production/productionEntries.service.js';
import * as qualityService from '../quality/quality.service.js';
import { WageRate } from './wageRate.model.js';
import { WageEntry } from './wageEntry.model.js';

const ELIGIBLE_BATCH_STATUSES = new Set(['REWORK', 'QC_PASSED', 'CLOSED']);

function serializeRate(doc) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    productId: String(raw.productId),
    taskCode: raw.taskCode,
    ratePaise: Number(raw.ratePaise),
    effectiveFromKey: raw.effectiveFromKey,
    status: raw.status,
    createdBy: raw.createdBy ? String(raw.createdBy) : null,
    createdAt: raw.createdAt ?? null,
  };
}

function serializeWageEntry(doc, extras = {}) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    wageNo: raw.wageNo,
    artisanId: String(raw.artisanId),
    artisanNo: extras.artisanNo ?? undefined,
    artisanName: extras.artisanName ?? undefined,
    productionEntryId: String(raw.productionEntryId),
    batchId: String(raw.batchId),
    taskCode: raw.taskCode,
    qty: Number(raw.qty),
    ratePaise: Number(raw.ratePaise),
    amountPaise: Number(raw.amountPaise),
    calc: {
      verifiedQty: Number(raw.calc?.verifiedQty ?? 0),
      heldQty: Number(raw.calc?.heldQty ?? 0),
      scrappedQty: Number(raw.calc?.scrappedQty ?? 0),
      previouslyGeneratedQty: Number(raw.calc?.previouslyGeneratedQty ?? 0),
    },
    runKey: raw.runKey,
    periodFromKey: raw.periodFromKey,
    periodToKey: raw.periodToKey,
    status: raw.status,
    paymentId: raw.paymentId ? String(raw.paymentId) : null,
    paidAt: raw.paidAt ?? null,
    idempotencyKey: raw.idempotencyKey,
    createdAt: raw.createdAt ?? null,
  };
}

async function allocateWageNo() {
  for (;;) {
    const seq = await nextSequence('wageEntry');
    const wageNo = `WG-${padSequence(seq, 4)}`;
    if (!(await WageEntry.exists({ wageNo }))) return wageNo;
  }
}

export async function createWageRate(input, context = {}) {
  const product = await productsService.getProduct(input.productId);
  if (product.status !== 'ACTIVE') throw new AppError('INVALID_STATE', 409, 'Product must be ACTIVE');
  const routingCodes = (product.routing ?? []).map((r) => r.taskCode);
  if (!routingCodes.includes(input.taskCode)) {
    throw new AppError('VALIDATION_ERROR', 422, `Task ${input.taskCode} is not in product ${product.sku} routing`);
  }
  const actorId = context.actorId ?? context.actor?.id ?? null;
  try {
    const created = await WageRate.create({
      productId: input.productId,
      taskCode: input.taskCode,
      ratePaise: input.ratePaise,
      effectiveFromKey: input.effectiveFromKey,
      status: 'ACTIVE',
      createdBy: actorId,
    });
    await auditService.log({
      actorId,
      actorRole: context.actorRole ?? context.actor?.role ?? null,
      action: 'WAGE_RATE_CREATED',
      entityType: 'wageRates',
      entityId: created._id,
      summary: `Wage rate ${product.sku} ${input.taskCode} = ${input.ratePaise} paise from ${input.effectiveFromKey}`,
      after: { productId: input.productId, taskCode: input.taskCode, ratePaise: input.ratePaise, effectiveFromKey: input.effectiveFromKey },
      requestId: context.requestId ?? null,
    });
    return serializeRate(created);
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError('DUPLICATE', 409, 'A wage rate already exists for this product, task, and effective date');
    }
    throw err;
  }
}

export async function listWageRates(query = {}) {
  const filter = {};
  if (query.productId) filter.productId = query.productId;
  if (query.taskCode) filter.taskCode = query.taskCode;
  if (query.status) filter.status = query.status;
  const { page, limit, skip } = pagination(query);
  const [docs, total] = await Promise.all([
    WageRate.find(filter).sort({ effectiveFromKey: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    WageRate.countDocuments(filter),
  ]);
  return { items: docs.map(serializeRate), meta: pageMeta(total, page, limit) };
}

async function resolveRateForEntry(productId, taskCode, workDateKey) {
  const rates = await WageRate.find({
    productId,
    taskCode,
    status: 'ACTIVE',
  })
    .sort({ effectiveFromKey: -1, createdAt: -1 })
    .lean();
  const rate = rates.find((r) => r.effectiveFromKey <= workDateKey);
  if (!rate) {
    throw new AppError('VALIDATION_ERROR', 422, `No active wage rate for task ${taskCode} on or before ${workDateKey}`);
  }
  return Number(rate.ratePaise);
}

/** Deterministic read-only wage preview (`GET /api/wages/preview`). */
export async function previewWages(query = {}) {
  const entries = await productionEntriesService.listVerifiedEntriesInPeriod({
    from: query.from,
    to: query.to,
    artisanId: query.artisanId,
  });
  if (entries.length === 0) return { lines: [], totalPaise: 0 };

  const batchIds = [...new Set(entries.map((e) => String(e.batchId)))];
  const batches = await batchesService.getBatchesByIds(batchIds);
  const batchById = new Map(batches.map((b) => [String(b.id), b]));

  const inspectedMap = new Map();
  for (const b of batches) {
    if (ELIGIBLE_BATCH_STATUSES.has(b.status)) {
      inspectedMap.set(String(b.id), await qualityService.hasInitialInspection(String(b.id)));
    } else {
      inspectedMap.set(String(b.id), false);
    }
  }

  const artisanCache = new Map();
  const lines = [];
  let totalPaise = 0;

  for (const entry of entries) {
    const batch = batchById.get(String(entry.batchId));
    if (!batch || !ELIGIBLE_BATCH_STATUSES.has(batch.status) || !inspectedMap.get(String(batch.id))) {
      continue;
    }
    const verifiedQty = Number(entry.verifiedQty ?? 0);
    const heldQty = Number(entry.heldQty ?? 0);
    const scrappedQty = Number(entry.scrappedQty ?? 0);
    const previouslyGeneratedQty = Number(entry.wageGeneratedQty ?? 0);
    const payableQty = verifiedQty - heldQty - scrappedQty - previouslyGeneratedQty;
    if (payableQty <= 0) continue;

    const ratePaise = await resolveRateForEntry(batch.productId, entry.taskCode, entry.workDateKey);
    const amountPaise = payableQty * ratePaise;
    totalPaise += amountPaise;

    let artisan = artisanCache.get(String(entry.artisanId));
    if (!artisan) {
      artisan = await artisansService.getArtisanForService(String(entry.artisanId));
      artisanCache.set(String(entry.artisanId), artisan);
    }

    lines.push({
      productionEntryId: String(entry.id),
      entryNo: entry.entryNo,
      artisanId: String(entry.artisanId),
      artisanNo: artisan.artisanNo,
      artisanName: artisan.name,
      batchId: String(batch.id),
      batchNo: batch.batchNo,
      taskCode: entry.taskCode,
      workDateKey: entry.workDateKey,
      verifiedQty,
      heldQty,
      scrappedQty,
      previouslyGeneratedQty,
      alreadyGeneratedQty: previouslyGeneratedQty,
      payableQty,
      ratePaise,
      amountPaise,
    });
  }

  return { lines, totalPaise };
}

/** Generate keyed `wageEntries` for eligible slices (`POST /api/wages/run`). */
export async function runWages(input, context = {}) {
  const { lines } = await previewWages({ from: input.from, to: input.to });
  const allowedArtisans = input.artisanIds?.length ? new Set(input.artisanIds.map(String)) : null;
  const filtered = allowedArtisans ? lines.filter((l) => allowedArtisans.has(String(l.artisanId))) : lines;

  const runKey = `RUN-${input.from}-${input.to}-${randomUUID().slice(0, 8)}`;
  const actorId = context.actorId ?? context.actor?.id ?? null;
  let created = 0;
  let skipped = 0;
  let totalPaise = 0;
  const items = [];

  for (const line of filtered) {
    const cumAfter = line.previouslyGeneratedQty + line.payableQty;
    const idempotencyKey = `WE:${line.productionEntryId}:${cumAfter}`;
    const existing = await WageEntry.findOne({ idempotencyKey }).lean();
    if (existing) {
      skipped += 1;
      continue;
    }
    const wageNo = await allocateWageNo();
    try {
      const doc = await WageEntry.create({
        wageNo,
        artisanId: line.artisanId,
        productionEntryId: line.productionEntryId,
        batchId: line.batchId,
        taskCode: line.taskCode,
        qty: line.payableQty,
        ratePaise: line.ratePaise,
        amountPaise: line.amountPaise,
        calc: {
          verifiedQty: line.verifiedQty,
          heldQty: line.heldQty,
          scrappedQty: line.scrappedQty,
          previouslyGeneratedQty: line.previouslyGeneratedQty,
        },
        runKey,
        periodFromKey: input.from,
        periodToKey: input.to,
        status: 'PENDING',
        idempotencyKey,
      });
      await productionEntriesService.incrementWageGeneratedQty(line.productionEntryId, {
        deltaQty: line.payableQty,
        expectedPrevGenerated: line.previouslyGeneratedQty,
      });
      created += 1;
      totalPaise += line.amountPaise;
      items.push(serializeWageEntry(doc, { artisanNo: line.artisanNo, artisanName: line.artisanName }));
    } catch (err) {
      if (err?.code === 11000) {
        skipped += 1;
        continue;
      }
      throw err;
    }
  }

  await auditService.log({
    actorId,
    actorRole: context.actorRole ?? context.actor?.role ?? null,
    action: 'WAGES_GENERATED',
    entityType: 'wageEntries',
    entityId: runKey,
    summary: `Wage run ${runKey}: created=${created}, skipped=${skipped}, totalPaise=${totalPaise}`,
    after: { runKey, from: input.from, to: input.to, created, skipped, totalPaise },
    requestId: context.requestId ?? null,
  });

  return { runKey, created, skipped, totalPaise, items };
}

export async function listWages(query = {}, options = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (options.artisanId) {
    filter.artisanId = options.artisanId;
  } else if (query.artisanId) {
    assertObjectId(query.artisanId, 'artisanId');
    filter.artisanId = query.artisanId;
  }
  const { page, limit, skip } = pagination(query);
  const allDocs = await WageEntry.find(filter).sort({ createdAt: -1 }).lean();
  const filtered = allDocs.filter((d) => (!query.from || d.periodFromKey >= query.from) && (!query.to || d.periodToKey <= query.to));
  const total = filtered.length;
  const docs = filtered.slice(skip, skip + limit);

  const artisanCache = new Map();
  const items = [];
  for (const doc of docs) {
    let artisan = artisanCache.get(String(doc.artisanId));
    if (!artisan) {
      artisan = await artisansService.getArtisanForService(String(doc.artisanId));
      artisanCache.set(String(doc.artisanId), artisan);
    }
    items.push(serializeWageEntry(doc, { artisanNo: artisan.artisanNo, artisanName: artisan.name }));
  }
  return { items, meta: pageMeta(total, page, limit) };
}
