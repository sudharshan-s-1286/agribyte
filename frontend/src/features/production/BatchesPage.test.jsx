// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { BatchesPage } from './BatchesPage.jsx';

const batchesApi = vi.hoisted(() => ({ listBatches: vi.fn(), createBatch: vi.fn() }));
const ordersApi = vi.hoisted(() => ({ listOrders: vi.fn() }));
const usersApi = vi.hoisted(() => ({ listUsers: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'MANAGER', user: { id: 'mgr-1', name: 'Manager', role: 'MANAGER' } }));

vi.mock('../../api/batches.js', () => batchesApi);
vi.mock('../../api/orders.js', () => ordersApi);
vi.mock('../../api/users.js', () => usersApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <BatchesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'MANAGER';
  authState.user = { id: 'mgr-1', name: 'Manager', role: 'MANAGER' };
  batchesApi.listBatches.mockResolvedValue({ items: [] });
  ordersApi.listOrders.mockResolvedValue({
    items: [{ id: 'ord-1', orderNo: 'ORD-2026-0001', customerName: 'Kovai', totalQty: 100 }],
  });
  usersApi.listUsers.mockResolvedValue([
    { id: 'sup-1', name: 'Active Supervisor', email: 'sup1@erp.demo', role: 'SUPERVISOR', status: 'ACTIVE' },
    { id: 'sup-2', name: 'Inactive Supervisor', email: 'sup2@erp.demo', role: 'SUPERVISOR', status: 'INACTIVE' },
    { id: 'mgr-1', name: 'Manager', email: 'mgr@erp.demo', role: 'MANAGER', status: 'ACTIVE' },
  ]);
  batchesApi.createBatch.mockResolvedValue({ id: 'bat-1', batchNo: 'BATCH-0001' });
});

test('MANAGER sees only active SUPERVISOR users and passes selected supervisorId', async () => {
  renderPage();
  fireEvent.click(screen.getByRole('button', { name: 'Create batch' }));
  await waitFor(() => expect(screen.getByText('Active Supervisor (sup1@erp.demo)')).toBeTruthy());
  expect(screen.queryByText(/Inactive Supervisor/)).toBeNull();
  expect(screen.queryByText(/Manager \(mgr@erp\.demo\)/)).toBeNull();

  fireEvent.change(screen.getByLabelText('Order'), { target: { value: 'ord-1' } });
  fireEvent.change(screen.getByLabelText('Supervisor'), { target: { value: 'sup-1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(batchesApi.createBatch).toHaveBeenCalledTimes(1));
  expect(batchesApi.createBatch.mock.calls[0][0]).toEqual(expect.objectContaining({ orderId: 'ord-1', supervisorId: 'sup-1' }));
});

test('SUPERVISOR uses authenticated identity without calling /users', async () => {
  authState.role = 'SUPERVISOR';
  authState.user = { id: 'sup-self', name: 'Self Sup', role: 'SUPERVISOR' };
  renderPage();
  fireEvent.click(screen.getByRole('button', { name: 'Create batch' }));
  await waitFor(() => expect(screen.getByText(/ORD-2026-0001/)).toBeTruthy());
  expect(screen.getByText('Assigned to you (Self Sup)')).toBeTruthy();
  expect(usersApi.listUsers).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText('Order'), { target: { value: 'ord-1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(batchesApi.createBatch).toHaveBeenCalledTimes(1));
  expect(batchesApi.createBatch.mock.calls[0][0]).toEqual(expect.objectContaining({ supervisorId: 'sup-self' }));
});
