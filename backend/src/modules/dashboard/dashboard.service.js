/**
 * M7 Dashboard aggregation + 30-second in-memory cache.
 * All numbers come from real MongoDB collections; never fabricated.
 */
import { Order } from '../orders/order.model.js';
import { ProductionBatch } from '../production/productionBatch.model.js';
import { RawMaterial } from '../inventory/rawMaterial.model.js';
import { QualityInspection } from '../quality/qualityInspection.model.js';
import { Artisan } from '../artisans/artisan.model.js';
import { AttendanceRecord } from '../workforce/attendanceRecord.model.js';
import { WageEntry } from '../wages/wageEntry.model.js';
import { AuditLog } from '../../common/audit/auditLog.model.js';
import { dateKeyIST } from '../orders/orders.service.js';

const CACHE_TTL_MS = 30_000;
let summaryCache = { expiresAt: 0, data: null };

export function invalidateDashboardCache() {
  summaryCache = { expiresAt: 0, data: null };
}

async function computeRawSummary() {
  const today = dateKeyIST();
  const [orders, batches, materials, inspections, activeArtisans, todayAttendance, pendingWages] = await Promise.all([
    Order.find({}, { status: 1 }).lean(),
    ProductionBatch.find({}, { status: 1, plannedQty: 1, progress: 1 }).lean(),
    RawMaterial.find({ status: 'ACTIVE' }, { onHand: 1, reserved: 1, reorderLevel: 1 }).lean(),
    QualityInspection.find({}, { rejectedQty: 1, reworkQty: 1, scrapQty: 1 }).lean(),
    Artisan.countDocuments({ status: 'ACTIVE' }),
    AttendanceRecord.find({ dateKey: today }, { status: 1 }).lean(),
    WageEntry.find({ status: 'PENDING' }, { amountPaise: 1 }).lean(),
  ]);

  const totalOrders = orders.length;
  const completedOrders = orders.filter((o) => o.status === 'COMPLETED').length;
  const pendingOrders = orders.filter((o) => !['COMPLETED', 'CANCELLED'].includes(o.status)).length;

  const activeBatches = batches.filter((b) =>
    ['PLANNED', 'MATERIAL_ISSUED', 'IN_PROGRESS', 'PENDING_QC', 'REWORK'].includes(b.status),
  ).length;

  const nonCancelled = batches.filter((b) => b.status !== 'CANCELLED');
  let productionCompletionPct = 0;
  if (nonCancelled.length > 0) {
    const sumPct = nonCancelled.reduce((acc, b) => {
      if (['PENDING_QC', 'REWORK', 'QC_PASSED', 'CLOSED'].includes(b.status)) return acc + 100;
      const verifiedValues = Object.values(b.progress?.verifiedByTask ?? {});
      if (verifiedValues.length === 0 || !b.plannedQty) return acc;
      const avgTask = verifiedValues.reduce((s, v) => s + Number(v), 0) / verifiedValues.length;
      return acc + Math.min(100, Math.round((avgTask / b.plannedQty) * 100));
    }, 0);
    productionCompletionPct = Math.round(sumPct / nonCancelled.length);
  }

  const lowStockCount = materials.filter((m) => Number(m.onHand ?? 0) - Number(m.reserved ?? 0) < Number(m.reorderLevel ?? 0)).length;

  const defects = inspections.reduce(
    (acc, qi) => ({
      rejected: acc.rejected + Number(qi.rejectedQty ?? 0),
      reworked: acc.reworked + Number(qi.reworkQty ?? 0),
      scrapped: acc.scrapped + Number(qi.scrapQty ?? 0),
    }),
    { rejected: 0, reworked: 0, scrapped: 0 },
  );

  const presentToday = todayAttendance.filter((a) => a.status === 'PRESENT' || a.status === 'HALF_DAY').length;
  const pendingWagesPaise = pendingWages.reduce((s, w) => s + Number(w.amountPaise ?? 0), 0);

  return {
    orders: { total: totalOrders, pending: pendingOrders, completed: completedOrders },
    batches: { active: activeBatches },
    lowStockCount,
    productionCompletionPct,
    defects,
    attendanceToday: { present: presentToday, total: activeArtisans },
    pendingWagesPaise,
    generatedAt: new Date().toISOString(),
  };
}

/** Role-filtered dashboard summary (`GET /api/dashboard/summary`). */
export async function getSummary(role, { bypassCache = false } = {}) {
  const now = Date.now();
  if (bypassCache || !summaryCache.data || now >= summaryCache.expiresAt) {
    summaryCache = { data: await computeRawSummary(), expiresAt: now + CACHE_TTL_MS };
  }
  const raw = summaryCache.data;
  const out = { generatedAt: raw.generatedAt };

  if (['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'].includes(role)) {
    out.orders = raw.orders;
  }
  if (['ADMIN', 'MANAGER', 'SUPERVISOR', 'INSPECTOR'].includes(role)) {
    out.batches = raw.batches;
    out.productionCompletionPct = raw.productionCompletionPct;
    out.defects = raw.defects;
  }
  if (['ADMIN', 'MANAGER', 'STOREKEEPER', 'ACCOUNTANT'].includes(role)) {
    out.lowStockCount = raw.lowStockCount;
  }
  if (['ADMIN', 'MANAGER', 'SUPERVISOR'].includes(role)) {
    out.attendanceToday = raw.attendanceToday;
  }
  if (['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(role)) {
    out.pendingWagesPaise = raw.pendingWagesPaise;
  }
  return out;
}

/** Latest 20 audit log entries (`GET /api/dashboard/activity`). */
export async function getActivity() {
  const docs = await AuditLog.find({}, { actorRole: 1, action: 1, entityType: 1, entityId: 1, summary: 1, requestId: 1, at: 1 })
    .sort({ at: -1 })
    .limit(20)
    .lean();
  return docs.map((d) => ({
    id: String(d._id),
    actorRole: d.actorRole ?? null,
    action: d.action,
    entityType: d.entityType,
    entityId: String(d.entityId),
    summary: d.summary ?? '',
    requestId: d.requestId ?? null,
    at: d.at,
  }));
}
