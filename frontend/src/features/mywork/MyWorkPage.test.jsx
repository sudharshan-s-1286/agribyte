// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { MyWorkPage } from './MyWorkPage.jsx';

const meApi = vi.hoisted(() => ({
  getMyAssignments: vi.fn(),
  getMyAttendance: vi.fn(),
  getMyEntries: vi.fn(),
}));
const entriesApi = vi.hoisted(() => ({ createEntry: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'ARTISAN', user: { name: 'Meena', role: 'ARTISAN', artisanId: 'art-1' } }));

vi.mock('../../api/me.js', () => meApi);
vi.mock('../../api/productionEntries.js', () => entriesApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

function renderPage(initialTab = 'assignments') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MyWorkPage initialTab={initialTab} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'ARTISAN';
  meApi.getMyAssignments.mockResolvedValue({
    items: [{ id: 'asg-1', batchNo: 'BATCH-0001', orderNo: 'ORD-2026-0001', productName: 'Handloom Cotton Towel', taskCode: 'WEAVING', assignedQty: 40, completedQty: 0, status: 'ASSIGNED' }],
  });
  meApi.getMyAttendance.mockResolvedValue({
    items: [{ id: 'att-1', dateKey: '2026-12-10', status: 'PRESENT', batchId: null }],
  });
  meApi.getMyEntries.mockResolvedValue({
    items: [{ id: 'ent-1', entryNo: 'E-0001', taskCode: 'WEAVING', workDateKey: '2026-12-10', qty: 10, status: 'REJECTED', rejectionReason: 'Recount' }],
  });
  entriesApi.createEntry.mockResolvedValue({ entryNo: 'E-0002', status: 'SUBMITTED' });
});

test('MyWorkPage renders artisan assignments, attendance, rejection reason, and submits entry without wages', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('WEAVING')).toBeTruthy());
  expect(document.body.textContent).not.toContain('₹');

  fireEvent.click(screen.getByRole('button', { name: 'Entries' }));
  await waitFor(() => expect(screen.getByText('Recount')).toBeTruthy());

  fireEvent.change(screen.getByLabelText('Assignment'), { target: { value: 'asg-1' } });
  fireEvent.change(screen.getByLabelText('Qty'), { target: { value: '15' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

  await waitFor(() => expect(entriesApi.createEntry).toHaveBeenCalledTimes(1));
  expect(entriesApi.createEntry.mock.calls[0][0]).toEqual(expect.objectContaining({ assignmentId: 'asg-1', qty: 15 }));
});

test('non-ARTISAN sees artisanOnly message', () => {
  authState.role = 'MANAGER';
  renderPage();
  expect(screen.getByText('This page is for artisans only.')).toBeTruthy();
  expect(meApi.getMyAssignments).not.toHaveBeenCalled();
});
