// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { WagesPage } from './WagesPage.jsx';

const wagesApi = vi.hoisted(() => ({
  listWageRates: vi.fn(),
  createWageRate: vi.fn(),
  previewWages: vi.fn(),
  runWages: vi.fn(),
  listWages: vi.fn(),
}));
const paymentsApi = vi.hoisted(() => ({
  listPayments: vi.fn(),
  createPayment: vi.fn(),
  reconcilePayment: vi.fn(),
}));
const artisansApi = vi.hoisted(() => ({ listArtisans: vi.fn() }));
const productsApi = vi.hoisted(() => ({ listProducts: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'ACCOUNTANT' }));

vi.mock('../../api/wages.js', () => wagesApi);
vi.mock('../../api/payments.js', () => paymentsApi);
vi.mock('../../api/artisans.js', () => artisansApi);
vi.mock('../../api/products.js', () => productsApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <WagesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'ACCOUNTANT';
  artisansApi.listArtisans.mockResolvedValue({ items: [{ id: 'art-1', artisanNo: 'ART-001', name: 'Meena' }] });
  productsApi.listProducts.mockResolvedValue({ items: [{ id: 'prd-1', sku: 'TWL-001', name: 'Towel' }] });
  wagesApi.listWageRates.mockResolvedValue({ items: [] });
  wagesApi.previewWages.mockResolvedValue({
    lines: [
      {
        productionEntryId: 'ent-1',
        artisanId: 'art-1',
        artisanName: 'Meena',
        taskCode: 'WEAVING',
        verifiedQty: 40,
        heldQty: 2,
        scrappedQty: 0,
        previouslyGeneratedQty: 0,
        payableQty: 38,
        ratePaise: 5500,
        amountPaise: 209000,
      },
    ],
    totalPaise: 209000,
  });
  wagesApi.runWages.mockResolvedValue({ created: 1, skipped: 0, totalPaise: 209000 });
  wagesApi.listWages.mockResolvedValue({
    items: [{ id: 'wg-1', wageNo: 'WG-0001', artisanId: 'art-1', artisanName: 'Meena', taskCode: 'WEAVING', qty: 38, ratePaise: 5500, amountPaise: 209000, status: 'PENDING' }],
  });
  paymentsApi.listPayments.mockResolvedValue({ items: [] });
  paymentsApi.createPayment.mockResolvedValue({ paymentNo: 'PAY-0001', status: 'RECORDED', totalPaise: 209000 });
});

test('ACCOUNTANT previews held units, confirms Generate wages, and records payment with UUID key', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('2 held for rework')).toBeTruthy());
  expect(screen.getAllByText('₹2,090').length).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole('button', { name: 'Generate wages' }));
  expect(screen.getByRole('dialog').textContent).toContain('Generate wage entries?');
  fireEvent.click(screen.getAllByRole('button', { name: 'Generate wages' })[1]);
  await waitFor(() => expect(wagesApi.runWages).toHaveBeenCalledTimes(1));

  fireEvent.click(screen.getByRole('button', { name: 'Pay Meena' }));
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  await waitFor(() => expect(paymentsApi.createPayment).toHaveBeenCalledTimes(1));
  expect(paymentsApi.createPayment.mock.calls[0][1]).toMatch(/^[0-9a-f-]{36}$/i);
});

test('ADMIN cannot see Generate wages or Pay buttons (segregation of duties)', async () => {
  authState.role = 'ADMIN';
  renderPage();
  await waitFor(() => expect(screen.getByText('2 held for rework')).toBeTruthy());
  expect(screen.queryByRole('button', { name: 'Generate wages' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Pay / })).toBeNull();
});
