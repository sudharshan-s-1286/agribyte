// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { BatchDetailPage } from './BatchDetailPage.jsx';

const batchesApi = vi.hoisted(() => ({
  getBatch: vi.fn(),
  issueMaterials: vi.fn(),
  listAssignments: vi.fn(),
  createAssignment: vi.fn(),
}));
const artisansApi = vi.hoisted(() => ({ listArtisans: vi.fn() }));
const attendanceApi = vi.hoisted(() => ({ markAttendanceBulk: vi.fn(), listAttendance: vi.fn() }));
const entriesApi = vi.hoisted(() => ({
  createEntry: vi.fn(),
  verifyEntry: vi.fn(),
  verifyEntriesBulk: vi.fn(),
  rejectEntry: vi.fn(),
  listEntries: vi.fn(),
}));
const authState = vi.hoisted(() => ({ role: 'SUPERVISOR' }));

vi.mock('../../api/batches.js', () => batchesApi);
vi.mock('../../api/artisans.js', () => artisansApi);
vi.mock('../../api/attendance.js', () => attendanceApi);
vi.mock('../../api/productionEntries.js', () => entriesApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

const batchDoc = {
  id: 'bat-1',
  batchNo: 'BATCH-0001',
  orderNo: 'ORD-2026-0001',
  productName: 'Handloom Cotton Towel',
  plannedQty: 100,
  status: 'IN_PROGRESS',
  routing: [
    { taskCode: 'WEAVING', sequence: 1 },
    { taskCode: 'DYEING', sequence: 2 },
    { taskCode: 'FINISHING', sequence: 3 },
  ],
  progress: { verifiedByTask: { WEAVING: 30 } },
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/batches/bat-1']}>
        <Routes>
          <Route path="/batches/:id" element={<BatchDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'SUPERVISOR';
  batchesApi.getBatch.mockResolvedValue({ ...batchDoc });
  batchesApi.listAssignments.mockResolvedValue([
    { id: 'asg-1', artisanId: 'art-1', artisanNo: 'ART-001', artisanName: 'Meena', taskCode: 'WEAVING', assignedQty: 40 },
  ]);
  artisansApi.listArtisans.mockResolvedValue({ items: [{ id: 'art-1', artisanNo: 'ART-001', name: 'Meena', skills: ['WEAVING'], status: 'ACTIVE' }] });
  attendanceApi.listAttendance.mockResolvedValue({ items: [] });
  entriesApi.listEntries.mockResolvedValue({
    items: [
      { id: 'ent-1', entryNo: 'E-0001', assignmentId: 'asg-1', artisanName: 'Meena', taskCode: 'WEAVING', workDateKey: '2026-12-10', qty: 40, status: 'SUBMITTED' },
    ],
    meta: { total: 1 },
  });
  entriesApi.verifyEntry.mockResolvedValue({ entryNo: 'E-0001', status: 'VERIFIED' });
  entriesApi.verifyEntriesBulk.mockResolvedValue({ results: [{ id: 'ent-1', ok: true }] });
  entriesApi.rejectEntry.mockResolvedValue({ entryNo: 'E-0001', status: 'REJECTED' });
});

test('BatchDetailPage renders array assignments, progress, and verify/bulk-verify/reject actions', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('BATCH-0001')).toBeTruthy());
  expect(screen.getByText('ART-001 — Meena')).toBeTruthy();
  expect(screen.getByText('30 / 100 (30%)')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  await waitFor(() => expect(entriesApi.verifyEntry).toHaveBeenCalledWith('ent-1'));

  fireEvent.click(screen.getByLabelText('E-0001'));
  fireEvent.click(screen.getByRole('button', { name: 'Verify selected (1)' }));
  await waitFor(() => expect(entriesApi.verifyEntriesBulk).toHaveBeenCalledWith(['ent-1']));

  fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
  fireEvent.change(screen.getByPlaceholderText('Rejection reason'), { target: { value: 'Count mismatch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reject entry' }));
  await waitFor(() => expect(entriesApi.rejectEntry).toHaveBeenCalledWith('ent-1', 'Count mismatch'));
});

test('BatchDetailPage renders custom reordered product routing and shows error when routing missing', async () => {
  batchesApi.listAssignments.mockResolvedValue([]);
  entriesApi.listEntries.mockResolvedValue({ items: [], meta: { total: 0 } });
  batchesApi.getBatch.mockResolvedValueOnce({
    ...batchDoc,
    routing: [
      { taskCode: 'WARPING', sequence: 2 },
      { taskCode: 'SPINNING', sequence: 1 },
    ],
    progress: { verifiedByTask: { SPINNING: 50, WARPING: 100 } },
  });
  const { unmount } = renderPage();
  await waitFor(() => expect(screen.getByText('SPINNING')).toBeTruthy());
  expect(screen.getByText('WARPING')).toBeTruthy();
  expect(screen.getByText('50 / 100 (50%)')).toBeTruthy();
  expect(screen.getByText('100 / 100 (100%)')).toBeTruthy();
  expect(screen.queryByText('WEAVING')).toBeNull();
  unmount();

  batchesApi.getBatch.mockResolvedValueOnce({ ...batchDoc, routing: [] });
  renderPage();
  await waitFor(() => expect(screen.getByText('Product routing is missing for this batch.')).toBeTruthy());
});
