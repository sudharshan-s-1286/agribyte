/**
 * Customers list + create/edit. API-connected; responsive; search + pagination
 * + status; loading/empty/error; no hard delete. i18n keys under `m2.*`.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { createCustomer, listCustomers, updateCustomer } from '../../api/customers.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';

const CUSTOMER_TYPES = ['RETAIL', 'WHOLESALE', 'INSTITUTION'];
const emptyAddress = { line1: '', village: '', district: '', state: '', pincode: '' };
const emptyForm = { name: '', type: 'RETAIL', phone: '', email: '', address: { ...emptyAddress }, notes: '' };

function CustomerForm({ initial, onSubmit, onCancel, busy, error }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(initial ?? emptyForm);
  const [localError, setLocalError] = useState('');
  const isEdit = Boolean(initial?.id);

  function setField(field, value) { setForm((prev) => ({ ...prev, [field]: value })); }
  function setAddress(field, value) { setForm((prev) => ({ ...prev, address: { ...(prev.address ?? emptyAddress), [field]: value } })); }

  function validate() {
    if (!form.name?.trim()) return t('m2.validation.name');
    if (!/^[6-9]\d{9}$/.test(form.phone ?? '')) return t('m2.validation.phone');
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return t('m2.validation.email');
    if (form.address?.pincode && !/^\d{6}$/.test(form.address.pincode)) return t('m2.validation.pincode');
    return '';
  }

  async function submit(event) {
    event.preventDefault(); const validationError = validate(); setLocalError(validationError); if (validationError) return;
    const payload = { ...form, email: form.email || undefined, address: Object.fromEntries(Object.entries(form.address ?? {}).filter(([, v]) => v !== '')) };
    if (isEdit) { delete payload.customerNo; }
    await onSubmit(payload);
  }

  return <form onSubmit={submit} noValidate className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
    <h2 className="text-lg font-semibold text-slate-900">{isEdit ? t('m2.customers.edit') : t('m2.customers.create')}</h2>
    {(localError || error) ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{localError || error}</p> : null}
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">{t('m2.fields.name')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.name ?? ''} onChange={(e) => setField('name', e.target.value)} required /></label>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">{t('m2.fields.type')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.type ?? 'RETAIL'} onChange={(e) => setField('type', e.target.value)}>{CUSTOMER_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">{t('m2.fields.phone')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" inputMode="numeric" value={form.phone ?? ''} onChange={(e) => setField('phone', e.target.value)} required /></label>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">{t('m2.fields.email')}<input type="email" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.email ?? ''} onChange={(e) => setField('email', e.target.value)} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800 sm:col-span-2">{t('m2.fields.address')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.address?.line1 ?? ''} onChange={(e) => setAddress('line1', e.target.value)} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">{t('m2.fields.village')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.address?.village ?? ''} onChange={(e) => setAddress('village', e.target.value)} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">{t('m2.fields.district')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.address?.district ?? ''} onChange={(e) => setAddress('district', e.target.value)} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">{t('m2.fields.state')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.address?.state ?? ''} onChange={(e) => setAddress('state', e.target.value)} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">{t('m2.fields.pincode')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" inputMode="numeric" value={form.address?.pincode ?? ''} onChange={(e) => setAddress('pincode', e.target.value)} /></label>
      {isEdit ? <label className="flex flex-col gap-1 text-sm font-medium text-slate-800 sm:col-span-2">{t('m2.fields.status')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.status ?? 'ACTIVE'} onChange={(e) => setField('status', e.target.value)}><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option></select></label> : null}
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-800 sm:col-span-2">{t('m2.fields.notes')}<textarea className="rounded-lg border border-slate-300 px-3 py-2" value={form.notes ?? ''} onChange={(e) => setField('notes', e.target.value)} /></label>
    </div>
    <div className="mt-4 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button><Button type="submit" disabled={busy}>{busy ? t('common.loading') : t('common.save')}</Button></div>
  </form>;
}

export function CustomersPage() {
  const { t } = useTranslation(); const { role } = useAuth(); const queryClient = useQueryClient();
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1); const [editing, setEditing] = useState(null); const [creating, setCreating] = useState(false); const [formError, setFormError] = useState('');
  const canManage = ['ADMIN', 'MANAGER'].includes(role);
  const params = useMemo(() => ({ q: q || undefined, status: status || undefined, page, limit: 20, sort: 'name' }), [q, status, page]);
  const query = useQuery({ queryKey: ['customers', params], queryFn: () => listCustomers(params) });
  const items = query.data?.items ?? []; const meta = query.data?.meta ?? {};
  const invalidate = async () => { await queryClient.invalidateQueries({ queryKey: ['customers'] }); };

  const createMutation = useMutation({ mutationFn: createCustomer, onSuccess: async () => { setCreating(false); setFormError(''); await invalidate(); }, onError: (err) => setFormError(apiErrorMessage(err)) });
  const updateMutation = useMutation({ mutationFn: ({ id, patch }) => updateCustomer(id, patch), onSuccess: async () => { setEditing(null); setFormError(''); await invalidate(); }, onError: (err) => setFormError(apiErrorMessage(err)) });

  return <section className="mx-auto max-w-7xl">
    <PageHeader title={t('m2.customers.title')} subtitle={t('m2.customers.subtitle')} actions={canManage && !creating && !editing ? <Button onClick={() => setCreating(true)}>{t('m2.customers.create')}</Button> : null} />
    {canManage && creating ? <div className="mb-5"><CustomerForm onSubmit={(body) => createMutation.mutateAsync(body)} onCancel={() => setCreating(false)} busy={createMutation.isPending} error={formError} /></div> : null}
    {canManage && editing ? <div className="mb-5"><CustomerForm initial={editing} onSubmit={(patch) => updateMutation.mutateAsync({ id: editing.id, patch })} onCancel={() => setEditing(null)} busy={updateMutation.isPending} error={formError} /></div> : null}
    <div className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_160px]"><input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" placeholder={t('m2.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label={t('m2.search')} /><select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label={t('m2.fields.status')}><option value="">{t('m2.allStatuses')}</option><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option></select></div>
    {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : items.length === 0 ? <EmptyState title={t('m2.empty')} message={t('m2.emptyBody')} action={canManage ? <Button onClick={() => setCreating(true)}>{t('m2.customers.create')}</Button> : null} /> : <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m2.fields.customerNo')}</th><th className="px-4 py-3">{t('m2.fields.name')}</th><th className="px-4 py-3">{t('m2.fields.phone')}</th><th className="px-4 py-3">{t('m2.fields.type')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th><th className="px-4 py-3">{t('m2.actions')}</th></tr></thead><tbody>{items.map((customer) => <tr key={customer.id} className="border-t border-slate-100"><td className="px-4 py-3 font-medium">{customer.customerNo}</td><td className="px-4 py-3"><Link className="text-brand-700 underline" to={`/customers/${customer.id}`}>{customer.name}</Link></td><td className="px-4 py-3">{customer.phone}</td><td className="px-4 py-3">{customer.type}</td><td className="px-4 py-3"><StatusBadge status={customer.status} /></td><td className="px-4 py-3">{canManage ? <Button variant="secondary" onClick={() => setEditing(customer)}>{t('common.edit')}</Button> : null}</td></tr>)}</tbody></table></div>
      <div className="grid gap-3 md:hidden">{items.map((customer) => <article key={customer.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between gap-2"><p className="font-semibold">{customer.name}</p><StatusBadge status={customer.status} /></div><p className="mt-1 text-xs text-slate-500">{customer.customerNo}</p><p className="mt-2 text-sm">{customer.phone}</p>{canManage ? <Button className="mt-3 w-full" variant="secondary" onClick={() => setEditing(customer)}>{t('common.edit')}</Button> : null}</article>)}</div>
      <div className="mt-4 flex items-center justify-between text-sm text-slate-600"><span>{t('m2.total', { count: meta.total ?? items.length })}</span><div className="flex gap-2"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('m2.previous')}</Button><Button variant="secondary" disabled={!meta.total || page * (meta.limit ?? 20) >= meta.total} onClick={() => setPage((p) => p + 1)}>{t('m2.next')}</Button></div></div>
    </>}
  </section>;
}
export default CustomersPage;
