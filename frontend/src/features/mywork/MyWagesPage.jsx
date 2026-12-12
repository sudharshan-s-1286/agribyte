/** Artisan My Wages page (M6) — read-only, self-scoped via /api/me/wages and /api/me/payments. */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { getMyWages, getMyPayments } from '../../api/me.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise } from '../../lib/format.js';

export function MyWagesPage() {
  const { t } = useTranslation();
  const { role, user } = useAuth();
  const isArtisan = role === 'ARTISAN';

  const wagesQuery = useQuery({ queryKey: ['me', 'wages'], queryFn: () => getMyWages({ limit: 100 }), enabled: isArtisan });
  const paymentsQuery = useQuery({ queryKey: ['me', 'payments'], queryFn: () => getMyPayments({ limit: 100 }), enabled: isArtisan });

  if (!isArtisan) {
    return (
      <section className="mx-auto max-w-7xl">
        <PageHeader title={t('m6.myWages.title')} subtitle={t('m5.myWork.artisanOnly')} actions={<Link to="/dashboard"><Button variant="secondary">{t('m3.back')}</Button></Link>} />
      </section>
    );
  }

  const wages = wagesQuery.data?.items ?? [];
  const payments = paymentsQuery.data?.items ?? [];
  const pendingPaise = wages.filter((w) => w.status === 'PENDING').reduce((s, w) => s + Number(w.amountPaise), 0);
  const paidPaise = wages.filter((w) => w.status === 'PAID').reduce((s, w) => s + Number(w.amountPaise), 0);

  return (
    <section className="mx-auto max-w-7xl space-y-5">
      <PageHeader title={t('m6.myWages.title')} subtitle={t('m6.myWages.subtitle', { name: user?.name ?? 'Artisan' })} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-500">{t('m6.myWages.pendingTotal')}</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{formatPaise(pendingPaise)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-500">{t('m6.myWages.paidTotal')}</p>
          <p className="mt-1 text-2xl font-bold text-green-700">{formatPaise(paidPaise)}</p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 font-semibold">{t('m6.wages.entriesTitle')}</h2>
        {wagesQuery.isLoading ? <LoadingState /> : wagesQuery.isError ? <ErrorState message={apiErrorMessage(wagesQuery.error)} onRetry={() => wagesQuery.refetch()} /> : wages.length === 0 ? <EmptyState title={t('m6.myWages.empty')} /> : (
          <div className="space-y-3">
            {wages.map((w) => (
              <article key={w.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{w.wageNo} · {w.taskCode}</span>
                  <StatusBadge status={w.status} />
                </div>
                <p className="mt-1 text-slate-700">
                  {w.qty} × {formatPaise(w.ratePaise)} = <span className="font-semibold">{formatPaise(w.amountPaise)}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {t('m6.wages.held')}: {w.calc?.heldQty ?? 0} · {t('m6.wages.scrapped')}: {w.calc?.scrappedQty ?? 0}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 font-semibold">{t('m6.payments.registerTitle')}</h2>
        {paymentsQuery.isLoading ? <LoadingState /> : payments.length === 0 ? <EmptyState title={t('m6.payments.empty')} /> : (
          <div className="space-y-2">
            {payments.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
                <div>
                  <p className="font-semibold">{p.paymentNo} · {p.method}</p>
                  <p className="text-xs text-slate-500">{p.referenceNo || '—'}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold">{formatPaise(p.totalPaise)}</p>
                  <StatusBadge status={p.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
export default MyWagesPage;
