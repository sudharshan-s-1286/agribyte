// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { PurchaseOrderDetailPage } from './PurchaseOrderDetailPage.jsx';

const poApi = vi.hoisted(() => ({
  getPurchaseOrder: vi.fn(),
  receivePurchaseOrder: vi.fn(),
  cancelPurchaseOrder: vi.fn(),
}));
const authState = vi.hoisted(() => ({ role: 'STOREKEEPER' }));

vi.mock('../../api/purchaseOrders.js', () => poApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

const approvedPo = {
  id: 'po-1',
  poNo: 'PO-0001',
  supplierName: 'Kongu Textile Supplies',
  expectedDate: '2026-12-12',
  status: 'APPROVED',
  orderId: 'order-1',
  orderNo: 'ORD-2026-0001',
  totalPaise: 500000,
  lines: [
    { materialId: 'm1', code: 'RM-YARN40', name: 'Cotton yarn 40s', qtyOrdered: 30, unitCostPaise: 15000, lineTotalPaise: 450000 },
  ],
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/purchase-orders/po-1']}>
        <Routes>
          <Route path="/purchase-orders/:id" element={<PurchaseOrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'STOREKEEPER';
  poApi.getPurchaseOrder.mockResolvedValue({ ...approvedPo });
  poApi.receivePurchaseOrder.mockResolvedValue({ poNo: 'PO-0001', status: 'RECEIVED', meta: { replayed: false } });
  poApi.cancelPurchaseOrder.mockResolvedValue({ poNo: 'PO-0001', status: 'CANCELLED' });
});

test('PO detail renders lines and lets STOREKEEPER receive with invoice + idempotency key; hides cancel', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('PO-0001')).toBeTruthy());
  expect(screen.getByText('RM-YARN40')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cancel PO' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Receive goods' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('Receive PO-0001?');

  fireEvent.change(screen.getByLabelText('Supplier invoice no'), { target: { value: 'INV-99' } });
  fireEvent.change(screen.getByLabelText('Receipt note'), { target: { value: 'All bags intact' } });
  fireEvent.click(screen.getByRole('button', { name: 'Receive' }));

  await waitFor(() => expect(poApi.receivePurchaseOrder).toHaveBeenCalledTimes(1));
  expect(poApi.receivePurchaseOrder.mock.calls[0][0]).toBe('po-1');
  expect(poApi.receivePurchaseOrder.mock.calls[0][1]).toEqual({ supplierInvoiceNo: 'INV-99', note: 'All bags intact' });
  expect(poApi.receivePurchaseOrder.mock.calls[0][2]).toMatch(/^[0-9a-f-]{36}$/i);
});

test('MANAGER sees Cancel PO and ACCOUNTANT sees read-only PO detail', async () => {
  authState.role = 'MANAGER';
  const { unmount } = renderPage();
  await waitFor(() => expect(screen.getByText('PO-0001')).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Cancel PO' })).toBeTruthy();
  unmount();

  authState.role = 'ACCOUNTANT';
  renderPage();
  await waitFor(() => expect(screen.getByText('PO-0001')).toBeTruthy());
  expect(screen.queryByRole('button', { name: 'Receive goods' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Cancel PO' })).toBeNull();
});
