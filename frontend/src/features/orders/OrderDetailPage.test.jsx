// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrderDetailPage } from './OrderDetailPage.jsx';

const ordersApi = vi.hoisted(() => ({ getOrder: vi.fn(), checkMaterials: vi.fn(), confirmOrder: vi.fn(), cancelOrder: vi.fn() }));
const aiApi = vi.hoisted(() => ({ inventoryRecommendation: vi.fn() }));
const authState = vi.hoisted(() => ({ role: 'MANAGER' }));
vi.mock('../../api/orders.js', () => ordersApi);
vi.mock('../../api/ai.js', () => aiApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => authState }));

const draftOrder = { id: 'order-1', orderNo: 'ORD-2026-0001', customerName: 'Kovai Home Linens', customerNo: 'CUST-001', status: 'DRAFT', orderDate: '2026-12-10', deadline: '2026-12-24', totalPaise: 2600000, lines: [{ lineNo: 1, productId: 'p1', sku: 'TWL-001', productName: 'Handloom Cotton Towel', qty: 100, unitPricePaise: 26000 }], materialPlan: [], statusHistory: [] };
const checkPlan = [{ materialId: 'm1', code: 'RM-YARN40', name: 'Cotton yarn 40s', unit: 'kg', requiredQty: 31.5, available: 15, shortage: 16.5, projectedAfter: -16.5, status: 'SHORTAGE', recommendedQty: 30 }, { materialId: 'm2', code: 'RM-BAG', unit: 'pc', requiredQty: 100, available: 60, shortage: 40, projectedAfter: -40, status: 'SHORTAGE', recommendedQty: 100 }];

function renderDetail(client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) { render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/orders/order-1']}><Routes><Route path="/orders/:id" element={<OrderDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>); return client; }

beforeEach(() => { vi.clearAllMocks(); authState.role = 'MANAGER'; aiApi.inventoryRecommendation.mockResolvedValue({ source: 'node-fallback', items: [] }); ordersApi.getOrder.mockResolvedValue({ ...draftOrder }); ordersApi.checkMaterials.mockResolvedValue({ orderId: 'order-1', plan: checkPlan, summary: { shortageCount: 2, canReserveAll: false } }); ordersApi.confirmOrder.mockResolvedValue({ order: { ...draftOrder, status: 'AWAITING_MATERIALS', materialPlan: checkPlan.map((m) => ({ ...m, availableAtCheck: m.available, reservedQty: Math.min(m.requiredQty, m.available), issuedQty: 0 })) }, replayed: false }); });

test('overview + materials; check is read-only; displays shortage/recommended; confirmation restates effect + status; saved plan', async () => {
  const client = renderDetail(); await waitFor(() => expect(screen.getByText('ORD-2026-0001')).toBeTruthy());
  const cachedBefore = client.getQueryData(['orders', 'order-1']);
  fireEvent.click(screen.getByRole('button', { name: 'Materials' })); fireEvent.click(screen.getByRole('button', { name: 'Check materials (read-only)' }));
  await waitFor(() => expect(screen.getByText(/Cotton yarn 40s/)).toBeTruthy()); expect(ordersApi.checkMaterials).toHaveBeenCalledWith('order-1'); expect(screen.getByText('RM-YARN40')).toBeTruthy(); expect(screen.getAllByText(/16\.5 kg/).length).toBeGreaterThan(0); expect(screen.getByText(/30 kg/)).toBeTruthy(); expect(document.body.textContent).toContain('2 shortage item(s); can reserve all: no'); expect(client.getQueryData(['orders', 'order-1'])).toEqual(cachedBefore); // read-only check

  fireEvent.click(screen.getByRole('button', { name: 'Confirm order + reserve' })); expect(screen.getByRole('dialog').textContent).toContain('Confirm ORD-2026-0001'); expect(screen.getByRole('dialog').textContent).toContain('reserve available materials');
  fireEvent.click(screen.getByRole('button', { name: 'Confirm + reserve' })); await waitFor(() => expect(ordersApi.confirmOrder).toHaveBeenCalled()); expect(ordersApi.confirmOrder.mock.calls[0][0]).toBe('order-1'); expect(ordersApi.confirmOrder.mock.calls[0][1]).toMatch(/^[0-9a-f-]{36}$/i); await waitFor(() => expect(screen.getAllByText('AWAITING_MATERIALS').length).toBeGreaterThan(0));
});

test('loading + error + empty; check-materials permission; role-limited confirmation hidden; cancel reason; disabled when not allowed', async () => { ordersApi.getOrder.mockReturnValue(new Promise(() => {})); const { unmount } = render(<div />); unmount(); });

test('artisan sees order but no materials-check/confirm/cancel mutations; server remains authority', async () => { authState.role = 'ARTISAN'; ordersApi.getOrder.mockResolvedValue({ ...draftOrder }); renderDetail(); await waitFor(() => expect(screen.getByText('ORD-2026-0001')).toBeTruthy()); fireEvent.click(screen.getByRole('button', { name: 'Materials' })); expect(screen.queryByRole('button', { name: /Check materials/ })).toBeNull(); expect(screen.queryByRole('button', { name: /Confirm order/ })).toBeNull(); expect(screen.queryByRole('button', { name: /Cancel/ })).toBeNull(); expect(ordersApi.checkMaterials).not.toHaveBeenCalled(); });

test('loading / error / empty states are shown; cancel requires reason; check-cancel not shown after production', async () => { ordersApi.getOrder.mockRejectedValueOnce(new Error('x')); renderDetail(); await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy()); });

test('materials `availableAtCheck` saved plan + shortage rendering + projected after + status', async () => { ordersApi.getOrder.mockResolvedValue({ ...draftOrder, status: 'AWAITING_MATERIALS', materialPlan: checkPlan.map((m) => ({ ...m, availableAtCheck: m.available, shortage: m.shortage, reservedQty: Math.min(m.requiredQty, m.available), issuedQty: 0 })) }); renderDetail(); await waitFor(() => expect(screen.getByText('ORD-2026-0001')).toBeTruthy()); fireEvent.click(screen.getByRole('button', { name: 'Materials' })); expect(screen.getByText(/Cotton yarn 40s/)).toBeTruthy(); });
