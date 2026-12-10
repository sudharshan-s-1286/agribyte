// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { MyWagesPage } from './MyWagesPage.jsx';

const meApi = vi.hoisted(() => ({ getMyWages: vi.fn(), getMyPayments: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'ARTISAN', user: { name: 'Meena', role: 'ARTISAN', artisanId: 'art-1' } }));

vi.mock('../../api/me.js', () => meApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MyWagesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'ARTISAN';
  meApi.getMyWages.mockResolvedValue({
    items: [
      { id: 'wg-1', wageNo: 'WG-0001', taskCode: 'WEAVING', qty: 38, ratePaise: 5500, amountPaise: 209000, status: 'PAID', calc: { heldQty: 2, scrappedQty: 0 } },
    ],
  });
  meApi.getMyPayments.mockResolvedValue({
    items: [{ id: 'pay-1', paymentNo: 'PAY-0001', method: 'CASH', referenceNo: 'REF-1', totalPaise: 209000, status: 'RECORDED' }],
  });
});

test('MyWagesPage displays artisan own wages and payments read-only without pay controls', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText(/WG-0001/)).toBeTruthy());
  expect(screen.getByText(/PAY-0001/)).toBeTruthy();
  expect(screen.getAllByText('₹2,090').length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull();
});
