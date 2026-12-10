/** Purchase order detail + receipt (M4). Full receipt with Idempotency-Key. */
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams, Link } from 'react-router-dom';
import { getPurchaseOrder, receivePurchaseOrder, cancelPurchaseOrder } from '../../api/purchaseOrders.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise, formatQty } from '../../lib/format.js';

function newUuid() { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); }); }

export function PurchaseOrderDetailPage() {
  const { t } = useTranslation(); const { id } = useParams(); const { role } = useAuth(); const queryClient = useQueryClient();
  const [receiptKey] = useState(() => newUuid()); const [receiptOpen, setReceiptOpen] = useState(false); const [supplierInvoiceNo, setSupplierInvoiceNo] = useState(''); const [receiptNote, setReceiptNote] = useState(''); const [cancelReason, setCancelReason] = useState(''); const [formError, setFormError] = useState('');
  const canManage = ['ADMIN', 'MANAGER', 'STOREKEEPER'].includes(role);
  const canReceive = canManage; const canCancel = ['ADMIN', 'MANAGER'].includes(role);
  const query = useQuery({ queryKey: ['purchase-orders', id], queryFn: () => getPurchaseOrder(id) });
  const invalidate = async () => queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
  const receiveMutation = useMutation({
    mutationFn: () => receivePurchaseOrder(id, { ...(supplierInvoiceNo.trim() ? { supplierInvoiceNo: supplierInvoiceNo.trim() } : {}), ...(receiptNote.trim() ? { note: receiptNote.trim() } : {}) }, receiptKey),
    onSuccess: async (data) => { setReceiptOpen(false); setFormError(''); if (!data.meta?.replayed) await invalidate(); else await queryClient.invalidateQueries({ queryKey: ['purchase-orders', id] }); },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });
  const cancelMutation = useMutation({ mutationFn: () => cancelPurchaseOrder(id, cancelReason), onSuccess: async () => { setCancelReason(''); setFormError(''); await invalidate(); }, onError: (err) => setFormError(apiErrorMessage(err)) });

  if (query.isLoading) return <LoadingState />; if (query.isError) return <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />;
  const po = query.data; if (!po) return <EmptyState title={t('m4.po.notFound')} />;

  return <section className="mx-auto max-w-7xl"><PageHeader title={po.poNo} subtitle={t('m4.po.detail.subtitle', { supplier: po.supplierName, expected: po.expectedDate })} actions={<><Link to="/purchase-orders"><Button variant="secondary">{t('m3.back')}</Button></Link><StatusBadge status={po.status} /></>} />
    {formError ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</p> : null}
    <div className="mb-5 grid gap-5 lg:grid-cols-[1.5fr_1fr]"><div className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-semibold">{t('m4.po.detail.lines')}</h2><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">{t('m4.po.material')}</th><th>{t('m4.po.qtyOrdered')}</th><th>{t('m4.po.unitCost')}</th><th>{t('m4.po.lineTotal')}</th></tr></thead><tbody>{(po.lines ?? []).map((line) => <tr key={line.materialId} className="border-t border-slate-100"><td className="py-2">{line.code}{line.name ? <span className="block text-xs text-slate-500">{line.name}</span> : null}</td><td>{formatQty(line.qtyOrdered)}</td><td>{formatPaise(line.unitCostPaise)}</td><td>{formatPaise(line.lineTotalPaise)}</td></tr>)}</tbody></table></div></div><div className="rounded-xl border border-slate-200 bg-white p-4 text-sm space-y-2"><p className="text-xs uppercase text-slate-500">{t('m4.po.total')}</p><p className="mt-1 text-2xl font-bold">{formatPaise(po.totalPaise)}</p>{po.orderId ? <p className="text-xs text-slate-600"><Link className="text-brand-700 hover:underline" to={`/orders/${po.orderId}`}>{t('m4.po.detail.forOrder', { orderNo: po.orderNo ?? po.orderId })}</Link></p> : null}{po.supplierInvoiceNo ? <p className="text-xs text-slate-600">{t('m4.po.supplierInvoiceNo')}: {po.supplierInvoiceNo}</p> : null}{po.receivedAt ? <p className="text-xs text-slate-600">{t('m4.po.receivedAt')}: {new Date(po.receivedAt).toLocaleString()}</p> : null}{po.note ? <p className="text-xs text-slate-600">{t('m2.fields.notes')}: {po.note}</p> : null}</div></div>
    {canReceive && po.status === 'APPROVED' ? <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4"><Button onClick={() => setReceiptOpen(true)} disabled={receiveMutation.isPending}>{receiveMutation.isPending ? t('m4.po.receiving') : t('m4.po.receive')}</Button></div> : null}
    {canCancel && po.status === 'APPROVED' ? <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-semibold">{t('m4.po.cancelTitle')}</h2><label className="mt-3 flex max-w-xl flex-col gap-1 text-sm font-medium">{t('m4.po.cancelReason')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} /></label><Button className="mt-3" variant="danger" onClick={() => cancelMutation.mutate()} disabled={!cancelReason.trim() || cancelMutation.isPending}>{t('m4.po.cancel')}</Button></div> : null}
    <ConfirmDialog open={receiptOpen} title={t('m4.po.receiveTitle', { poNo: po.poNo })} message={t('m4.po.receiveBody', { poNo: po.poNo })} confirmLabel={t('m4.po.receiveLabel')} busy={receiveMutation.isPending} onConfirm={() => receiveMutation.mutate()} onCancel={() => setReceiptOpen(false)}><div className="mt-4 grid gap-3"><label className="flex flex-col gap-1 text-sm font-medium">{t('m4.po.supplierInvoiceNo')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={supplierInvoiceNo} onChange={(e) => setSupplierInvoiceNo(e.target.value)} /></label><label className="flex flex-col gap-1 text-sm font-medium">{t('m4.po.receiptNote')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={receiptNote} onChange={(e) => setReceiptNote(e.target.value)} /></label></div></ConfirmDialog>
  </section>;
}
export default PurchaseOrderDetailPage;
