/** Customer detail (read-only); order history shown from M3 orders if loaded separately. */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { getCustomer } from '../../api/customers.js';
import { listOrders } from '../../api/orders.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';

export function CustomerDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const customerQuery = useQuery({ queryKey: ['customers', 'detail', id], queryFn: () => getCustomer(id) });
  const ordersQuery = useQuery({ queryKey: ['orders', 'customer', id], queryFn: () => listOrders({ q: customerQuery.data?.customerNo ?? customerQuery.data?.name ?? '', limit: 20 }), enabled: Boolean(customerQuery.data) });
  if (customerQuery.isLoading) return <LoadingState />; if (customerQuery.isError) return <ErrorState message={apiErrorMessage(customerQuery.error)} onRetry={() => customerQuery.refetch()} />;
  const c = customerQuery.data ?? {};
  return <section className="mx-auto max-w-4xl"><PageHeader title={c.name ?? t('m2.customers.detailTitle')} subtitle={c.customerNo} actions={<Link to="/customers"><Button variant="secondary">{t('m2.back')}</Button></Link>} /><div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 text-sm"><div><p className="text-xs uppercase text-slate-500">{t('m2.fields.phone')}</p><p className="font-medium">{c.phone}</p></div><div><p className="text-xs uppercase text-slate-500">{t('m2.fields.email')}</p><p>{c.email || t('m2.dash')}</p></div><div><p className="text-xs uppercase text-slate-500">{t('m2.fields.address')}</p><p>{[c.address?.line1, c.address?.village, c.address?.district, c.address?.state, c.address?.pincode].filter(Boolean).join(', ') || t('m2.dash')}</p></div><div><p className="text-xs uppercase text-slate-500">{t('m2.fields.status')}</p><p>{c.status}</p></div></div><h2 className="mt-6 mb-3 text-lg font-semibold">{t('m2.customers.orderHistory')}</h2>{ordersQuery.isLoading ? <LoadingState /> : (ordersQuery.data?.items ?? []).length === 0 ? <EmptyState title={t('m2.customers.noOrders')} message={t('m2.customers.noOrdersBody')} /> : <ul className="rounded-xl border border-slate-200 bg-white">{ordersQuery.data.items.map((order) => <li key={order.id} className="flex justify-between border-b border-slate-100 px-4 py-3 last:border-0"><Link className="text-brand-700 underline" to={`/orders/${order.id}`}>{order.orderNo}</Link><span>{order.status}</span></li>)}</ul>}</section>;
}
export default CustomerDetailPage;
