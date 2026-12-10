/**
 * Raw materials catalogue. onHand/reserved/stockVersion are read-only; no
 * manual stock modifications are exposed. Creation starts at zero.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { createMaterial, listMaterials, updateMaterial } from '../../api/materials.js';
import { listSuppliers } from '../../api/suppliers.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise, formatQty } from '../../lib/format.js';

const CATEGORIES = ['YARN', 'DYE', 'THREAD', 'PACKAGING', 'OTHER'];
const UNITS = ['kg', 'g', 'm', 'pc', 'l'];
const emptyForm = { code: '', name: '', nameTa: '', category: 'OTHER', unit: 'kg', reorderLevel: 0, packSize: 1, unitCostPaise: 0, preferredSupplierId: '' };

function MaterialForm({ initial, suppliers, onSubmit, onCancel, busy, error }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(initial ? { ...initial, preferredSupplierId: initial.preferredSupplierId ?? '' } : emptyForm); const [localError, setLocalError] = useState('');
  function setField(field, value) { setForm((p) => ({ ...p, [field]: value })); }
  async function submit(event) {
    event.preventDefault(); setLocalError('');
    if (!form.name?.trim() || (!initial?.id && !form.code?.trim())) { setLocalError(t('m2.materials.errors.codeName')); return; }
    if (!(Number(form.packSize) > 0)) { setLocalError(t('m2.materials.errors.packSize')); return; }
    if (!(Number(form.reorderLevel ?? 0) >= 0)) { setLocalError(t('m2.materials.errors.reorder')); return; }
    if (!Number.isInteger(Number(form.unitCostPaise ?? 0)) || Number(form.unitCostPaise ?? 0) < 0) { setLocalError(t('m2.materials.errors.cost')); return; }
    const payload = { name: form.name.trim(), nameTa: form.nameTa || undefined, category: form.category, unit: form.unit, reorderLevel: Number(form.reorderLevel ?? 0), packSize: Number(form.packSize), unitCostPaise: Number(form.unitCostPaise ?? 0), preferredSupplierId: form.preferredSupplierId || undefined };
    if (initial?.id) { delete payload.code; payload.preferredSupplierId = form.preferredSupplierId || null; if (form.status) payload.status = form.status; } else payload.code = form.code.trim();
    await onSubmit(payload);
  }
  return <form onSubmit={submit} noValidate className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="text-lg font-semibold">{initial?.id ? t('m2.materials.edit') : t('m2.materials.create')}</h2>{(localError || error) ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{localError || error}</p> : null}<div className="mt-4 grid gap-3 sm:grid-cols-2">
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.code')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.code ?? ''} onChange={(e) => setField('code', e.target.value)} disabled={Boolean(initial?.id)} required /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.name')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.name ?? ''} onChange={(e) => setField('name', e.target.value)} required /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.nameTa')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.nameTa ?? ''} onChange={(e) => setField('nameTa', e.target.value)} /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.category')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.category ?? 'OTHER'} onChange={(e) => setField('category', e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.unit')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.unit ?? 'kg'} onChange={(e) => setField('unit', e.target.value)}>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.materials.packSize')}<input type="number" min="0.001" step="0.001" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.packSize ?? 1} onChange={(e) => setField('packSize', e.target.value)} required /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.materials.reorderLevel')}<input type="number" min="0" step="0.001" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.reorderLevel ?? 0} onChange={(e) => setField('reorderLevel', e.target.value)} /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.materials.unitCost')}<input type="number" min="0" step="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.unitCostPaise ?? 0} onChange={(e) => setField('unitCostPaise', e.target.value)} /><span className="text-xs text-slate-500">{formatPaise(form.unitCostPaise ?? 0)}</span></label>
    <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">{t('m2.materials.preferredSupplier')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.preferredSupplierId ?? ''} onChange={(e) => setField('preferredSupplierId', e.target.value)}><option value="">{t('m2.materials.noPreference')}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierNo} — {s.name}</option>)}</select></label>
    {initial?.id ? <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">{t('m2.fields.status')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.status ?? 'ACTIVE'} onChange={(e) => setField('status', e.target.value)}><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option></select></label> : null}
  </div><div className="mt-4 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button><Button type="submit" disabled={busy}>{busy ? t('common.loading') : t('common.save')}</Button></div></form>;
}

export function MaterialsPage() {
  const { t } = useTranslation(); const { role } = useAuth(); const queryClient = useQueryClient(); const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [lowStock, setLowStock] = useState(false); const [creating, setCreating] = useState(false); const [editing, setEditing] = useState(null); const [formError, setFormError] = useState('');
  const canManage = ['ADMIN', 'MANAGER', 'STOREKEEPER'].includes(role);
  const query = useQuery({ queryKey: ['materials', { q, status, lowStock }], queryFn: () => listMaterials({ q: q || undefined, status: status || undefined, lowStock: lowStock ? 'true' : undefined, limit: 50, sort: 'name' }) });
  const suppliersQuery = useQuery({ queryKey: ['suppliers', 'materials-preferred'], queryFn: () => listSuppliers({ limit: 100, sort: 'name' }) });
  const items = query.data?.items ?? []; const suppliers = suppliersQuery.data?.items ?? [];
  const invalidate = async () => queryClient.invalidateQueries({ queryKey: ['materials'] });
  const createMutation = useMutation({ mutationFn: createMaterial, onSuccess: async () => { setCreating(false); setFormError(''); await invalidate(); }, onError: (err) => setFormError(apiErrorMessage(err)) });
  const updateMutation = useMutation({ mutationFn: ({ id, patch }) => updateMaterial(id, patch), onSuccess: async () => { setEditing(null); setFormError(''); await invalidate(); }, onError: (err) => setFormError(apiErrorMessage(err)) });

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m2.materials.title')} subtitle={t('m2.materials.subtitle')} actions={canManage && !creating && !editing ? <Button onClick={() => setCreating(true)}>{t('m2.materials.create')}</Button> : null} />
    {canManage && creating ? <MaterialForm suppliers={suppliers} onSubmit={(body) => createMutation.mutateAsync(body)} onCancel={() => setCreating(false)} busy={createMutation.isPending} error={formError} /> : null}
    {canManage && editing ? <MaterialForm initial={editing} suppliers={suppliers} onSubmit={(patch) => updateMutation.mutateAsync({ id: editing.id, patch })} onCancel={() => setEditing(null)} busy={updateMutation.isPending} error={formError} /> : null}
    <div className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_150px_auto]"><input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" placeholder={t('m2.materials.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('m2.materials.search')} /><select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('m2.fields.status')}><option value="">{t('m2.allStatuses')}</option><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option></select><label className="flex min-h-tap items-center gap-2 text-sm font-medium"><input type="checkbox" checked={lowStock} onChange={(e) => setLowStock(e.target.checked)} />{t('m2.materials.lowStock')}</label></div>
    {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : items.length === 0 ? <EmptyState title={t('m2.materials.empty')} message={t('m2.materials.emptyBody')} action={canManage ? <Button onClick={() => setCreating(true)}>{t('m2.materials.create')}</Button> : null} /> : <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m2.fields.code')}</th><th className="px-4 py-3">{t('m2.fields.name')}</th><th className="px-4 py-3">{t('m2.fields.unit')}</th><th className="px-4 py-3">{t('m2.materials.onHand')}</th><th className="px-4 py-3">{t('m2.materials.reserved')}</th><th className="px-4 py-3">{t('m2.materials.available')}</th><th className="px-4 py-3">{t('m2.materials.reorder')}</th><th className="px-4 py-3">{t('m2.materials.cost')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th><th className="px-4 py-3">{t('m2.actions')}</th></tr></thead><tbody>{items.map((material) => <tr key={material.id} className="border-t border-slate-100"><td className="px-4 py-3 font-medium">{material.code}</td><td className="px-4 py-3">{material.name}</td><td className="px-4 py-3">{material.unit}</td><td className="px-4 py-3">{formatQty(material.onHand)}</td><td className="px-4 py-3">{formatQty(material.reserved)}</td><td className={material.available < material.reorderLevel ? 'px-4 py-3 font-semibold text-red-700' : 'px-4 py-3'}>{formatQty(material.available)}</td><td className="px-4 py-3">{formatQty(material.reorderLevel)}</td><td className="px-4 py-3">{formatPaise(material.unitCostPaise)}</td><td className="px-4 py-3"><StatusBadge status={material.status} /></td><td className="px-4 py-3">{canManage ? <Button variant="secondary" onClick={() => setEditing(material)}>{t('common.edit')}</Button> : null}</td></tr>)}</tbody></table></div>
      <div className="grid gap-3 md:hidden">{items.map((material) => <article key={material.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex justify-between gap-2"><p className="font-semibold">{material.code}</p><StatusBadge status={material.status} /></div><p className="mt-1 text-sm text-slate-600">{material.name}</p><div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs"><div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">{t('m2.materials.onHand')}</p><p className="mt-1 font-semibold">{formatQty(material.onHand)}</p></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">{t('m2.materials.reserved')}</p><p className="mt-1 font-semibold">{formatQty(material.reserved)}</p></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">{t('m2.materials.available')}</p><p className="mt-1 font-semibold">{formatQty(material.available)}</p></div></div>{canManage ? <Button className="mt-3 w-full" variant="secondary" onClick={() => setEditing(material)}>{t('common.edit')}</Button> : null}</article>)}</div>
    </>}
  </section>;
}
export default MaterialsPage;
