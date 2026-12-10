/**
 * Attendance service. One record per artisan per day, upserted. Future dates are
 * rejected. Re-marking updates the same document and writes an audit log.
 */
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { pagination, pageMeta } from '../../common/utils/pagination.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as ordersService from '../orders/orders.service.js';
import * as artisansService from '../artisans/artisans.service.js';
import * as batchesService from '../production/batches.service.js';
import { AttendanceRecord } from './attendanceRecord.model.js';

function todayKey() { return ordersService.dateKeyIST(); }

function serializeAttendance(doc, artisan) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    artisanId: String(raw.artisanId),
    artisanNo: artisan?.artisanNo ?? '',
    artisanName: artisan?.name ?? '',
    dateKey: raw.dateKey,
    status: raw.status,
    batchId: raw.batchId ? String(raw.batchId) : null,
    markedBy: String(raw.markedBy),
    clientRequestId: raw.clientRequestId ?? null,
    note: raw.note ?? '',
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

/**
 * Bulk upsert. `records` are validated upstream. A future `dateKey` is rejected.
 * @param {{dateKey:string, batchId?:string, records:{artisanId:string,status:string,clientRequestId?:string,note?:string}[]}} input
 * @param {{actorId?:string|null, actorRole?:string|null, requestId?:string|null}} context
 */
export async function markAttendanceBulk(input, context = {}) {
  const today = todayKey();
  if (input.dateKey > today) throw new AppError('VALIDATION_ERROR', 422, 'Attendance date cannot be in the future');
  if (input.batchId && !(await batchesService.batchExists(input.batchId))) throw AppError.notFound('Batch not found');

  const actorId = context.actorId ?? context.actor?.id ?? null;
  if (!actorId) throw new AppError('VALIDATION_ERROR', 422, 'actorId is required');
  assertObjectId(String(actorId), 'actorId');

  const results = [];
  let created = 0;
  let updated = 0;
  for (const record of input.records) {
    const artisan = await artisansService.getArtisanForService(record.artisanId);
    if (artisan.status !== 'ACTIVE') throw new AppError('INVALID_STATE', 409, `Artisan ${artisan.artisanNo} is inactive`);
    const existing = await AttendanceRecord.findOne({ artisanId: record.artisanId, dateKey: input.dateKey }).lean();
    let doc;
    try {
      doc = await AttendanceRecord.findOneAndUpdate(
        { artisanId: record.artisanId, dateKey: input.dateKey },
        {
          $set: {
            status: record.status,
            batchId: input.batchId ?? null,
            markedBy: actorId,
            clientRequestId: record.clientRequestId ?? null,
            note: record.note ?? '',
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    } catch (err) {
      if (err && typeof err === 'object' && /** @type {{code?:number}} */ (err).code === 11000 && record.clientRequestId) {
        doc = await AttendanceRecord.findOne({ clientRequestId: record.clientRequestId });
        if (!doc) throw err;
      } else {
        throw err;
      }
    }
    if (existing) updated += 1;
    else created += 1;
    results.push(serializeAttendance(doc, artisan));
  }

  await auditService.log({
    actorId,
    actorRole: context.actorRole ?? context.actor?.role ?? null,
    action: 'ATTENDANCE_MARKED',
    entityType: 'attendanceRecords',
    entityId: input.dateKey,
    summary: `Attendance marked for ${input.dateKey} (${results.length} artisan(s))`,
    after: { dateKey: input.dateKey, batchId: input.batchId ?? null, records: results.map((r) => ({ artisanNo: r.artisanNo, status: r.status })) },
    requestId: context.requestId ?? null,
  });

  return { dateKey: input.dateKey, records: results, summary: { total: results.length, created, updated } };
}

/**
 * List attendance. For ARTISAN the caller forces `artisanId` from the token.
 * @param {object} query
 */
export async function listAttendance(query = {}) {
  const filter = {};
  if (query.dateKey) filter.dateKey = query.dateKey;
  if (query.artisanId) filter.artisanId = query.artisanId;
  if (query.from || query.to) {
    filter.$and = [];
    if (query.from) filter.$and.push({ $expr: { $gte: ['$dateKey', query.from] } });
    if (query.to) filter.$and.push({ $expr: { $lte: ['$dateKey', query.to] } });
  }
  const { page, limit, skip } = pagination(query);
  const [docs, total] = await Promise.all([
    AttendanceRecord.find(filter).sort({ dateKey: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    AttendanceRecord.countDocuments(filter),
  ]);
  const artisanIds = [...new Set(docs.map((d) => String(d.artisanId)))];
  const artisans = new Map();
  for (const id of artisanIds) {
    try {
      artisans.set(id, await artisansService.getArtisanForService(id));
    } catch {
      artisans.set(id, null);
    }
  }
  return { items: docs.map((doc) => serializeAttendance(doc, artisans.get(String(doc.artisanId)))), meta: pageMeta(total, page, limit) };
}

export { serializeAttendance };
