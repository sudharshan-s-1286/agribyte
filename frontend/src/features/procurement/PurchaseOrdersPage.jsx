/** Purchase order list + create (M4). Approved on creation; no stock changes. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { createPurchaseOrder, listPurchaseOrders } from '../../api/purchaseOrders.js';
import { listSuppliers } from '../../api/suppliers.js';
import { listMaterials } from '../../api/materials.js';
import { listOrders } from '../../api/orders.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise, formatQty } from '../../lib/format.js';

function todayKey() { return new Date().toISOString().slice(0, 10); }
const emptyLine = { materialId: '', qty: 1, unitCostPaise: 0 };

export function PurchaseOrdersPage() {
  const { t } = useTranslation(); const { role } = useAuth(); const queryClient = useQueryClient();
  const canCreate = ['ADMIN', 'MANAGER'].includes(role);
  const [creating, setCreating] = useState(false); const [error, setError] = useState('');
  const [form, setForm] = useState({ supplierId: '', orderId: '', expectedDate: todayKey(), note: '', lines: [{ ...emptyLine }] });
  const query = useQuery({ queryKey: ['purchase-orders'], queryFn: () => listPurchaseOrders({ limit: 50, sort: '-createdAt' }) });
  const suppliersQuery = useQuery({ queryKey: ['suppliers', 'po'], queryFn: () => listSuppliers({ limit: 100, sort: 'name' }) });
  const materialsQuery = useQuery({ queryKey: ['materials', 'po'], queryFn: () => listMaterials({ limit: 100, sort: 'name' }) });
  const ordersQuery = useQuery({ queryKey: ['orders', 'po'], queryFn: () => listOrders({ limit: 100 }) });
  const items = query.data?.items ?? []; const suppliers = suppliersQuery.data?.items ?? []; const materials = materialsQuery.data?.items ?? []; const orders = ordersQuery.data?.items ?? [];

  function setLine(index, field, value) {
    setForm((p) => ({
      ...p,
      lines: p.lines.map((l, i) => {
        if (i !== index) return l;
        if (field === 'materialId') {
          const mat = materials.find((m) => m.id === value);
          return { ...l, materialId: value, unitCostPaise: mat ? Number(mat.unitCostPaise ?? 0) : l.unitCostPaise };
        }
        return { ...l, [field]: value };
      }),
    }));
  }

  function handleOrderChange(orderId) {
    if (!orderId) {
      setForm((p) => ({ ...p, orderId: '' }));
      return;
    }
    const order = orders.find((o) => o.id === orderId);
    const plan = order?.materialPlan ?? [];
    const prefilled = plan
      .filter((m) => Number(m.recommendedQty ?? 0) > 0 || Number(m.shortage ?? 0) > 0)
      .map((m) => {
        const mat = materials.find((item) => String(item.id) === String(m.materialId));
        return {
          materialId: String(m.materialId),
          qty: Number(m.recommendedQty ?? m.shortage ?? 1),
          unitCostPaise: Number(mat?.unitCostPaise ?? 0),
        };
      });
    setForm((p) => ({
      ...p,
      orderId,
      lines: prefilled.length > 0 ? prefilled : p.lines,
    }));
  }
  const createMutation = useMutation({
    mutationFn: () => createPurchaseOrder({
      supplierId: form.supplierId, expectedDate: form.expectedDate,
      ...(form.orderId ? { orderId: form.orderId } : {}), ...(form.note ? { note: form.note } : {}),
      lines: form.lines.map((l) => ({ materialId: l.materialId, qty: Number(l.qty), unitCostPaise: Number(l.unitCostPaise) })),
    }),
    onSuccess: async () => { setCreating(false); setError(''); setForm({ supplierId: '', orderId: '', expectedDate: todayKey(), note: '', lines: [{ ...emptyLine }] }); await queryClient.invalidateQueries({ queryKey: ['purchase-orders'] }); },
    onError: (err) => setError(apiErrorMessage(err)),
  });
  function submit(event) { event.preventDefault(); setError(''); if (!form.supplierId || !form.expectedDate || form.lines.length === 0) { setError(t('m4.po.errors.required')); return; } if (form.lines.some((l) => !l.materialId || !(Number(l.qty) > 0))) { setError(t('m4.po.errors.lines')); return; } createMutation.mutate(); }
  const totalPaise = form.lines.reduce((sum, l) => sum + Number(l.qty) * Number(l.unitCostPaise), 0);

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m4.po.title')} subtitle={t('m4.po.subtitle')} actions={canCreate && !creating ? <Button onClick={() => setCreating(true)}>{t('m4.po.create')}</Button> : null} />
    {canCreate && creating ? <form onSubmit={submit} noValidate className="mb-5 rounded-2xl border border-slate-200 bg-white p-4"><h2 className="text-lg font-semibold">{t('m4.po.create')}</h2>{error ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium">{t('m4.po.supplier')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.supplierId} onChange={(e) => setForm((p) => ({ ...p, supplierId: e.target.value }))} required><option value="">{t('m4.po.selectSupplier')}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierNo} — {s.name}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm font-medium">{t('m4.po.expectedDate')}<input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.expectedDate} onChange={(e) => setForm((p) => ({ ...p, expectedDate: e.target.value }))} required /></label>
        <label className="flex flex-col gap-1 text-sm font-medium">{t('m4.po.linkedOrder')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.orderId} onChange={(e) => handleOrderChange(e.target.value)}><option value="">{t('m4.po.noOrder')}</option>{orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.notes')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.note} onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))} /></label>
      </div>
      <div className="mt-4 space-y-2"><p className="text-sm font-semibold">{t('m4.po.lines')}</p>{form.lines.map((line, index) => <div key={index} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
        <select aria-label={t('m4.po.material')} className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={line.materialId} onChange={(e) => setLine(index, 'materialId', e.target.value)}><option value="">{t('m4.po.selectMaterial')}</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.code} — {m.name}</option>)}</select>
        <input aria-label={t('m4.po.qty')} type="number" min="0.001" step="0.001" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={line.qty} onChange={(e) => setLine(index, 'qty', e.target.value)} />
        <input aria-label={t('m4.po.unitCost')} type="number" min="0" step="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={line.unitCostPaise} onChange={(e) => setLine(index, 'unitCostPaise', e.target.value)} />
        <Button variant="secondary" onClick={() => setForm((p) => ({ ...p, lines: p.lines.filter((_, i) => i !== index) }))} disabled={form.lines.length === 1}>{t('m2.products.remove')}</Button>
      </div>)}<Button variant="secondary" onClick={() => setForm((p) => ({ ...p, lines: [...p.lines, { ...emptyLine }] }))}>{t('m4.po.addLine')}</Button></div>
      <div className="mt-4 flex items-center justify-between gap-3"><p className="text-sm font-semibold">{t('m4.po.total')} {formatPaise(totalPaise)}</p><div className="flex gap-2"><Button type="button" variant="secondary" onClick={() => setCreating(false)} disabled={createMutation.isPending}>{t('common.cancel')}</Button><Button type="submit" disabled={createMutation.isPending}>{createMutation.isPending ? t('common.loading') : t('common.save')}</Button></div></div>
    </form> : null}
    {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : items.length === 0 ? <EmptyState title={t('m4.po.empty')} message={t('m4.po.emptyBody')} /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m4.po.no')}</th><th className="px-4 py-3">{t('m4.po.supplier')}</th><th className="px-4 py-3">{t('m4.po.expectedDate')}</th><th className="px-4 py-3">{t('m4.po.lines')}</th><th className="px-4 py-3">{t('m4.po.total')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th></tr></thead><tbody>{items.map((po) => <tr key={po.id} className="border-t border-slate-100"><td className="px-4 py-3 font-medium"><Link className="text-brand-700 hover:underline" to={`/purchase-orders/${po.id}`}>{po.poNo}</Link>{po.orderId ? <span className="block text-xs text-slate-500">{t('m4.po.forOrder', { orderNo: po.orderNoRef ?? po.orderNo })}</span> : null}</td><td className="px-4 py-3">{po.supplierName}</td><td className="px-4 py-3">{po.expectedDate}</td><td className="px-4 py-3">{po.lines?.length ?? 0}</td><td className="px-4 py-3">{formatPaise(po.totalPaise)}</td><td className="px-4 py-3"><StatusBadge status={po.status} /></td></tr>)}</tbody></table></div>}
  </section>;
}
export default PurchaseOrdersPage;
