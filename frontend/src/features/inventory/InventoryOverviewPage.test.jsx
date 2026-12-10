// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { InventoryOverviewPage } from './InventoryOverviewPage.jsx';

const materialsApi = vi.hoisted(() => ({ listMaterials: vi.fn() }));
const inventoryApi = vi.hoisted(() => ({ listMovements: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'STOREKEEPER' }));

vi.mock('../../api/materials.js', () => materialsApi);
vi.mock('../../api/inventory.js', () => inventoryApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <InventoryOverviewPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'STOREKEEPER';
  materialsApi.listMaterials.mockResolvedValue({
    items: [
      { id: 'm1', code: 'RM-YARN40', name: 'Cotton yarn 40s', unit: 'kg', onHand: 50, reserved: 36.5, available: 13.5, reorderLevel: 10, unitCostPaise: 25000, status: 'ACTIVE' },
    ],
    meta: { total: 1, page: 1, limit: 50 },
  });
  inventoryApi.listMovements.mockResolvedValue({
    items: [
      { id: 'mv1', createdAt: '2026-12-10T10:00:00Z', type: 'RECEIPT', refType: 'PO', refId: 'po-1', onHandDelta: 30, reservedDelta: 0, onHandAfter: 50, reservedAfter: 15, reason: 'PO receipt' },
    ],
    meta: { total: 1, page: 1, limit: 20 },
  });
});

test('InventoryOverviewPage displays read-only stock and loads append-only ledger on View ledger', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('RM-YARN40')).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Ledger is read-only' }).disabled).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'View ledger' }));
  await waitFor(() => expect(inventoryApi.listMovements).toHaveBeenCalledWith(expect.objectContaining({ materialId: 'm1' })));
  await waitFor(() => expect(screen.getByText('RECEIPT')).toBeTruthy());
  expect(screen.getByText('PO receipt')).toBeTruthy();
});
