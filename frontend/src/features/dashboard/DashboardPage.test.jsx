// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { DashboardPage } from './DashboardPage.jsx';

const dashApi = vi.hoisted(() => ({ getDashboardSummary: vi.fn(), getDashboardActivity: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'MANAGER' }));

vi.mock('../../api/dashboard.js', () => dashApi);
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
});

test('DashboardPage renders KPI cards and activity for MANAGER; hides activity for STOREKEEPER', async () => {
  const { unmount } = renderPage();
  await waitFor(() => expect(screen.getByText(/PAY-0001/)).toBeTruthy());
  expect(screen.getByText('₹0')).toBeTruthy();
  unmount();

  authState.role = 'STOREKEEPER';
  dashApi.getDashboardSummary.mockResolvedValue({ orders: { total: 5, pending: 2, completed: 3 }, lowStockCount: 2 });
  renderPage();
  await waitFor(() => expect(screen.getByText('Low-stock materials')).toBeTruthy());
  expect(screen.queryByText('Recent activity')).toBeNull();
  expect(dashApi.getDashboardActivity).not.toHaveBeenCalledTimes(2);
});
