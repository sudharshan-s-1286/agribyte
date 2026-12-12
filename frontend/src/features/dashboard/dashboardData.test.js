import { expect, test, vi } from 'vitest';
import { addDays, batchesDueThisWeek, monthFulfilment, onTimeRate, orderValueWindow, overdueOrders, ordersDueOn, scheduleEvents, startOfWeek, wagesThisWeek, weeklyOrderValue } from './dashboardData.js';
import { dayKey, formatPaiseCompact } from '../../lib/format.js';
import { isNavActive, groupNav, navForRole } from '../../app/navConfig.js';

vi.mock('../../api/orders.js', () => ({ listOrders: vi.fn() }));

const today = new Date(2026, 11, 11); // Fri 11 Dec 2026
const d = (offset) => dayKey(addDays(today, offset));

test('orderValueWindow sums last 30 days, compares with the previous 30, excludes cancelled', () => {
  const orders = [
    { orderDate: d(0), totalPaise: 100_00, status: 'CONFIRMED' },
    { orderDate: d(-29), totalPaise: 50_00, status: 'COMPLETED' },
    { orderDate: d(-5), totalPaise: 999_00, status: 'CANCELLED' },
    { orderDate: d(-30), totalPaise: 100_00, status: 'COMPLETED' },
  ];
  const w = orderValueWindow(orders, today);
  expect(w.current).toBe(150_00);
  expect(w.previous).toBe(100_00);
  expect(w.pct).toBe(50);
  expect(w.daily).toHaveLength(30);
  expect(w.daily[29]).toBe(100_00);
  expect(w.daily[0]).toBe(50_00);
});

test('orderValueWindow returns no comparison without history (no fake trend)', () => {
  const w = orderValueWindow([{ orderDate: d(-1), totalPaise: 10_00, status: 'DRAFT' }], today);
  expect(w.previous).toBeNull();
  expect(w.pct).toBeNull();
});

test('weeklyOrderValue buckets by Monday-start weeks, oldest first', () => {
  const weeks = weeklyOrderValue([{ orderDate: d(0), totalPaise: 5_00, status: 'DRAFT' }, { orderDate: d(-7), totalPaise: 7_00, status: 'DRAFT' }], today, 4);
  expect(weeks).toHaveLength(4);
  expect(dayKey(weeks[3].start)).toBe(dayKey(startOfWeek(today)));
  expect(weeks[3].valuePaise).toBe(5_00);
  expect(weeks[2].valuePaise).toBe(7_00);
});

test('overdueOrders and scheduleEvents use only open records', () => {
  const orders = [
    { id: 'a', orderNo: 'A', status: 'CONFIRMED', deadline: d(-1) },
    { id: 'b', orderNo: 'B', status: 'COMPLETED', deadline: d(-1) },
    { id: 'c', orderNo: 'C', status: 'DRAFT', deadline: d(2) },
  ];
  const batches = [{ id: 'x', batchNo: 'X', status: 'PLANNED', plannedStart: d(1) }, { id: 'y', batchNo: 'Y', status: 'CLOSED', plannedStart: d(1) }];
  expect(overdueOrders(orders, today).map((o) => o.id)).toEqual(['a']);
  expect(scheduleEvents(orders, batches).map((e) => e.id)).toEqual(['o-a', 'b-x', 'o-c']);
});

test('formatPaiseCompact uses Indian lakh/crore units', () => {
  expect(formatPaiseCompact(48_200_000)).toBe('₹4.82L');
  expect(formatPaiseCompact(1_200_000_000)).toBe('₹1.2Cr'); // ₹1,20,00,000
  expect(formatPaiseCompact(95_000)).toBe('₹950');
});

test('isNavActive distinguishes AI Insights vs Agri Chatbot and matches detail routes', () => {
  const ai = { to: '/ai' };
  const chat = { to: '/ai?tab=chatbot' };
  expect(isNavActive(ai, { pathname: '/ai', search: '' })).toBe(true);
  expect(isNavActive(chat, { pathname: '/ai', search: '' })).toBe(false);
  expect(isNavActive(chat, { pathname: '/ai', search: '?tab=chatbot' })).toBe(true);
  expect(isNavActive(ai, { pathname: '/ai', search: '?tab=chatbot' })).toBe(false);
  expect(isNavActive({ to: '/orders' }, { pathname: '/orders/123' })).toBe(true);
  expect(isNavActive({ to: '/' }, { pathname: '/orders' })).toBe(false);
});

test('groupNav keeps every role item exactly once', () => {
  for (const role of ['ADMIN', 'ARTISAN', 'STOREKEEPER']) {
    const flat = groupNav(navForRole(role)).flatMap((g) => g.items);
    expect(flat.map((i) => i.key).sort()).toEqual(navForRole(role).map((i) => i.key).sort());
  }
});

test('monthFulfilment counts COMPLETED among this month\'s non-cancelled orders; null when none', () => {
  const orders = [
    { status: 'COMPLETED', orderDate: d(0) },
    { status: 'CONFIRMED', orderDate: d(0) },
    { status: 'CANCELLED', orderDate: d(0) },
    { status: 'COMPLETED', orderDate: '2026-11-02' },
  ];
  expect(monthFulfilment(orders, today)).toEqual({ total: 2, fulfilled: 1, pct: 50 });
  expect(monthFulfilment([{ status: 'COMPLETED', orderDate: '2026-11-02' }], today)).toBeNull();
});

test('onTimeRate compares delivery day with deadline for this month\'s deliveries only', () => {
  const orders = [
    { status: 'COMPLETED', deliveredAt: `${d(-3)}T10:00:00`, deadline: d(-2) },
    { status: 'COMPLETED', deliveredAt: `${d(-1)}T10:00:00`, deadline: d(-2) },
    { status: 'CONFIRMED', deadline: d(-2) },
  ];
  expect(onTimeRate(orders, today)).toBe(50);
  expect(onTimeRate([{ status: 'CONFIRMED', deadline: d(0) }], today)).toBeNull();
});

test('batchesDueThisWeek joins open batches to their order deadline', () => {
  const orders = [{ id: 'o1', deadline: d(1) }, { id: 'o2', deadline: d(14) }];
  const batches = [
    { status: 'IN_PROGRESS', orderId: 'o1' },
    { status: 'CLOSED', orderId: 'o1' },
    { status: 'PLANNED', orderId: 'o2' },
    { status: 'PLANNED' },
  ];
  expect(batchesDueThisWeek(batches, orders, today)).toBe(1);
});

test('ordersDueOn skips finished orders', () => {
  const orders = [{ status: 'CONFIRMED', deadline: d(0) }, { status: 'COMPLETED', deadline: d(0) }, { status: 'CANCELLED', deadline: d(0) }];
  expect(ordersDueOn(orders, d(0))).toHaveLength(1);
});

test('wagesThisWeek totals RECORDED payments by paidAt and only compares when last week is covered', () => {
  const at = (offset) => `${d(offset)}T09:00:00`;
  const payments = [
    { status: 'RECORDED', paidAt: at(0), totalPaise: 5000, artisanId: 'a' },
    { status: 'RECORDED', paidAt: at(-1), totalPaise: 3000, artisanId: 'b' },
    { status: 'INITIATED', paidAt: at(0), totalPaise: 9999, artisanId: 'c' },
    { status: 'RECORDED', paidAt: at(-7), totalPaise: 4000, artisanId: 'a' },
    { status: 'RECORDED', paidAt: at(-14), totalPaise: 1, artisanId: 'a' },
  ];
  const w = wagesThisWeek(payments, today, { complete: true });
  expect(w.total).toBe(8000);
  expect(w.artisans).toBe(2);
  expect(w.daily.reduce((a, b) => a + b, 0)).toBe(8000);
  expect(w.previous).toBe(4000);
  expect(w.pct).toBe(100);
  const partial = wagesThisWeek(payments.slice(0, 2), today, { complete: false });
  expect(partial.pct ?? null).toBeNull();
});
