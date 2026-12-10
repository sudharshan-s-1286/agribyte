/** Suppliers list + create/edit; no procurement (M4+). */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { createSupplier, listSuppliers, updateSupplier } from '../../api/suppliers.js';
import { listMaterials } from '../../api/materials.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';

const emptyForm = { name: '', contactPerson: '', phone: '', address: '', materialIds: [], leadTimeDays: 0 };

function SupplierForm({ initial, materials, onSubmit, onCancel, busy, error }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(initial ?? emptyForm); const [localError, setLocalError] = useState('');
  function setField(field, value) { setForm((p) => ({ ...p, [field]: value })); }
  async function submit(event) {
    event.preventDefault(); setLocalError('');
    if (!form.name?.trim()) { setLocalError(t('m2.validation.name')); return; }
    if (form.phone && !/^[6-9]\d{9}$/.test(form.phone)) { setLocalError(t('m2.validation.phone')); return; }
    if (!Number.isInteger(Number(form.leadTimeDays ?? 0)) || Number(form.leadTimeDays ?? 0) < 0) { setLocalError(t('m2.suppliers.errors.leadTime')); return; }
    const payload = { name: form.name.trim(), contactPerson: form.contactPerson || undefined, phone: form.phone || undefined, address: form.address || undefined, materialIds: form.materialIds ?? [], leadTimeDays: Number(form.leadTimeDays ?? 0) };
    if (initial?.id) delete payload.supplierNo;
    await onSubmit(payload);
  }
  return <form onSubmit={submit} noValidate className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="text-lg font-semibold">{initial?.id ? t('m2.suppliers.edit') : t('m2.suppliers.create')}</h2>{(localError || error) ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{localError || error}</p> : null}<div className="mt-4 grid gap-3 sm:grid-cols-2">
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.name')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.name ?? ''} onChange={(e) => setField('name', e.target.value)} required /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.suppliers.contactPerson')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.contactPerson ?? ''} onChange={(e) => setField('contactPerson', e.target.value)} /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.phone')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" inputMode="numeric" value={form.phone ?? ''} onChange={(e) => setField('phone', e.target.value)} /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.suppliers.leadTime')}<input type="number" min="0" step="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.leadTimeDays ?? 0} onChange={(e) => setField('leadTimeDays', e.target.value)} /></label>
    <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">{t('m2.suppliers.address')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.address ?? ''} onChange={(e) => setField('address', e.target.value)} /></label>
    <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">{t('m2.suppliers.suppliedMaterials')}</legend><div className="mt-2 grid max-h-48 gap-2 overflow-y-auto rounded-lg border border-slate-200 p-3 sm:grid-cols-2">{materials.length === 0 ? <p className="text-sm text-slate-500">{t('m2.suppliers.noMaterials')}</p> : materials.map((material) => <label key={material.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={(form.materialIds ?? []).includes(material.id)} onChange={(e) => setField('materialIds', e.target.checked ? [...(form.materialIds ?? []), material.id] : (form.materialIds ?? []).filter((id) => id !== material.id))} /><span>{material.code} — {material.name}</span></label>)}</div></fieldset>
    {initial?.id ? <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">{t('m2.fields.status')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.status ?? 'ACTIVE'} onChange={(e) => setField('status', e.target.value)}><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option></select></label> : null}
  </div><div className="mt-4 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button><Button type="submit" disabled={busy}>{busy ? t('common.loading') : t('common.save')}</Button></div></form>;
}

export function SuppliersPage() {
  const { t } = useTranslation(); const { role } = useAuth(); const queryClient = useQueryClient(); const [q, setQ] = useState(''); const [creating, setCreating] = useState(false); const [editing, setEditing] = useState(null); const [formError, setFormError] = useState('');
  const canManage = ['ADMIN', 'MANAGER', 'STOREKEEPER'].includes(role);
  const query = useQuery({ queryKey: ['suppliers', { q }], queryFn: () => listSuppliers({ q: q || undefined, limit: 50, sort: 'name' }) });
  const materialsQuery = useQuery({ queryKey: ['materials', 'suppliers'], queryFn: () => listMaterials({ limit: 100, sort: 'name' }) });
  const items = query.data?.items ?? []; const materials = materialsQuery.data?.items ?? [];
  const invalidate = async () => queryClient.invalidateQueries({ queryKey: ['suppliers'] });
  const createMutation = useMutation({ mutationFn: createSupplier, onSuccess: async () => { setCreating(false); setFormError(''); await invalidate(); }, onError: (err) => setFormError(apiErrorMessage(err)) });
  const updateMutation = useMutation({ mutationFn: ({ id, patch }) => updateSupplier(id, patch), onSuccess: async () => { setEditing(null); setFormError(''); await invalidate(); }, onError: (err) => setFormError(apiErrorMessage(err)) });

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m2.suppliers.title')} subtitle={t('m2.suppliers.subtitle')} actions={canManage && !creating && !editing ? <Button onClick={() => setCreating(true)}>{t('m2.suppliers.create')}</Button> : null} />
    {canManage && creating ? <SupplierForm materials={materials} onSubmit={(body) => createMutation.mutateAsync(body)} onCancel={() => setCreating(false)} busy={createMutation.isPending} error={formError} /> : null}
    {canManage && editing ? <SupplierForm initial={editing} materials={materials} onSubmit={(patch) => updateMutation.mutateAsync({ id: editing.id, patch })} onCancel={() => setEditing(null)} busy={updateMutation.isPending} error={formError} /> : null}
    <div className="mb-4"><input className="min-h-tap w-full max-w-md rounded-lg border border-slate-300 px-3 py-2" placeholder={t('m2.suppliers.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('m2.suppliers.search')} /></div>
    {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : items.length === 0 ? <EmptyState title={t('m2.suppliers.empty')} message={t('m2.suppliers.emptyBody')} action={canManage ? <Button onClick={() => setCreating(true)}>{t('m2.suppliers.create')}</Button> : null} /> : <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m2.suppliers.no')}</th><th className="px-4 py-3">{t('m2.fields.name')}</th><th className="px-4 py-3">{t('m2.suppliers.contact')}</th><th className="px-4 py-3">{t('m2.fields.phone')}</th><th className="px-4 py-3">{t('m2.suppliers.materials')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th><th className="px-4 py-3">{t('m2.actions')}</th></tr></thead><tbody>{items.map((supplier) => <tr key={supplier.id} className="border-t border-slate-100"><td className="px-4 py-3 font-medium">{supplier.supplierNo}</td><td className="px-4 py-3">{supplier.name}</td><td className="px-4 py-3">{supplier.contactPerson || t('m2.dash')}</td><td className="px-4 py-3">{supplier.phone || t('m2.dash')}</td><td className="px-4 py-3">{(supplier.materialIds ?? []).length}</td><td className="px-4 py-3"><StatusBadge status={supplier.status} /></td><td className="px-4 py-3">{canManage ? <Button variant="secondary" onClick={() => setEditing(supplier)}>{t('common.edit')}</Button> : null}</td></tr>)}</tbody></table></div>
      <div className="grid gap-3 md:hidden">{items.map((supplier) => <article key={supplier.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex justify-between gap-2"><p className="font-semibold">{supplier.name}</p><StatusBadge status={supplier.status} /></div><p className="mt-1 text-xs text-slate-500">{supplier.supplierNo}</p><p className="mt-2 text-sm">{supplier.phone || t('m2.dash')}</p>{canManage ? <Button className="mt-3 w-full" variant="secondary" onClick={() => setEditing(supplier)}>{t('common.edit')}</Button> : null}</article>)}</div>
    </>}
  </section>;
}
export default SuppliersPage;
