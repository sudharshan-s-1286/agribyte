// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { QualityPage } from './QualityPage.jsx';

const qualityApi = vi.hoisted(() => ({
  getQualityQueue: vi.fn(),
  listInspections: vi.fn(),
  createInspection: vi.fn(),
}));
const entriesApi = vi.hoisted(() => ({ listEntries: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'INSPECTOR' }));

vi.mock('../../api/quality.js', () => qualityApi);
vi.mock('../../api/productionEntries.js', () => entriesApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <QualityPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'INSPECTOR';
  qualityApi.getQualityQueue.mockResolvedValue({
    items: [
      { id: 'bat-1', batchNo: 'BATCH-0001', productName: 'Handloom Cotton Towel', plannedQty: 100, status: 'PENDING_QC', progress: { reworkOutstandingQty: 0 } },
    ],
  });
  qualityApi.listInspections.mockResolvedValue({ items: [] });
  entriesApi.listEntries.mockResolvedValue({
    items: [{ id: 'ent-w3', entryNo: 'E-W3', artisanName: 'Meena', taskCode: 'WEAVING', status: 'VERIFIED', heldQty: 0 }],
  });
  qualityApi.createInspection.mockResolvedValue({ inspectionNo: 'QI-0001' });
});

test('INSPECTOR records INITIAL inspection with defect attribution and Idempotency-Key', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('BATCH-0001')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Inspect' }));

  await waitFor(() => expect(screen.getByText('Initial inspection — BATCH-0001')).toBeTruthy());
  fireEvent.change(screen.getByLabelText('Accepted qty'), { target: { value: '98' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add defect' }));
  fireEvent.change(screen.getByLabelText('Defect qty'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Tagged entry'), { target: { value: 'ent-w3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Record inspection' }));

  await waitFor(() => expect(qualityApi.createInspection).toHaveBeenCalledTimes(1));
  expect(qualityApi.createInspection.mock.calls[0][0]).toBe('bat-1');
  expect(qualityApi.createInspection.mock.calls[0][1]).toEqual(
    expect.objectContaining({
      type: 'INITIAL',
      inspectedQty: 100,
      acceptedQty: 98,
      defects: [expect.objectContaining({ category: 'COLOUR_BLEED', qty: 2, disposition: 'REWORK', productionEntryId: 'ent-w3' })],
    }),
  );
  expect(qualityApi.createInspection.mock.calls[0][2]).toMatch(/^[0-9a-f-]{36}$/i);
});
