/**
 * Dashboard data derivation — pure functions over REAL records returned by the
 * existing APIs. Nothing here invents values: comparisons/trends are returned
 * as null when there is no history to compare against.
 */
import { listOrders } from '../../api/orders.js';
import { dayKey, toDate } from '../../lib/format.js';

const DAY = 86_400_000;
const CLOSED_ORDER = new Set(['COMPLETED', 'CANCELLED']);
const OPEN_BATCH_EXCLUDED = new Set(['CLOSED', 'CANCELLED', 'QC_PASSED']);

/** @param {Date} date @param {number} days */
export function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

/** Monday-start week. @param {Date} date */
export function startOfWeek(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (d.getDay() + 6) % 7;
  return addDays(d, -offset);
}

/**
 * Page through orders newest-first until `sinceKey` is passed (max `maxPages`).
 * @returns {Promise<{items: object[], partial: boolean}>} partial=true if the window may be incomplete.
 */
export async function fetchOrdersSince(sinceKey, { maxPages = 5, limit = 100 } = {}) {
  const items = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const { items: batch, meta } = await listOrders({ page, limit, sort: '-orderDate' });
    items.push(...batch);
    const oldest = batch[batch.length - 1]?.orderDate;
    const total = Number(meta?.total ?? 0);
    if (batch.length < limit || !oldest || oldest < sinceKey || items.length >= total) return { items, partial: false };
  }
  return { items, partial: true };
}

/**
 * Booked order value (non-cancelled, by orderDate) for the last 30 days vs the
 * 30 days before, plus a daily series for the sparkline.
 * @param {object[]} orders @param {Date} today
 */
export function orderValueWindow(orders, today) {
  const end = addDays(today, 1); // exclusive
  const start = addDays(today, -29);
  const prevStart = addDays(today, -59);
  const daily = new Array(30).fill(0);
  let current = 0;
  let previous = 0;
  let hasPrevious = false;
  for (const order of orders) {
    if (order.status === 'CANCELLED') continue;
    const date = toDate(order.orderDate);
    if (!date) continue;
    const value = Number(order.totalPaise ?? 0);
    if (date >= start && date < end) {
      current += value;
      daily[Math.round((date - start) / DAY)] += value;
    } else if (date >= prevStart && date < start) {
      previous += value;
      hasPrevious = true;
    }
  }
  const pct = hasPrevious && previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
  return { current, previous: hasPrevious ? previous : null, pct, daily };
}

/**
 * Weekly order value (Mon-start) for the last `weeks` weeks, oldest first.
 * @param {object[]} orders @param {Date} today @param {number} weeks
 */
export function weeklyOrderValue(orders, today, weeks = 12) {
  const thisWeek = startOfWeek(today);
  const first = addDays(thisWeek, -7 * (weeks - 1));
  const buckets = Array.from({ length: weeks }, (_, i) => ({ start: addDays(first, i * 7), valuePaise: 0, count: 0 }));
  for (const order of orders) {
    if (order.status === 'CANCELLED') continue;
    const date = toDate(order.orderDate);
    if (!date || date < first) continue;
    const index = Math.floor(Math.round((date - first) / DAY) / 7);
    if (index >= 0 && index < weeks) {
      buckets[index].valuePaise += Number(order.totalPaise ?? 0);
      buckets[index].count += 1;
    }
  }
  return buckets;
}

/** Open orders whose deadline has passed. @param {object[]} orders @param {Date} today */
export function overdueOrders(orders, today) {
  const key = dayKey(today);
  return orders.filter((o) => !CLOSED_ORDER.has(o.status) && typeof o.deadline === 'string' && o.deadline < key);
}

/**
 * Dated items from real records: open-order deadlines, batch planned starts and
 * expected purchase-order deliveries. None of these carry a time, so the UI
 * shows them as "All day".
 * @param {object[]} orders @param {object[]} batches @param {object[]} [purchaseOrders]
 * @returns {{id: string, date: string, kind: 'deadline'|'batch'|'delivery', title: string, meta: string, to: string}[]}
 */
export function scheduleEvents(orders, batches, purchaseOrders = []) {
  const events = [];
  for (const o of orders) {
    if (CLOSED_ORDER.has(o.status) || !o.deadline) continue;
    events.push({ id: `o-${o.id}`, date: o.deadline, kind: 'deadline', title: o.orderNo, meta: o.customerName ?? '', to: `/orders/${o.id}` });
  }
  for (const b of batches) {
    if (!b.plannedStart || OPEN_BATCH_EXCLUDED.has(b.status)) continue;
    events.push({ id: `b-${b.id}`, date: b.plannedStart, kind: 'batch', title: b.batchNo, meta: b.productName ?? '', to: `/batches/${b.id}` });
  }
  for (const po of purchaseOrders) {
    if (po.status !== 'APPROVED' || !po.expectedDate) continue;
    events.push({ id: `p-${po.id}`, date: po.expectedDate, kind: 'delivery', title: po.poNo, meta: po.supplierName ?? '', to: `/purchase-orders/${po.id}` });
  }
  const rank = { deadline: 0, batch: 1, delivery: 2 };
  return events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : rank[a.kind] - rank[b.kind]));
}

/** Greeting bucket from local hour. @param {Date} now */
export function greetingKey(now) {
  const h = now.getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}

/** Production statuses in lifecycle order (pipeline lanes). */
export const PIPELINE = ['PLANNED', 'MATERIAL_ISSUED', 'IN_PROGRESS', 'PENDING_QC', 'REWORK', 'QC_PASSED', 'CLOSED'];

/**
 * Pipeline lanes shown on the dashboard, mapped onto the real batch statuses.
 * There is no batch "dispatched" status: the last lane counts CLOSED batches.
 */
export const PIPELINE_LANES = Object.freeze([
  { key: 'planned', statuses: ['PLANNED', 'MATERIAL_ISSUED'] },
  { key: 'production', statuses: ['IN_PROGRESS'] },
  { key: 'quality', statuses: ['PENDING_QC', 'REWORK'] },
  { key: 'ready', statuses: ['QC_PASSED'] },
  { key: 'dispatched', statuses: ['CLOSED'] },
]);

/** Open orders due on a given day. @param {object[]} orders @param {string} key YYYY-MM-DD */
export function ordersDueOn(orders, key) {
  return orders.filter((o) => !CLOSED_ORDER.has(o.status) && o.deadline === key);
}

/**
 * This month's order fulfilment: non-cancelled orders dated this month, and how
 * many of them are COMPLETED. null when no orders were placed this month.
 * @param {object[]} orders @param {Date} today
 */
export function monthFulfilment(orders, today) {
  const month = dayKey(today).slice(0, 7);
  const inMonth = orders.filter((o) => o.status !== 'CANCELLED' && typeof o.orderDate === 'string' && o.orderDate.startsWith(month));
  if (inMonth.length === 0) return null;
  const fulfilled = inMonth.filter((o) => o.status === 'COMPLETED').length;
  return { total: inMonth.length, fulfilled, pct: Math.round((fulfilled / inMonth.length) * 100) };
}

/**
 * On-time %: orders delivered (COMPLETED with deliveredAt) this month whose
 * delivery day was on or before the deadline. null when none were delivered.
 * @param {object[]} orders @param {Date} today
 */
export function onTimeRate(orders, today) {
  const month = dayKey(today).slice(0, 7);
  const delivered = orders
    .filter((o) => o.status === 'COMPLETED' && o.deliveredAt && o.deadline)
    .map((o) => ({ day: dayKey(toDate(o.deliveredAt)), deadline: o.deadline }))
    .filter((o) => o.day.startsWith(month));
  if (delivered.length === 0) return null;
  return Math.round((delivered.filter((o) => o.day <= o.deadline).length / delivered.length) * 100);
}

/**
 * Open batches whose order is due this week (Mon–Sun), joined on orderId.
 * @param {object[]} batches @param {object[]} orders @param {Date} today
 */
export function batchesDueThisWeek(batches, orders, today) {
  const from = dayKey(startOfWeek(today));
  const to = dayKey(addDays(startOfWeek(today), 7));
  const deadline = new Map(orders.map((o) => [o.id, o.deadline]));
  return batches.filter((b) => {
    if (OPEN_BATCH_EXCLUDED.has(b.status)) return false;
    const d = deadline.get(b.orderId);
    return typeof d === 'string' && d >= from && d < to;
  }).length;
}

/**
 * Wages paid this week (RECORDED payments by paidAt, Mon-start) with a daily
 * series and last week's total for comparison when the fetched page covers it.
 * @param {object[]} payments newest first @param {Date} today @param {{complete: boolean}} opts
 */
export function wagesThisWeek(payments, today, { complete }) {
  const start = startOfWeek(today);
  const prevStart = addDays(start, -7);
  const end = addDays(start, 7);
  const daily = new Array(7).fill(0);
  const artisans = new Set();
  let total = 0;
  let previous = 0;
  let oldest = null;
  for (const p of payments) {
    if (p.status !== 'RECORDED') continue;
    const at = toDate(p.paidAt);
    if (!at) continue;
    if (!oldest || at < oldest) oldest = at;
    const day = toDate(dayKey(at));
    if (day >= start && day < end) {
      total += Number(p.totalPaise ?? 0);
      daily[Math.round((day - start) / DAY)] += Number(p.totalPaise ?? 0);
      artisans.add(p.artisanId);
    } else if (day >= prevStart && day < start) {
      previous += Number(p.totalPaise ?? 0);
    }
  }
  const coversPrevious = complete || (oldest !== null && oldest < prevStart);
  const pct = coversPrevious && previous > 0 ? Math.round(((total - previous) / previous) * 100) : null;
  return { total, artisans: artisans.size, daily, previous: coversPrevious ? previous : null, pct };
}

/**
 * Batches started per week (by plannedStart) for the last `weeks` weeks — a
 * real series for the Active batches sparkline. null when there is no history.
 * @param {object[]} batches @param {Date} today @param {number} weeks
 */
export function batchesStartedPerWeek(batches, today, weeks = 8) {
  const first = addDays(startOfWeek(today), -7 * (weeks - 1));
  const counts = new Array(weeks).fill(0);
  for (const b of batches) {
    if (b.status === 'CANCELLED') continue;
    const d = toDate(b.plannedStart);
    if (!d || d < first) continue;
    const index = Math.floor(Math.round((d - first) / DAY) / 7);
    if (index >= 0 && index < weeks) counts[index] += 1;
  }
  return counts.some((n) => n > 0) ? counts : null;
}
