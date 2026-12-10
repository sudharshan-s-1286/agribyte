/** Three MVP Reports page (M7). Role-filtered tabs + print-friendly layout. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getInventoryStatusReport, getProductionSummaryReport, getWagePaymentStatementReport } from '../../api/reports.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise, formatQty } from '../../lib/format.js';

/** Escape a CSV cell safely and neutralize spreadsheet formula injection (=, +, -, @). */
export function csvEscape(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function downloadCsv(filename, headers, rows) {
  const csv = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const { t } = useTranslation();
  const { role } = useAuth();
  const canInv = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'ACCOUNTANT'].includes(role);
  const canProd = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'INSPECTOR'].includes(role);
  const canWages = ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(role);

  const availableTabs = [
    ...(canInv ? ['inventory'] : []),
    ...(canProd ? ['production'] : []),
    ...(canWages ? ['wages'] : []),
  ];
  const [tab, setTab] = useState(availableTabs[0] ?? 'inventory');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const invQuery = useQuery({
    queryKey: ['reports', 'inventory', { lowStockOnly }],
    queryFn: () => getInventoryStatusReport(lowStockOnly ? { lowStock: 'true' } : {}),
    enabled: canInv && tab === 'inventory',
  });
  const prodQuery = useQuery({
    queryKey: ['reports', 'production'],
    queryFn: () => getProductionSummaryReport(),
    enabled: canProd && tab === 'production',
  });
  const wageQuery = useQuery({
    queryKey: ['reports', 'wages', { from, to }],
    queryFn: () => getWagePaymentStatementReport({ ...(from ? { from } : {}), ...(to ? { to } : {}) }),
    enabled: canWages && tab === 'wages',
  });

  function exportActiveCsv() {
    if (tab === 'inventory' && invQuery.data?.items) {
      downloadCsv(
        'inventory-status.csv',
        ['Code', 'Name', 'Unit', 'On Hand', 'Reserved', 'Available', 'Reorder Level', 'Low Stock'],
        invQuery.data.items.map((m) => [m.code, m.name, m.unit, m.onHand, m.reserved, m.available, m.reorderLevel, m.lowStock ? 'YES' : 'NO']),
      );
    } else if (tab === 'production' && prodQuery.data?.items) {
      downloadCsv(
        'production-summary.csv',
        ['Batch No', 'Product', 'Planned Qty', 'Verified Qty', 'Progress %', 'Accepted Qty', 'Rejected Qty', 'Status'],
        prodQuery.data.items.map((b) => [b.batchNo, b.productName, b.plannedQty, b.verifiedQty, b.progressPct, b.acceptedQty, b.rejectedQty, b.status]),
      );
    } else if (tab === 'wages' && wageQuery.data?.items) {
      downloadCsv(
        'wage-payment-statement.csv',
        ['Artisan No', 'Artisan Name', 'Qty', 'Pending (INR)', 'Paid (INR)', 'Total (INR)'],
        wageQuery.data.items.map((r) => [r.artisanNo, r.artisanName, r.totalQty, (r.pendingPaise / 100).toFixed(2), (r.paidPaise / 100).toFixed(2), (r.totalPaise / 100).toFixed(2)]),
      );
    }
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5">
      <PageHeader
        title={t('m7.reports.title')}
        subtitle={t('m7.reports.subtitle')}
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={exportActiveCsv}>{t('m7.reports.exportCsv')}</Button>
            <Button variant="secondary" onClick={() => window.print()}>{t('m7.reports.print')}</Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-slate-200">
        {availableTabs.map((key) => (
          <button
            key={key}
            type="button"
            className={['min-h-tap px-4 py-2 text-sm font-semibold', tab === key ? 'border-b-2 border-brand-600 text-brand-700' : 'text-slate-500'].join(' ')}
            onClick={() => setTab(key)}
          >
            {t(`m7.reports.tabs.${key}`)}
          </button>
        ))}
      </div>

      {tab === 'inventory' && canInv ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <label className="inline-flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={lowStockOnly} onChange={(e) => setLowStockOnly(e.target.checked)} />
            {t('m2.materials.lowStock')}
          </label>
          {invQuery.isLoading ? <LoadingState /> : invQuery.isError ? <ErrorState message={apiErrorMessage(invQuery.error)} onRetry={() => invQuery.refetch()} /> : (invQuery.data?.items ?? []).length === 0 ? <EmptyState title={t('m7.reports.empty')} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">{t('m2.fields.code')}</th>
                    <th className="px-3 py-2">{t('m2.fields.name')}</th>
                    <th className="px-3 py-2">{t('m2.materials.onHand')}</th>
                    <th className="px-3 py-2">{t('m2.materials.reserved')}</th>
                    <th className="px-3 py-2">{t('m2.materials.available')}</th>
                    <th className="px-3 py-2">{t('m2.materials.reorder')}</th>
                  </tr>
                </thead>
                <tbody>
                  {invQuery.data.items.map((m) => (
                    <tr key={m.id} className={m.lowStock ? 'border-t border-red-100 bg-red-50' : 'border-t border-slate-100'}>
                      <td className="px-3 py-2 font-medium">{m.code}</td>
                      <td className="px-3 py-2">{m.name}</td>
                      <td className="px-3 py-2">{formatQty(m.onHand)} {m.unit}</td>
                      <td className="px-3 py-2">{formatQty(m.reserved)} {m.unit}</td>
                      <td className="px-3 py-2 font-semibold">{formatQty(m.available)} {m.unit}</td>
                      <td className="px-3 py-2">{formatQty(m.reorderLevel)} {m.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'production' && canProd ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          {prodQuery.isLoading ? <LoadingState /> : prodQuery.isError ? <ErrorState message={apiErrorMessage(prodQuery.error)} onRetry={() => prodQuery.refetch()} /> : (prodQuery.data?.items ?? []).length === 0 ? <EmptyState title={t('m7.reports.empty')} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">{t('m5.batches.no')}</th>
                    <th className="px-3 py-2">{t('m5.batches.product')}</th>
                    <th className="px-3 py-2">{t('m5.batches.plannedQty')}</th>
                    <th className="px-3 py-2">{t('m5.batches.verified')}</th>
                    <th className="px-3 py-2">{t('m6.quality.acceptedQty')}</th>
                    <th className="px-3 py-2">{t('m6.quality.rejectedQty')}</th>
                    <th className="px-3 py-2">{t('m2.fields.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {prodQuery.data.items.map((b) => (
                    <tr key={b.id} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium">{b.batchNo}</td>
                      <td className="px-3 py-2">{b.productName}</td>
                      <td className="px-3 py-2">{b.plannedQty}</td>
                      <td className="px-3 py-2">{b.verifiedQty} ({b.progressPct}%)</td>
                      <td className="px-3 py-2">{b.acceptedQty}</td>
                      <td className="px-3 py-2">{b.rejectedQty}</td>
                      <td className="px-3 py-2"><StatusBadge status={b.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'wages' && canWages ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m6.wages.from')}
              <input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m6.wages.to')}
              <input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          {wageQuery.isLoading ? <LoadingState /> : wageQuery.isError ? <ErrorState message={apiErrorMessage(wageQuery.error)} onRetry={() => wageQuery.refetch()} /> : (wageQuery.data?.items ?? []).length === 0 ? <EmptyState title={t('m7.reports.empty')} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">{t('m5.batches.artisan')}</th>
                    <th className="px-3 py-2">{t('m5.batches.qty')}</th>
                    <th className="px-3 py-2">{t('m6.myWages.pendingTotal')}</th>
                    <th className="px-3 py-2">{t('m6.myWages.paidTotal')}</th>
                    <th className="px-3 py-2">{t('m6.wages.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {wageQuery.data.items.map((r) => (
                    <tr key={r.artisanId} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium">{r.artisanNo} — {r.artisanName}</td>
                      <td className="px-3 py-2">{r.totalQty}</td>
                      <td className="px-3 py-2">{formatPaise(r.pendingPaise)}</td>
                      <td className="px-3 py-2">{formatPaise(r.paidPaise)}</td>
                      <td className="px-3 py-2 font-semibold">{formatPaise(r.totalPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
export default ReportsPage;
