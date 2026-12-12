// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { DashboardPage } from './DashboardPage.jsx';
import { dayKey } from '../../lib/format.js';

const dashApi = vi.hoisted(() => ({ getDashboardSummary: vi.fn(), getDashboardActivity: vi.fn() }));
const ordersApi = vi.hoisted(() => ({ listOrders: vi.fn() }));
const batchesApi = vi.hoisted(() => ({ listBatches: vi.fn() }));
const artisansApi = vi.hoisted(() => ({ listArtisans: vi.fn() }));
const reportsApi = vi.hoisted(() => ({ getInventoryStatusReport: vi.fn() }));
const poApi = vi.hoisted(() => ({ listPurchaseOrders: vi.fn() }));
const paymentsApi = vi.hoisted(() => ({ listPayments: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'MANAGER', user: { name: 'Meena Raj' } }));

vi.mock('../../api/dashboard.js', () => dashApi);
vi.mock('../../api/orders.js', () => ordersApi);
vi.mock('../../api/batches.js', () => batchesApi);
vi.mock('../../api/artisans.js', () => artisansApi);
vi.mock('../../api/reports.js', () => reportsApi);
vi.mock('../../api/purchaseOrders.js', () => poApi);
vi.mock('../../api/payments.js', () => paymentsApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const today = dayKey(new Date());

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'MANAGER';
  dashApi.getDashboardSummary.mockResolvedValue({
    orders: { total: 5, pending: 2, completed: 3 },
    batches: { active: 1 },
    lowStockCount: 2,
    productionCompletionPct: 80,
    defects: { rejected: 2, reworked: 2, scrapped: 0 },
    attendanceToday: { present: 5, total: 5 },
    pendingWagesPaise: 0,
    generatedAt: '2026-12-10T10:00:00Z',
  });
  dashApi.getDashboardActivity.mockResolvedValue([
    { id: 'a1', action: 'PAYMENT_RECORDED', summary: 'PAY-0001 ₹2,200', actorRole: 'ACCOUNTANT', at: '2026-12-10T10:00:00Z' },
  ]);
  ordersApi.listOrders.mockResolvedValue({
    items: [{ id: 'o1', orderNo: 'ORD-2026-0042', customerName: 'Lakshmi Stores', status: 'CONFIRMED', orderDate: today, deadline: today, totalPaise: 250000 }],
    meta: { total: 1 },
  });
  batchesApi.listBatches.mockResolvedValue({ items: [], meta: { total: 0 } });
  artisansApi.listArtisans.mockResolvedValue({ items: [{ id: 'r1', name: 'Kavya S' }], meta: { total: 1 } });
  reportsApi.getInventoryStatusReport.mockResolvedValue({ items: [], summary: { totalMaterials: 0, lowStockCount: 0 } });
  poApi.listPurchaseOrders.mockResolvedValue({ items: [], meta: { total: 0 } });
  paymentsApi.listPayments.mockResolvedValue({
    items: [{ id: 'p1', status: 'RECORDED', paidAt: new Date().toISOString(), totalPaise: 220000, artisanId: 'r1' }],
    meta: { total: 1 },
  });
});

test('greets the real user, shows activity for MANAGER and hides it for STOREKEEPER', async () => {
  const { unmount } = renderPage();
  await waitFor(() => expect(screen.getByText(/PAY-0001/)).toBeTruthy());
  expect(screen.getByRole('heading', { level: 1, name: /Meena Raj/ })).toBeTruthy();
  // 2 low-stock + 1 order due today; no rework, no approved POs.
  expect(screen.getByText(/3 things need your attention/)).toBeTruthy();
  unmount();

  authState.role = 'STOREKEEPER';
  dashApi.getDashboardSummary.mockResolvedValue({ orders: { total: 5, pending: 2, completed: 3 }, lowStockCount: 2 });
  renderPage();
  await waitFor(() => expect(screen.getByText('Inventory alerts')).toBeTruthy());
  expect(screen.queryByText('Recent activity')).toBeNull();
  expect(paymentsApi.listPayments).toHaveBeenCalledTimes(1); // storekeeper cannot read payments
});

test('revenue and wages KPIs come from real orders and recorded payments, in rupees, with no invented trend', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('Revenue · 30 days')).toBeTruthy());
  const revenue = screen.getByText('Revenue · 30 days').closest('a');
  expect(within(revenue).getByText('₹2.5K')).toBeTruthy();
  expect(within(revenue).getByText('No earlier orders to compare')).toBeTruthy();
  await waitFor(() => expect(screen.getByText('Wages · this week')).toBeTruthy());
  const wages = screen.getByText('Wages · this week').closest('a');
  expect(within(wages).getByText('₹2.2K')).toBeTruthy();
  expect(within(wages).getByText('1 artisan paid')).toBeTruthy();
  expect(paymentsApi.listPayments).toHaveBeenCalledWith(expect.objectContaining({ status: 'RECORDED' }));
  expect(screen.queryByText(/%\s*vs/)).toBeNull();
});

test('hero ring shows this month\'s real fulfilment; empty workspace gets the start-first state', async () => {
  ordersApi.listOrders.mockResolvedValue({
    items: [
      { id: 'o1', orderNo: 'ORD-1', status: 'COMPLETED', orderDate: today, deadline: today, totalPaise: 1000 },
      { id: 'o2', orderNo: 'ORD-2', status: 'CONFIRMED', orderDate: today, deadline: today, totalPaise: 1000 },
    ],
    meta: { total: 2 },
  });
  const { unmount } = renderPage();
  await waitFor(() => expect(screen.getByRole('img', { name: "50% of this month's orders fulfilled" })).toBeTruthy());
  unmount();

  authState.role = 'INSPECTOR';
  dashApi.getDashboardSummary.mockResolvedValue({ generatedAt: '2026-12-10T10:00:00Z' });
  ordersApi.listOrders.mockResolvedValue({ items: [], meta: { total: 0 } });
  renderPage();
  await waitFor(() => expect(screen.getByText(/no production or order data for this month/)).toBeTruthy());
  expect(screen.queryByRole('img', { name: /fulfilled/ })).toBeNull();
});
