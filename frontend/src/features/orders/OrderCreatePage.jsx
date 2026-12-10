/** Create DRAFT order. Multi-line; customer + product selection; totals; validation. */
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { listCustomers } from '../../api/customers.js';
import { listProducts } from '../../api/products.js';
import { createOrder } from '../../api/orders.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { formatPaise } from '../../lib/format.js';

function todayKey() { return new Date().toISOString().slice(0, 10); }
function dateKeyPlusDays(days) { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); }

const DEFAULT_MESSAGES = Object.freeze({
  customer: 'Select a customer.',
  deadlineRequired: 'Deadline is required.',
  deadlineBefore: 'Deadline cannot precede order date.',
  lines: 'Add 1–20 lines.',
  product: 'Select a product.',
  qty: 'Quantity must be an integer >= 1.',
  unitPrice: 'Unit price must be integer paise >= 0.',
});

export function validateOrderForm(form, products = [], messages = DEFAULT_MESSAGES) {
  const m = { ...DEFAULT_MESSAGES, ...messages };
  const errors = {};
  if (!form.customerId) errors.customerId = m.customer;
  if (!form.deadline) errors.deadline = m.deadlineRequired;
  else if (form.deadline < todayKey()) errors.deadline = m.deadlineBefore;
  if (!Array.isArray(form.lines) || form.lines.length < 1 || form.lines.length > 20) errors.lines = m.lines;
  else form.lines.forEach((line, index) => {
    if (!line.productId) errors[`lines.${index}.productId`] = m.product;
    if (!Number.isInteger(Number(line.qty)) || Number(line.qty) < 1) errors[`lines.${index}.qty`] = m.qty;
    if (line.unitPricePaise !== '' && line.unitPricePaise !== undefined && (!Number.isInteger(Number(line.unitPricePaise)) || Number(line.unitPricePaise) < 0)) errors[`lines.${index}.unitPricePaise`] = m.unitPrice;
    void products;
  });
  return errors;
}

export function OrderCreatePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ customerId: '', deadline: dateKeyPlusDays(14), notes: '', lines: [{ productId: '', qty: 1, unitPricePaise: '' }] });
  const [errors, setErrors] = useState({}); const [serverError, setServerError] = useState('');
  const customersQuery = useQuery({ queryKey: ['customers', 'order-form', 'ACTIVE'], queryFn: () => listCustomers({ status: 'ACTIVE', limit: 100, sort: 'name' }) });
  const productsQuery = useQuery({ queryKey: ['products', 'order-form', 'ACTIVE'], queryFn: () => listProducts({ status: 'ACTIVE', limit: 100, sort: 'name' }) });
  const customers = (customersQuery.data?.items ?? []).filter((c) => c.status === 'ACTIVE');
  const products = (productsQuery.data?.items ?? []).filter((p) => p.status === 'ACTIVE');
  const productById = new Map(products.map((p) => [p.id, p]));

  const totalPaise = useMemo(() => form.lines.reduce((sum, line) => { const product = productById.get(line.productId); const qty = Number(line.qty); if (!product || !Number.isInteger(qty) || qty < 1) return sum; const unitPricePaise = line.unitPricePaise === '' || line.unitPricePaise === undefined ? Number(product.sellingPricePaise ?? 0) : Number(line.unitPricePaise); return sum + (Number.isInteger(unitPricePaise) && unitPricePaise >= 0 ? qty * unitPricePaise : 0); }, 0), [form.lines, products]); // eslint-disable-line react-hooks/exhaustive-deps

  function setField(field, value) { setForm((p) => ({ ...p, [field]: value })); }
  function setLine(index, field, value) { setForm((p) => ({ ...p, lines: p.lines.map((line, i) => i === index ? { ...line, [field]: value } : line) })); }
  function selectProduct(index, productId) { const product = productById.get(productId); setForm((p) => ({ ...p, lines: p.lines.map((line, i) => i === index ? { ...line, productId, unitPricePaise: '' , _priceHint: product?.sellingPricePaise } : line) })); }
  function addLine() { setForm((p) => p.lines.length >= 20 ? p : { ...p, lines: [...p.lines, { productId: '', qty: 1, unitPricePaise: '' }] }); }
  function removeLine(index) { setForm((p) => p.lines.length === 1 ? p : { ...p, lines: p.lines.filter((_, i) => i !== index) }); }

  const mutation = useMutation({ mutationFn: createOrder, onSuccess: (order) => navigate(`/orders/${order.id}`), onError: (err) => setServerError(apiErrorMessage(err)) });

  async function submit(event) {
    event.preventDefault(); setServerError('');
    const messages = {
      customer: t('m3.validation.customer'),
      deadlineRequired: t('m3.validation.deadlineRequired'),
      deadlineBefore: t('m3.validation.deadlineBefore'),
      lines: t('m3.validation.lines'),
      product: t('m3.validation.product'),
      qty: t('m3.validation.qty'),
      unitPrice: t('m3.validation.unitPrice'),
    };
    const validation = validateOrderForm(form, products, messages); setErrors(validation); if (Object.keys(validation).length) return;
    const body = { customerId: form.customerId, deadline: form.deadline, notes: form.notes || undefined, lines: form.lines.map((line) => ({ productId: line.productId, qty: Number(line.qty), ...(line.unitPricePaise === '' || line.unitPricePaise === undefined ? {} : { unitPricePaise: Number(line.unitPricePaise) }) })) };
    await mutation.mutateAsync(body);
  }

  const loading = customersQuery.isLoading || productsQuery.isLoading; const queryError = customersQuery.isError || productsQuery.isError;
  if (loading) return <LoadingState message={t('m3.form.loading')} />; if (queryError) return <ErrorState message={apiErrorMessage(customersQuery.error ?? productsQuery.error)} onRetry={() => { customersQuery.refetch(); productsQuery.refetch(); }} />;
  if (customers.length === 0 || products.length === 0) return <section className="mx-auto max-w-3xl"><PageHeader title={t('m3.create')} /><EmptyState title={customers.length === 0 ? t('m3.form.noCustomers') : t('m3.form.noProducts')} message={t('m3.form.setupBody')} action={<Link to={customers.length === 0 ? '/customers' : '/products'}><Button>{t('m3.form.goSetup')}</Button></Link>} /></section>;

  return <section className="mx-auto max-w-5xl"><PageHeader title={t('m3.create')} subtitle={t('m3.form.subtitle')} actions={<Link to="/orders"><Button variant="secondary">{t('m3.back')}</Button></Link>} />
    <form onSubmit={submit} noValidate className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">{serverError ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{serverError}</p> : null}{errors.lines && typeof errors.lines === 'string' ? <p className="text-sm text-red-600" role="alert">{errors.lines}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2"><label className="flex flex-col gap-1 text-sm font-medium">{t('m3.customer')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.customerId} onChange={(e) => setField('customerId', e.target.value)} aria-invalid={Boolean(errors.customerId)}><option value="">{t('m3.form.selectCustomer')}</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.customerNo} — {customer.name}</option>)}</select>{errors.customerId ? <span className="text-xs text-red-600" role="alert">{errors.customerId}</span> : null}</label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m3.deadline')}<input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.deadline} onChange={(e) => setField('deadline', e.target.value)} aria-invalid={Boolean(errors.deadline)} />{errors.deadline ? <span className="text-xs text-red-600" role="alert">{errors.deadline}</span> : null}</label></div>
      <div className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{t('m3.form.orderLines')}</h2><Button type="button" variant="secondary" onClick={addLine} disabled={form.lines.length >= 20}>{t('m3.form.addLine')}</Button></div>{form.lines.map((line, index) => { const product = productById.get(line.productId); const keyPrefix = `lines.${index}`; return <div key={index} className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1.5fr_.5fr_1fr_auto]"><label className="flex flex-col gap-1 text-sm font-medium">{t('m3.form.product')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={line.productId} onChange={(e) => selectProduct(index, e.target.value)} aria-label={t('m3.form.productLineAria', { n: index + 1 })}><option value="">{t('m3.form.selectProduct')}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}</select>{errors[`${keyPrefix}.productId`] ? <span className="text-xs text-red-600" role="alert">{errors[`${keyPrefix}.productId`]}</span> : null}{product ? <span className="text-xs text-slate-500">{t('m3.form.defaultPrice', { amount: formatPaise(product.sellingPricePaise) })}</span> : null}</label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m3.form.qty')}<input type="number" min="1" step="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={line.qty} onChange={(e) => setLine(index, 'qty', e.target.value)} aria-label={t('m3.form.quantityLineAria', { n: index + 1 })} />{errors[`${keyPrefix}.qty`] ? <span className="text-xs text-red-600" role="alert">{errors[`${keyPrefix}.qty`]}</span> : null}</label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m3.form.unitPrice')}<input type="number" min="0" step="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={line.unitPricePaise ?? ''} onChange={(e) => setLine(index, 'unitPricePaise', e.target.value)} aria-label={t('m3.form.unitPriceLineAria', { n: index + 1 })} placeholder={product ? String(product.sellingPricePaise) : t('m3.form.default')} />{errors[`${keyPrefix}.unitPricePaise`] ? <span className="text-xs text-red-600" role="alert">{errors[`${keyPrefix}.unitPricePaise`]}</span> : null}</label><Button type="button" variant="secondary" onClick={() => removeLine(index)} disabled={form.lines.length === 1}>{t('m3.form.remove')}</Button></div>; })}</div>
      <label className="flex max-w-md flex-col gap-1 text-sm font-medium">{t('m3.form.notes')}<textarea className="rounded-lg border border-slate-300 px-3 py-2" value={form.notes} onChange={(e) => setField('notes', e.target.value)} /></label>
      <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-lg font-semibold">{t('m3.form.total')} <span data-testid="order-total">{formatPaise(totalPaise)}</span></p><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? t('m3.form.creating') : t('m3.form.submit')}</Button></div>
    </form>
  </section>;
}
export default OrderCreatePage;
