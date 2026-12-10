/** Batches list + create (M5). */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { listBatches, createBatch } from '../../api/batches.js';
import { listOrders } from '../../api/orders.js';
import { listUsers } from '../../api/users.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';

function todayKey() { return new Date().toISOString().slice(0, 10); }

export function BatchesPage() {
  const { t } = useTranslation(); const { role, user } = useAuth(); const queryClient = useQueryClient();
  const canCreate = ['ADMIN', 'MANAGER', 'SUPERVISOR'].includes(role);
  const canPickSupervisor = ['ADMIN', 'MANAGER'].includes(role);
  const [creating, setCreating] = useState(false); const [error, setError] = useState('');
  const [form, setForm] = useState({ orderId: '', lineNo: 1, plannedQty: 1, plannedStart: todayKey(), supervisorId: '' });
  const query = useQuery({ queryKey: ['batches'], queryFn: () => listBatches({ limit: 50, sort: '-createdAt' }) });
  const ordersQuery = useQuery({ queryKey: ['orders', 'batch-create'], queryFn: () => listOrders({ limit: 100, status: 'READY_FOR_PRODUCTION' }) });
  const usersQuery = useQuery({ queryKey: ['users', 'supervisors'], queryFn: listUsers, enabled: creating && canPickSupervisor });
  const orders = ordersQuery.data?.items ?? [];
  const items = query.data?.items ?? [];
  const supervisors = (usersQuery.data ?? []).filter((u) => u.status === 'ACTIVE' && u.role === 'SUPERVISOR');

  const createMutation = useMutation({
    mutationFn: () => {
      const resolvedSupervisorId = canPickSupervisor ? form.supervisorId : (user?.id ?? '');
      return createBatch({
        orderId: form.orderId,
        lineNo: Number(form.lineNo),
        plannedQty: Number(form.plannedQty),
        plannedStart: form.plannedStart,
        ...(resolvedSupervisorId ? { supervisorId: resolvedSupervisorId } : {}),
      });
    },
    onSuccess: async () => { setCreating(false); setError(''); setForm({ orderId: '', lineNo: 1, plannedQty: 1, plannedStart: todayKey(), supervisorId: '' }); await queryClient.invalidateQueries({ queryKey: ['batches'] }); },
    onError: (err) => setError(apiErrorMessage(err)),
  });
  function submit(event) {
    event.preventDefault();
    setError('');
    if (!form.orderId || !form.plannedStart || !(Number(form.plannedQty) >= 1)) { setError(t('m5.batches.errors.required')); return; }
    if (canPickSupervisor && !form.supervisorId) { setError(t('m5.batches.supervisorRequired')); return; }
    createMutation.mutate();
  }

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m5.batches.title')} subtitle={t('m5.batches.subtitle')} actions={canCreate && !creating ? <Button onClick={() => setCreating(true)}>{t('m5.batches.create')}</Button> : null} />
    {canCreate && creating ? <form onSubmit={submit} noValidate className="mb-5 rounded-2xl border border-slate-200 bg-white p-4"><h2 className="text-lg font-semibold">{t('m5.batches.create')}</h2>{error ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}<div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m5.batches.order')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.orderId} onChange={(e) => setForm((p) => ({ ...p, orderId: e.target.value }))} required><option value="">{t('m5.batches.selectOrder')}</option>{orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} — {o.customerName} ({o.totalQty} units)</option>)}</select></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m5.batches.lineNo')}<input type="number" min="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.lineNo} onChange={(e) => setForm((p) => ({ ...p, lineNo: Number(e.target.value) }))} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m5.batches.plannedQty')}<input type="number" min="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.plannedQty} onChange={(e) => setForm((p) => ({ ...p, plannedQty: Number(e.target.value) }))} required /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m5.batches.plannedStart')}<input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.plannedStart} onChange={(e) => setForm((p) => ({ ...p, plannedStart: e.target.value }))} required /></label>
      <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">{t('m5.batches.supervisor')}
        {canPickSupervisor ? (
          usersQuery.isLoading ? <span className="text-xs text-slate-500">{t('common.loading')}</span> :
          usersQuery.isError ? <span className="text-xs text-red-600">{t('m5.batches.supervisorLoadError')}</span> :
          supervisors.length === 0 ? <span className="text-xs text-amber-700">{t('m5.batches.noSupervisors')}</span> :
          <select aria-label={t('m5.batches.supervisor')} className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.supervisorId} onChange={(e) => setForm((p) => ({ ...p, supervisorId: e.target.value }))} required>
            <option value="">{t('m5.batches.selectSupervisor')}</option>
            {supervisors.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.email ?? s.phone})</option>)}
          </select>
        ) : (
          <span className="min-h-tap rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">{t('m5.batches.selfSupervisor', { name: user?.name ?? 'Supervisor' })}</span>
        )}
      </label>
    </div><div className="mt-4 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setCreating(false)} disabled={createMutation.isPending}>{t('common.cancel')}</Button><Button type="submit" disabled={createMutation.isPending}>{createMutation.isPending ? t('common.loading') : t('common.save')}</Button></div></form> : null}
    {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : items.length === 0 ? <EmptyState title={t('m5.batches.empty')} message={t('m5.batches.emptyBody')} /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m5.batches.no')}</th><th className="px-4 py-3">{t('m5.batches.order')}</th><th className="px-4 py-3">{t('m5.batches.product')}</th><th className="px-4 py-3">{t('m5.batches.plannedQty')}</th><th className="px-4 py-3">{t('m5.batches.plannedStart')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th></tr></thead><tbody>{items.map((b) => <tr key={b.id} className="border-t border-slate-100"><td className="px-4 py-3 font-medium"><Link className="text-brand-700 hover:underline" to={`/batches/${b.id}`}>{b.batchNo}</Link></td><td className="px-4 py-3">{b.orderNo}{b.sku ? <span className="block text-xs text-slate-500">{b.sku}</span> : null}</td><td className="px-4 py-3">{b.productName}</td><td className="px-4 py-3">{b.plannedQty}</td><td className="px-4 py-3">{b.plannedStart}</td><td className="px-4 py-3"><StatusBadge status={b.status} /></td></tr>)}</tbody></table></div>}
  </section>;
}
export default BatchesPage;
