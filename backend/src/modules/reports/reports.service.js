/**
 * M7 Three MVP Reports:
 *   1) Inventory Status (`/api/reports/inventory-status`)
 *   2) Production Summary (`/api/reports/production-summary`)
 *   3) Wage Payment Statement (`/api/reports/wage-payment-statement`)
 */
import { roundQty } from '../../common/utils/roundQty.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { RawMaterial } from '../inventory/rawMaterial.model.js';
import { ProductionBatch } from '../production/productionBatch.model.js';
import { QualityInspection } from '../quality/qualityInspection.model.js';
import { Artisan } from '../artisans/artisan.model.js';
import { WageEntry } from '../wages/wageEntry.model.js';
import { PaymentRecord } from '../wages/paymentRecord.model.js';

export async function getInventoryStatusReport(query = {}) {
  const filter = { status: 'ACTIVE' };
  const docs = await RawMaterial.find(filter).sort({ code: 1 }).lean();
  let items = docs.map((m) => {
    const onHand = roundQty(Number(m.onHand ?? 0));
    const reserved = roundQty(Number(m.reserved ?? 0));
    const available = roundQty(onHand - reserved);
    const reorderLevel = roundQty(Number(m.reorderLevel ?? 0));
    return {
      id: String(m._id),
      code: m.code,
      name: m.name,
      unit: m.unit,
      onHand,
      reserved,
      available,
      reorderLevel,
      lowStock: available < reorderLevel,
    };
  });
  if (query.lowStock === 'true') {
    items = items.filter((i) => i.lowStock);
  }
  return {
    items,
    summary: { totalMaterials: items.length, lowStockCount: items.filter((i) => i.lowStock).length },
  };
}

export async function getProductionSummaryReport(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  const batches = await ProductionBatch.find(filter).sort({ createdAt: -1 }).lean();
  const inspections = await QualityInspection.find({}).lean();
  const inspByBatch = new Map();
  for (const qi of inspections) {
    const key = String(qi.batchId);
    const cur = inspByBatch.get(key) ?? { acceptedQty: 0, rejectedQty: 0 };
    cur.acceptedQty += Number(qi.acceptedQty ?? 0);
    cur.rejectedQty += Number(qi.rejectedQty ?? 0);
    inspByBatch.set(key, cur);
  }

  const items = batches.map((b) => {
    const verifiedMap = b.progress?.verifiedByTask ?? {};
    const verifiedVals = Object.values(verifiedMap).map(Number);
    const minVerified = verifiedVals.length > 0 ? Math.min(...verifiedVals) : 0;
    const progressPct = b.plannedQty > 0 ? Math.min(100, Math.round((minVerified / b.plannedQty) * 100)) : 0;
    const qc = inspByBatch.get(String(b._id)) ?? {
      acceptedQty: Number(b.progress?.acceptedQty ?? 0),
      rejectedQty: Number(b.progress?.rejectedQty ?? 0),
    };
    return {
      id: String(b._id),
      batchNo: b.batchNo,
      orderNo: b.orderNo,
      productName: b.productName,
      plannedQty: Number(b.plannedQty),
      verifiedQty: minVerified,
      progressPct,
      acceptedQty: qc.acceptedQty,
      rejectedQty: qc.rejectedQty,
      status: b.status,
    };
  });

  return { items, summary: { totalBatches: items.length } };
}

export async function getWagePaymentStatementReport(query = {}) {
  const wageFilter = {};
  if (query.artisanId) {
    assertObjectId(query.artisanId, 'artisanId');
    wageFilter.artisanId = query.artisanId;
  }
  const [artisans, wagesAll, paymentsAll] = await Promise.all([
    Artisan.find({}).sort({ artisanNo: 1 }).lean(),
    WageEntry.find(wageFilter).sort({ createdAt: 1 }).lean(),
    PaymentRecord.find(query.artisanId ? { artisanId: query.artisanId } : {}).sort({ paidAt: -1 }).lean(),
  ]);

  const wages = wagesAll.filter(
    (w) => (!query.from || w.periodFromKey >= query.from) && (!query.to || w.periodToKey <= query.to),
  );
  const artisanMap = new Map(artisans.map((a) => [String(a._id), a]));

  const byArtisan = new Map();
  for (const w of wages) {
    const artId = String(w.artisanId);
    const art = artisanMap.get(artId);
    if (!byArtisan.has(artId)) {
      byArtisan.set(artId, {
        artisanId: artId,
        artisanNo: art?.artisanNo ?? '',
        artisanName: art?.name ?? '',
        totalQty: 0,
        pendingPaise: 0,
        paidPaise: 0,
        totalPaise: 0,
        paymentTotalPaise: 0,
        entries: [],
      });
    }
    const row = byArtisan.get(artId);
    row.totalQty += Number(w.qty);
    row.totalPaise += Number(w.amountPaise);
    if (w.status === 'PENDING') row.pendingPaise += Number(w.amountPaise);
    else row.paidPaise += Number(w.amountPaise);
    row.entries.push({
      wageNo: w.wageNo,
      taskCode: w.taskCode,
      qty: Number(w.qty),
      ratePaise: Number(w.ratePaise),
      amountPaise: Number(w.amountPaise),
      status: w.status,
    });
  }

  for (const p of paymentsAll) {
    const artId = String(p.artisanId);
    const row = byArtisan.get(artId);
    if (row && p.status === 'RECORDED') {
      row.paymentTotalPaise += Number(p.totalPaise);
    }
  }

  const items = [...byArtisan.values()];
  return {
    items,
    summary: {
      artisanCount: items.length,
      pendingPaise: items.reduce((s, r) => s + r.pendingPaise, 0),
      paidPaise: items.reduce((s, r) => s + r.paidPaise, 0),
      totalPaise: items.reduce((s, r) => s + r.totalPaise, 0),
    },
  };
}
