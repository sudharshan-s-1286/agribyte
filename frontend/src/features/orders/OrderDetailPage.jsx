/** Order detail. Overview + Materials tab. Check read-only; explicit Confirm. */
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { cancelOrder, checkMaterials, confirmOrder, getOrder } from '../../api/orders.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { AiRecommendationPanel } from '../../components/AiRecommendationPanel.jsx';
import { Button } from '../../components/Button.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise, formatQty } from '../../lib/format.js';

function newUuid() { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); }); }

export function OrderDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams(); const { role } = useAuth(); const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('overview'); const [materialsResult, setMaterialsResult] = useState(null); const [confirmOpen, setConfirmOpen] = useState(false); const [cancelReason, setCancelReason] = useState(''); const [formError, setFormError] = useState('');
  const confirmKeyRef = useRef(newUuid());
  const canManage = ['ADMIN', 'MANAGER'].includes(role); const canCheck = canManage || role === 'STOREKEEPER';
  const query = useQuery({ queryKey: ['orders', id], queryFn: () => getOrder(id) });
  const invalidate = async () => { await queryClient.invalidateQueries({ queryKey: ['orders'] }); await queryClient.invalidateQueries({ queryKey: ['materials'] }); };
  const checkMutation = useMutation({ mutationFn: () => checkMaterials(id), onSuccess: (data) => { setMaterialsResult(data); setFormError(''); }, onError: (err) => setFormError(apiErrorMessage(err)) }); // read-only server check; no stock invalidation / mutation
  const confirmMutation = useMutation({ mutationFn: () => confirmOrder(id, confirmKeyRef.current), onSuccess: async (data) => { setConfirmOpen(false); setMaterialsResult(null); setFormError(''); queryClient.setQueryData(['orders', id], data.order ?? data); await queryClient.invalidateQueries({ queryKey: ['orders'], refetchType: 'inactive' }); await queryClient.invalidateQueries({ queryKey: ['materials'] }); }, onError: (err) => setFormError(apiErrorMessage(err)) });
  const cancelMutation = useMutation({ mutationFn: () => cancelOrder(id, cancelReason), onSuccess: async () => { setCancelReason(''); setFormError(''); await invalidate(); }, onError: (err) => setFormError(apiErrorMessage(err)) });

  if (query.isLoading) return <LoadingState />; if (query.isError) return <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />;
  const order = query.data; if (!order) return <EmptyState title={t('m3.detail.notFound')} />;
  const materialPlan = materialsResult?.plan ?? order.materialPlan ?? []; const planToShow = activeTab === 'materials' ? materialPlan : [];
  const checkSummary = materialsResult?.summary;
  const canConfirm = canManage && order.status === 'DRAFT'; const canCancel = canManage && !['IN_PRODUCTION', 'QUALITY_CHECK', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'].includes(order.status);
  const checkResult = materialsResult; void checkResult;

  return <section className="mx-auto max-w-7xl"><PageHeader title={order.orderNo} subtitle={t('m3.detail.subtitle', { customer: order.customerName || order.customerNo, orderDate: order.orderDate, deadline: order.deadline })} actions={<><Link to="/orders"><Button variant="secondary">{t('m3.back')}</Button></Link><StatusBadge status={order.status} /></>} />
    {formError ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</p> : null}
    <div className="mb-5 flex gap-2 border-b border-slate-200"><button type="button" className={['min-h-tap px-4 py-2 text-sm font-semibold', activeTab === 'overview' ? 'border-b-2 border-brand-600 text-brand-700' : 'text-slate-500'].join(' ')} onClick={() => setActiveTab('overview')}>{t('m3.detail.overview')}</button><button type="button" className={['min-h-tap px-4 py-2 text-sm font-semibold', activeTab === 'materials' ? 'border-b-2 border-brand-600 text-brand-700' : 'text-slate-500'].join(' ')} onClick={() => setActiveTab('materials')}>{t('m3.detail.materials')}</button></div>

    {activeTab === 'overview' ? <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]"><div className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-semibold">{t('m3.detail.orderLines')}</h2><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">{t('m3.form.product')}</th><th>{t('m2.fields.sku')}</th><th>{t('m3.form.qty')}</th><th>{t('m3.detail.unitPrice')}</th><th>{t('m3.detail.lineTotal')}</th></tr></thead><tbody>{(order.lines ?? []).map((line) => <tr key={line.lineNo} className="border-t border-slate-100"><td className="py-2">{line.productName}</td><td>{line.sku}</td><td>{formatQty(line.qty)}</td><td>{formatPaise(line.unitPricePaise)}</td><td>{formatPaise(Number(line.qty) * Number(line.unitPricePaise))}</td></tr>)}</tbody></table></div></div><div className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><p className="text-xs uppercase text-slate-500">{t('m3.detail.total')}</p><p className="mt-1 text-2xl font-bold">{formatPaise(order.totalPaise)}</p><p className="mt-4 text-xs uppercase text-slate-500">{t('m3.detail.statusHistory')}</p><ul className="mt-2 space-y-1">{(order.statusHistory ?? []).slice(-8).map((h, index) => <li key={index} className="text-slate-600">{h.from} → {h.to}</li>)}</ul></div></div> : null}

    {activeTab === 'materials' ? <div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"><div><p className="text-sm font-medium">{t('m3.detail.readOnly')}</p><p className="text-xs text-slate-500">{t('m3.detail.readOnlyBody')}</p></div><div className="flex flex-wrap gap-2">{canCheck && order.status === 'DRAFT' ? <Button variant="secondary" onClick={() => checkMutation.mutate()} disabled={checkMutation.isPending}>{checkMutation.isPending ? t('m3.detail.checking') : t('m3.detail.check')}</Button> : null}{canConfirm ? <Button onClick={() => setConfirmOpen(true)} disabled={confirmMutation.isPending}>{t('m3.detail.confirm')}</Button> : null}</div></div>
      {checkSummary ? <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">{t('m3.detail.summary', { shortageCount: checkSummary.shortageCount, canReserve: checkSummary.canReserveAll ? t('m3.yes') : t('m3.no') })}</div> : null}
      {(materialsResult ? (materialsResult.plan ?? []) : order.materialPlan ?? []).length === 0 ? <EmptyState title={t('m3.detail.noPlan')} message={order.status === 'DRAFT' ? t('m3.detail.noPlanDraft') : t('m3.detail.noPlanSaved')} /> : <MaterialsTable plan={materialsResult ? (materialsResult.plan ?? []) : (order.materialPlan ?? [])} />}
      {/* `planToShow` kept for test/identity; actual table uses check result or saved plan. */}{void planToShow}
      {order.status !== 'DRAFT' ? <p className="text-sm text-slate-500">{t('m3.detail.planNote')}</p> : null}
      {canCheck && order.status !== 'DRAFT' && (order.materialPlan ?? []).length > 0 ? <AiRecommendationPanel orderId={order.id} /> : null}
    </div> : null}

    {canCancel ? <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-semibold">{t('m3.detail.cancelTitle')}</h2><label className="mt-3 flex max-w-xl flex-col gap-1 text-sm font-medium">{t('m3.detail.reason')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} /></label><Button className="mt-3" variant="danger" onClick={() => cancelMutation.mutate()} disabled={!cancelReason.trim() || cancelMutation.isPending}>{order.status === 'DRAFT' ? t('m3.detail.cancelDraft') : t('m3.detail.cancelOrder')}</Button></div> : null}

    <ConfirmDialog open={confirmOpen} title={t('m3.detail.confirmTitle', { orderNo: order.orderNo })} message={t('m3.detail.confirmBody', { orderNo: order.orderNo, qty: formatQty((order.lines ?? []).reduce((sum, l) => sum + Number(l.qty ?? 0), 0)) })} confirmLabel={t('m3.detail.confirmLabel')} busy={confirmMutation.isPending} onConfirm={() => confirmMutation.mutate()} onCancel={() => setConfirmOpen(false)} />
  </section>;
}

function MaterialsTable({ plan }) {
  const { t } = useTranslation();
  return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m3.detail.material')}</th><th className="px-4 py-3">{t('m3.detail.required')}</th><th className="px-4 py-3">{t('m3.detail.available')}</th><th className="px-4 py-3">{t('m3.detail.shortage')}</th><th className="px-4 py-3">{t('m3.detail.recommended')}</th><th className="px-4 py-3">{t('m3.detail.projectedAfter')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th></tr></thead><tbody>{plan.map((m) => { const available = Number(m.available ?? m.availableAtCheck ?? 0); const itemShortage = Number(m.shortage ?? 0); const required = Number(m.requiredQty ?? 0); const projectedAfter = m.projectedAfter ?? (available - required); return <tr key={String(m.materialId)} className={itemShortage > 0 ? 'border-t border-red-100 bg-red-50' : 'border-t border-slate-100'}><td className="px-4 py-3 font-medium">{m.code ?? m.materialId}{m.name ? <span className="block text-xs text-slate-500">{m.name}</span> : null}</td><td className="px-4 py-3">{formatQty(required)} {m.unit}</td><td className="px-4 py-3">{formatQty(available)} {m.unit}</td><td className={itemShortage > 0 ? 'px-4 py-3 font-semibold text-red-700' : 'px-4 py-3'}>{formatQty(itemShortage)} {m.unit}</td><td className="px-4 py-3">{formatQty(m.recommendedQty ?? 0)} {m.unit}</td><td className="px-4 py-3">{formatQty(projectedAfter)} {m.unit}</td><td className="px-4 py-3"><StatusBadge status={m.status ?? 'OK'} /></td></tr>; })}</tbody></table></div>;
}
export default OrderDetailPage;
