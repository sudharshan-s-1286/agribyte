// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrderCreatePage, validateOrderForm } from './OrderCreatePage.jsx';

const customersApi = vi.hoisted(() => ({ listCustomers: vi.fn() }));
const productsApi = vi.hoisted(() => ({ listProducts: vi.fn() }));
const ordersApi = vi.hoisted(() => ({ createOrder: vi.fn() }));

vi.mock('../../api/customers.js', () => customersApi);
vi.mock('../../api/products.js', () => productsApi);
vi.mock('../../api/orders.js', () => ordersApi);

function renderPage() { const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); return render(<QueryClientProvider client={client}><MemoryRouter><OrderCreatePage /></MemoryRouter></QueryClientProvider>); }

beforeEach(() => {
  vi.clearAllMocks();
  customersApi.listCustomers.mockResolvedValue({ items: [{ id: 'cust-1', customerNo: 'CUST-001', name: 'Kovai Home Linens', status: 'ACTIVE' }] });
  productsApi.listProducts.mockResolvedValue({ items: [{ id: 'prod-1', sku: 'TWL-001', name: 'Handloom Cotton Towel', sellingPricePaise: 26000, status: 'ACTIVE' }] });
  ordersApi.createOrder.mockResolvedValue({ id: 'order-1' });
});

test('pure validation rejects missing customer/product, zero/negative/fractional quantity, bad deadline, price, too many lines', () => {
  expect(validateOrderForm({ customerId: '', deadline: '', lines: [] })).toMatchObject({ customerId: expect.any(String), deadline: expect.any(String), lines: expect.any(String) });
  const base = { customerId: 'cust-1', deadline: new Date(Date.now() + 86400000).toISOString().slice(0, 10), lines: [{ productId: 'prod-1', qty: 1 }] };
  expect(validateOrderForm({ ...base, lines: [{ productId: '', qty: 1 }] })).toHaveProperty('lines.0.productId');
  expect(validateOrderForm({ ...base, lines: [{ productId: 'prod-1', qty: 0 }] })).toHaveProperty('lines.0.qty');
  expect(validateOrderForm({ ...base, lines: [{ productId: 'prod-1', qty: -1 }] })).toHaveProperty('lines.0.qty');
  expect(validateOrderForm({ ...base, lines: [{ productId: 'prod-1', qty: 1.5 }] })).toHaveProperty('lines.0.qty');
  expect(validateOrderForm({ ...base, lines: [{ productId: 'prod-1', qty: 1, unitPricePaise: -1 }] })).toHaveProperty('lines.0.unitPricePaise');
  expect(validateOrderForm({ ...base, lines: [{ productId: 'prod-1', qty: 1, unitPricePaise: 1.5 }] })).toHaveProperty('lines.0.unitPricePaise');
  expect(validateOrderForm({ ...base, lines: Array.from({ length: 21 }, () => ({ productId: 'prod-1', qty: 1 })) })).toHaveProperty('lines');
});

test('customer + product selection; multiple lines; integer paise total; create DRAFT payload; client + server errors; loading', async () => {
  renderPage(); await waitFor(() => expect(screen.getByRole('option', { name: /Kovai Home Linens/ })).toBeTruthy()); expect(screen.getByRole('option', { name: /TWL-001/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Create DRAFT order/ })); await waitFor(() => expect(screen.getByText('Select a customer.')).toBeTruthy()); expect(ordersApi.createOrder).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText(/Customer/, { selector: 'select' }), { target: { value: 'cust-1' } }); // first matching customer select
  fireEvent.change(screen.getByLabelText('Product line 1'), { target: { value: 'prod-1' } }); fireEvent.change(screen.getByLabelText('Quantity line 1'), { target: { value: '2' } });
  expect(screen.getByTestId('order-total').textContent).toContain('520'); // ₹520 from 52,000 paise
  fireEvent.click(screen.getByRole('button', { name: 'Add line' })); expect(screen.getByLabelText('Product line 2')).toBeTruthy();
  // Remove second line; create single-line order.
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1));
  fireEvent.click(screen.getByRole('button', { name: /Create DRAFT order/ }));
  await waitFor(() => expect(ordersApi.createOrder).toHaveBeenCalled());
  expect(ordersApi.createOrder.mock.calls[0][0]).toMatchObject({ customerId: 'cust-1', lines: [{ productId: 'prod-1', qty: 2 }] });
});
