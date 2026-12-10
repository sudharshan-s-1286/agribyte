/** Role-filtered Dashboard page (M7). Live aggregated KPIs + activity feed. */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { getDashboardSummary, getDashboardActivity } from '../../api/dashboard.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { formatPaise } from '../../lib/format.js';

export function DashboardPage() {
  const { t } = useTranslation();
  const { role } = useAuth();
  const canSeeActivity = ['ADMIN', 'MANAGER'].includes(role);

  const summaryQuery = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: getDashboardSummary });
  const activityQuery = useQuery({ queryKey: ['dashboard', 'activity'], queryFn: getDashboardActivity, enabled: canSeeActivity });

  const s = summaryQuery.data;
  const activity = activityQuery.data ?? [];

  return (
    <section className="mx-auto max-w-7xl space-y-6">
      <PageHeader title={t('m7.dashboard.title')} subtitle={t('m7.dashboard.subtitle')} />

      {summaryQuery.isLoading ? <LoadingState /> : summaryQuery.isError ? <ErrorState message={apiErrorMessage(summaryQuery.error)} onRetry={() => summaryQuery.refetch()} /> : !s ? <EmptyState title={t('m7.dashboard.empty')} /> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {s.orders ? (
            <Link to="/orders" className="rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-400">
              <p className="text-xs uppercase text-slate-500">{t('m7.dashboard.orders')}</p>
              <p className="mt-1 text-2xl font-bold">{s.orders.total}</p>
              <p className="mt-1 text-xs text-slate-600">{t('m7.dashboard.ordersMeta', { pending: s.orders.pending, completed: s.orders.completed })}</p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-brand-600 transition-all" style={{ width: `${s.orders.total > 0 ? Math.round((s.orders.completed / s.orders.total) * 100) : 0}%` }} />
              </div>
            </Link>
          ) : null}
          {s.batches ? (
            <Link to="/batches" className="rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-400">
              <p className="text-xs uppercase text-slate-500">{t('m7.dashboard.activeBatches')}</p>
              <p className="mt-1 text-2xl font-bold">{s.batches.active}</p>
              <p className="mt-1 text-xs text-slate-600">{t('m7.dashboard.completionPct', { pct: s.productionCompletionPct ?? 0 })}</p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-green-600 transition-all" style={{ width: `${Math.min(100, s.productionCompletionPct ?? 0)}%` }} />
              </div>
            </Link>
          ) : null}
          {typeof s.lowStockCount === 'number' ? (
            <Link to="/inventory" className="rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-400">
              <p className="text-xs uppercase text-slate-500">{t('m7.dashboard.lowStock')}</p>
              <p className={`mt-1 text-2xl font-bold ${s.lowStockCount > 0 ? 'text-amber-700' : 'text-green-700'}`}>{s.lowStockCount}</p>
            </Link>
          ) : null}
          {s.defects ? (
            <Link to="/quality" className="rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-400">
              <p className="text-xs uppercase text-slate-500">{t('m7.dashboard.defects')}</p>
              <p className="mt-1 text-2xl font-bold">{s.defects.rejected}</p>
              <p className="mt-1 text-xs text-slate-600">{t('m7.dashboard.defectsMeta', { reworked: s.defects.reworked, scrapped: s.defects.scrapped })}</p>
            </Link>
          ) : null}
          {s.attendanceToday ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase text-slate-500">{t('m7.dashboard.attendanceToday')}</p>
              <p className="mt-1 text-2xl font-bold">{s.attendanceToday.present} / {s.attendanceToday.total}</p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-sky-600 transition-all" style={{ width: `${s.attendanceToday.total > 0 ? Math.min(100, Math.round((s.attendanceToday.present / s.attendanceToday.total) * 100)) : 0}%` }} />
              </div>
            </div>
          ) : null}
          {typeof s.pendingWagesPaise === 'number' ? (
            <Link to="/wages" className="rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-400">
              <p className="text-xs uppercase text-slate-500">{t('m7.dashboard.pendingWages')}</p>
              <p className="mt-1 text-2xl font-bold">{formatPaise(s.pendingWagesPaise)}</p>
            </Link>
          ) : null}
        </div>
      )}

      {canSeeActivity ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 font-semibold">{t('m7.dashboard.activityTitle')}</h2>
          {activityQuery.isLoading ? <LoadingState /> : activity.length === 0 ? <EmptyState title={t('m7.dashboard.activityEmpty')} /> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {activity.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><span className="font-medium">{a.action}</span> · {a.summary}</span>
                  <span className="text-xs text-slate-500">{a.actorRole ?? 'SYSTEM'} · {new Date(a.at).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
export default DashboardPage;
