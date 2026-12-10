/** Orders list; status filters + search + pagination; create permission. */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { listOrders } from '../../api/orders.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise } from '../../lib/format.js';

export const ORDER_STATUSES = ['DRAFT', 'CONFIRMED', 'AWAITING_MATERIALS', 'READY_FOR_PRODUCTION', 'IN_PRODUCTION', 'QUALITY_CHECK', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

export function OrdersPage() {
  const { t } = useTranslation();
  const { role } = useAuth(); const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1);
  const canCreate = ['ADMIN', 'MANAGER'].includes(role);
  const params = useMemo(() => ({ q: q || undefined, status: status || undefined, page, limit: 20, sort: '-createdAt' }), [q, status, page]);
  const query = useQuery({ queryKey: ['orders', params], queryFn: () => listOrders(params) });
  const items = query.data?.items ?? []; const meta = query.data?.meta ?? {};
  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m3.title')} subtitle={t('m3.subtitle')} actions={canCreate ? <Link to="/orders/new"><Button>{t('m3.create')}</Button></Link> : null} />
    <div className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_220px]"><input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" placeholder={t('m3.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label={t('m3.searchAria')} /><select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label={t('m3.statusAria')}><option value="">{t('m2.allStatuses')}</option>{ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
    {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : items.length === 0 ? <EmptyState title={t('m3.empty')} message={t('m3.emptyBody')} action={canCreate ? <Link to="/orders/new"><Button>{t('m3.create')}</Button></Link> : null} /> : <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m3.order')}</th><th className="px-4 py-3">{t('m3.customer')}</th><th className="px-4 py-3">{t('m3.lines')}</th><th className="px-4 py-3">{t('m3.total')}</th><th className="px-4 py-3">{t('m3.deadline')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th></tr></thead><tbody>{items.map((order) => <tr key={order.id} className="border-t border-slate-100"><td className="px-4 py-3 font-medium"><Link className="text-brand-700 underline" to={`/orders/${order.id}`}>{order.orderNo}</Link></td><td className="px-4 py-3">{order.customerName || order.customerNo}</td><td className="px-4 py-3">{(order.lines ?? []).length}</td><td className="px-4 py-3">{formatPaise(order.totalPaise)}</td><td className="px-4 py-3">{order.deadline}</td><td className="px-4 py-3"><StatusBadge status={order.status} /></td></tr>)}</tbody></table></div>
      <div className="grid gap-3 md:hidden">{items.map((order) => <Link key={order.id} to={`/orders/${order.id}`} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex justify-between gap-2"><p className="font-semibold">{order.orderNo}</p><StatusBadge status={order.status} /></div><p className="mt-1 text-sm text-slate-500">{order.customerName}</p><div className="mt-3 flex justify-between text-sm"><span>{formatPaise(order.totalPaise)}</span><span>{order.deadline}</span></div></Link>)}</div>
      <div className="mt-4 flex items-center justify-between text-sm text-slate-600"><span>{t('m3.count', { count: meta.total ?? items.length })}</span><div className="flex gap-2"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('m2.previous')}</Button><Button variant="secondary" disabled={!meta.total || page * (meta.limit ?? 20) >= meta.total} onClick={() => setPage((p) => p + 1)}>{t('m2.next')}</Button></div></div>
    </>}
  </section>;
}
export default OrdersPage;
