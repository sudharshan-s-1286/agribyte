// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { ReportsPage, csvEscape } from './ReportsPage.jsx';

const reportsApi = vi.hoisted(() => ({
  getInventoryStatusReport: vi.fn(),
  getProductionSummaryReport: vi.fn(),
  getWagePaymentStatementReport: vi.fn(),
}));
const authState = vi.hoisted(() => ({ role: 'MANAGER' }));

vi.mock('../../api/reports.js', () => reportsApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'MANAGER';
  reportsApi.getInventoryStatusReport.mockResolvedValue({
    items: [{ id: 'm1', code: 'RM-YARN40', name: 'Cotton yarn 40s', unit: 'kg', onHand: 18.5, reserved: 5, available: 13.5, reorderLevel: 10, lowStock: false }],
  });
  reportsApi.getProductionSummaryReport.mockResolvedValue({
    items: [{ id: 'b1', batchNo: 'BATCH-0001', productName: 'Handloom Cotton Towel', plannedQty: 100, verifiedQty: 100, progressPct: 100, acceptedQty: 100, rejectedQty: 2, status: 'QC_PASSED' }],
  });
  reportsApi.getWagePaymentStatementReport.mockResolvedValue({
    items: [{ artisanId: 'a1', artisanNo: 'ART-001', artisanName: 'Meena', totalQty: 40, pendingPaise: 0, paidPaise: 220000, totalPaise: 220000 }],
  });
});

test('ReportsPage renders all three MVP reports with INR formatting', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('RM-YARN40')).toBeTruthy());

  fireEvent.click(screen.getByRole('button', { name: 'Production summary' }));
  await waitFor(() => expect(screen.getByText('BATCH-0001')).toBeTruthy());

  fireEvent.click(screen.getByRole('button', { name: 'Wage payment statement' }));
  await waitFor(() => expect(screen.getByText('ART-001 — Meena')).toBeTruthy());
  expect(screen.getAllByText('₹2,200').length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: 'Export CSV' })).toBeTruthy();
  expect(csvEscape('=SUM(A1)')).toBe("'=SUM(A1)");
});
