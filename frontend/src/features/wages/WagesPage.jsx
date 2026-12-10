/** Wages & Payments page (M6). Segregation of duties: only ACCOUNTANT runs wages or records payments. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { listWageRates, createWageRate, previewWages, runWages, listWages } from '../../api/wages.js';
import { listPayments, createPayment, reconcilePayment } from '../../api/payments.js';
import { listArtisans } from '../../api/artisans.js';
import { listProducts } from '../../api/products.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise, formatQty } from '../../lib/format.js';

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}
function newUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function WagesPage() {
  const { t } = useTranslation();
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const canRunWages = role === 'ACCOUNTANT';
  const canPay = role === 'ACCOUNTANT';
  const canCreateRate = ['ACCOUNTANT', 'ADMIN'].includes(role);
  const canReconcile = ['ACCOUNTANT', 'ADMIN'].includes(role);

  const [from, setFrom] = useState(todayKey());
  const [to, setTo] = useState(todayKey());
  const [artisanFilter, setArtisanFilter] = useState('');
  const [confirmRunOpen, setConfirmRunOpen] = useState(false);
  const [runResult, setRunResult] = useState(null);
  const [formError, setFormError] = useState('');

  // Rate form
  const [rateForm, setRateForm] = useState({ productId: '', taskCode: 'WEAVING', ratePaise: 5500, effectiveFromKey: todayKey() });

  // Payment form (Layer 1: stable UUID per open payment form, disabled while submitting)
  const [payOpen, setPayOpen] = useState(false);
  const [payKey, setPayKey] = useState(() => newUuid());
  const [payForm, setPayForm] = useState({ artisanId: '', wageEntryIds: [], method: 'CASH', referenceNo: '', note: '' });

  const artisansQuery = useQuery({ queryKey: ['artisans', 'wages'], queryFn: () => listArtisans({ limit: 100 }) });
  const productsQuery = useQuery({ queryKey: ['products', 'wages'], queryFn: () => listProducts({ limit: 100 }), enabled: canCreateRate });
  const ratesQuery = useQuery({ queryKey: ['wage-rates'], queryFn: () => listWageRates({ limit: 50 }) });
  const previewQuery = useQuery({
    queryKey: ['wages', 'preview', { from, to, artisanId: artisanFilter || undefined }],
    queryFn: () => previewWages({ from, to, ...(artisanFilter ? { artisanId: artisanFilter } : {}) }),
    enabled: Boolean(from && to),
  });
  const wagesQuery = useQuery({
    queryKey: ['wages', 'list'],
    queryFn: () => listWages({ limit: 100 }),
  });
  const paymentsQuery = useQuery({
    queryKey: ['payments', 'list'],
    queryFn: () => listPayments({ limit: 50 }),
    enabled: ['ACCOUNTANT', 'MANAGER', 'ADMIN'].includes(role),
  });

  const artisans = artisansQuery.data?.items ?? [];
  const products = productsQuery.data?.items ?? [];
  const rates = ratesQuery.data?.items ?? [];
  const preview = previewQuery.data ?? { lines: [], totalPaise: 0 };
  const wageEntries = wagesQuery.data?.items ?? [];
  const payments = paymentsQuery.data?.items ?? [];

  const rateMutation = useMutation({
    mutationFn: () => createWageRate({ ...rateForm, ratePaise: Number(rateForm.ratePaise) }),
    onSuccess: async () => {
      setFormError('');
      await queryClient.invalidateQueries({ queryKey: ['wage-rates'] });
      await queryClient.invalidateQueries({ queryKey: ['wages', 'preview'] });
    },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });

  const runMutation = useMutation({
    mutationFn: () => runWages({ from, to, ...(artisanFilter ? { artisanIds: [artisanFilter] } : {}) }),
    onSuccess: async (data) => {
      setConfirmRunOpen(false);
      setRunResult(data);
      setFormError('');
      await queryClient.invalidateQueries({ queryKey: ['wages'] });
    },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });

  function openPaymentForm(artisanId) {
    const pendingForArtisan = wageEntries.filter((w) => String(w.artisanId) === String(artisanId) && w.status === 'PENDING');
    setPayKey(newUuid()); // New key only for a genuinely new payment form
    setPayForm({
      artisanId,
      wageEntryIds: pendingForArtisan.map((w) => w.id),
      method: 'CASH',
      referenceNo: '',
      note: '',
    });
    setPayOpen(true);
    setFormError('');
  }

  const payMutation = useMutation({
    mutationFn: () =>
      createPayment(
        {
          artisanId: payForm.artisanId,
          wageEntryIds: payForm.wageEntryIds,
          method: payForm.method,
          ...(payForm.referenceNo.trim() ? { referenceNo: payForm.referenceNo.trim() } : {}),
          ...(payForm.note.trim() ? { note: payForm.note.trim() } : {}),
        },
        payKey, // Layer 1: reuse exact same key on retry
      ),
    onSuccess: async () => {
      setPayOpen(false);
      setFormError('');
      await queryClient.invalidateQueries({ queryKey: ['wages'] });
      await queryClient.invalidateQueries({ queryKey: ['payments'] });
    },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });

  const reconcileMutation = useMutation({
    mutationFn: (id) => reconcilePayment(id),
    onSuccess: async () => {
      setFormError('');
      await queryClient.invalidateQueries({ queryKey: ['wages'] });
      await queryClient.invalidateQueries({ queryKey: ['payments'] });
    },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });

  const pendingArtisanIds = [...new Set(wageEntries.filter((w) => w.status === 'PENDING').map((w) => String(w.artisanId)))];

  return (
    <section className="mx-auto max-w-7xl space-y-6">
      <PageHeader title={t('m6.wages.title')} subtitle={t('m6.wages.subtitle')} />

      {formError ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</p> : null}
      {runResult ? (
        <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
          {t('m6.wages.runSuccess', { created: runResult.created, skipped: runResult.skipped, total: formatPaise(runResult.totalPaise) })}
        </p>
      ) : null}

      {/* Wage Preview + Run */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m6.wages.from')}
              <input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m6.wages.to')}
              <input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m5.batches.artisan')}
              <select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={artisanFilter} onChange={(e) => setArtisanFilter(e.target.value)}>
                <option value="">{t('m6.wages.allArtisans')}</option>
                {artisans.map((a) => <option key={a.id} value={a.id}>{a.artisanNo} — {a.name}</option>)}
              </select>
            </label>
          </div>
          {canRunWages ? (
            <Button onClick={() => setConfirmRunOpen(true)} disabled={preview.lines.length === 0 || runMutation.isPending}>
              {t('m6.wages.generate')}
            </Button>
          ) : null}
        </div>

        {previewQuery.isLoading ? <LoadingState /> : previewQuery.isError ? <ErrorState message={apiErrorMessage(previewQuery.error)} onRetry={() => previewQuery.refetch()} /> : preview.lines.length === 0 ? <EmptyState title={t('m6.wages.previewEmpty')} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">{t('m5.batches.artisan')}</th>
                  <th className="px-3 py-2">{t('m5.batches.task')}</th>
                  <th className="px-3 py-2">{t('m5.batches.verified')}</th>
                  <th className="px-3 py-2">{t('m6.wages.held')}</th>
                  <th className="px-3 py-2">{t('m6.wages.scrapped')}</th>
                  <th className="px-3 py-2">{t('m6.wages.prevGenerated')}</th>
                  <th className="px-3 py-2">{t('m6.wages.payable')}</th>
                  <th className="px-3 py-2">{t('m6.wages.rate')}</th>
                  <th className="px-3 py-2">{t('m6.wages.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.map((l) => (
                  <tr key={l.productionEntryId} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-medium">{l.artisanName}</td>
                    <td className="px-3 py-2">{l.taskCode}</td>
                    <td className="px-3 py-2">{formatQty(l.verifiedQty)}</td>
                    <td className="px-3 py-2 text-amber-700">{l.heldQty > 0 ? t('m6.wages.heldForRework', { count: l.heldQty }) : 0}</td>
                    <td className="px-3 py-2">{l.scrappedQty}</td>
                    <td className="px-3 py-2">{l.previouslyGeneratedQty}</td>
                    <td className="px-3 py-2 font-semibold">{l.payableQty}</td>
                    <td className="px-3 py-2">{formatPaise(l.ratePaise)}</td>
                    <td className="px-3 py-2 font-semibold">{formatPaise(l.amountPaise)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 font-bold">
                  <td colSpan={8} className="px-3 py-2 text-right">{t('m6.wages.total')}</td>
                  <td className="px-3 py-2">{formatPaise(preview.totalPaise)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Wage Entries + Pay Action */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t('m6.wages.entriesTitle')}</h2>
          {canPay && pendingArtisanIds.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {pendingArtisanIds.map((artId) => {
                const art = artisans.find((a) => String(a.id) === artId);
                return (
                  <Button key={artId} size="sm" variant="secondary" onClick={() => openPaymentForm(artId)}>
                    {t('m6.payments.payArtisan', { name: art?.name ?? artId })}
                  </Button>
                );
              })}
            </div>
          ) : null}
        </div>
        {wagesQuery.isLoading ? <LoadingState /> : wageEntries.length === 0 ? <EmptyState title={t('m6.wages.entriesEmpty')} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">{t('m6.wages.wageNo')}</th>
                  <th className="px-3 py-2">{t('m5.batches.artisan')}</th>
                  <th className="px-3 py-2">{t('m5.batches.task')}</th>
                  <th className="px-3 py-2">{t('m5.batches.qty')}</th>
                  <th className="px-3 py-2">{t('m6.wages.rate')}</th>
                  <th className="px-3 py-2">{t('m6.wages.amount')}</th>
                  <th className="px-3 py-2">{t('m2.fields.status')}</th>
                </tr>
              </thead>
              <tbody>
                {wageEntries.map((w) => (
                  <tr key={w.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-medium">{w.wageNo}</td>
                    <td className="px-3 py-2">{w.artisanName}</td>
                    <td className="px-3 py-2">{w.taskCode}</td>
                    <td className="px-3 py-2">{w.qty}</td>
                    <td className="px-3 py-2">{formatPaise(w.ratePaise)}</td>
                    <td className="px-3 py-2">{formatPaise(w.amountPaise)}</td>
                    <td className="px-3 py-2"><StatusBadge status={w.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Payment Modal */}
      {payOpen && canPay ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!payMutation.isPending) payMutation.mutate();
          }}
          className="rounded-xl border border-brand-300 bg-white p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{t('m6.payments.recordTitle')}</h2>
            <Button type="button" variant="secondary" size="sm" onClick={() => setPayOpen(false)}>{t('common.cancel')}</Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m6.payments.method')}
              <select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={payForm.method} onChange={(e) => setPayForm((p) => ({ ...p, method: e.target.value }))}>
                <option value="CASH">CASH</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">BANK_TRANSFER</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m6.payments.referenceNo')}
              <input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={payForm.referenceNo} onChange={(e) => setPayForm((p) => ({ ...p, referenceNo: e.target.value }))} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m2.fields.notes')}
              <input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={payForm.note} onChange={(e) => setPayForm((p) => ({ ...p, note: e.target.value }))} />
            </label>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={payMutation.isPending || payForm.wageEntryIds.length === 0}>
              {payMutation.isPending ? t('common.working') : t('m6.payments.submit')}
            </Button>
          </div>
        </form>
      ) : null}

      {/* Payment Register */}
      {['ACCOUNTANT', 'MANAGER', 'ADMIN'].includes(role) ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h2 className="font-semibold">{t('m6.payments.registerTitle')}</h2>
          {paymentsQuery.isLoading ? <LoadingState /> : payments.length === 0 ? <EmptyState title={t('m6.payments.empty')} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">{t('m6.payments.no')}</th>
                    <th className="px-3 py-2">{t('m5.batches.artisan')}</th>
                    <th className="px-3 py-2">{t('m6.payments.method')}</th>
                    <th className="px-3 py-2">{t('m6.payments.referenceNo')}</th>
                    <th className="px-3 py-2">{t('m6.wages.amount')}</th>
                    <th className="px-3 py-2">{t('m2.fields.status')}</th>
                    {canReconcile ? <th className="px-3 py-2">{t('m2.actions')}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium">{p.paymentNo}</td>
                      <td className="px-3 py-2">{p.artisanName}</td>
                      <td className="px-3 py-2">{p.method}</td>
                      <td className="px-3 py-2">{p.referenceNo || '—'}</td>
                      <td className="px-3 py-2">{formatPaise(p.totalPaise)}</td>
                      <td className="px-3 py-2"><StatusBadge status={p.status} /></td>
                      {canReconcile ? (
                        <td className="px-3 py-2">
                          {p.status === 'INITIATED' ? (
                            <Button size="sm" variant="secondary" onClick={() => reconcileMutation.mutate(p.id)} disabled={reconcileMutation.isPending}>
                              {t('m6.payments.reconcile')}
                            </Button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* Wage Rates */}
      {canCreateRate ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h2 className="font-semibold">{t('m6.wages.ratesTitle')}</h2>
          <form onSubmit={(e) => { e.preventDefault(); rateMutation.mutate(); }} className="grid gap-2 sm:grid-cols-[1.5fr_1fr_1fr_1fr_auto]">
            <select aria-label={t('m5.batches.product')} className="min-h-tap rounded-lg border border-slate-300 px-3 py-2 text-sm" value={rateForm.productId} onChange={(e) => setRateForm((p) => ({ ...p, productId: e.target.value }))} required>
              <option value="">{t('m3.form.selectProduct')}</option>
              {products.map((pr) => <option key={pr.id} value={pr.id}>{pr.sku} — {pr.name}</option>)}
            </select>
            <input aria-label={t('m5.batches.task')} className="min-h-tap rounded-lg border border-slate-300 px-3 py-2 text-sm" value={rateForm.taskCode} onChange={(e) => setRateForm((p) => ({ ...p, taskCode: e.target.value }))} required />
            <input aria-label={t('m6.wages.ratePaise')} type="number" min="0" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2 text-sm" value={rateForm.ratePaise} onChange={(e) => setRateForm((p) => ({ ...p, ratePaise: Number(e.target.value) }))} required />
            <input aria-label={t('m6.wages.effectiveFrom')} type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2 text-sm" value={rateForm.effectiveFromKey} onChange={(e) => setRateForm((p) => ({ ...p, effectiveFromKey: e.target.value }))} required />
            <Button type="submit" disabled={rateMutation.isPending}>{t('common.save')}</Button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">{t('m5.batches.task')}</th>
                  <th className="px-3 py-2">{t('m6.wages.rate')}</th>
                  <th className="px-3 py-2">{t('m6.wages.effectiveFrom')}</th>
                  <th className="px-3 py-2">{t('m2.fields.status')}</th>
                </tr>
              </thead>
              <tbody>
                {rates.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">{r.taskCode}</td>
                    <td className="px-3 py-2">{formatPaise(r.ratePaise)}</td>
                    <td className="px-3 py-2">{r.effectiveFromKey}</td>
                    <td className="px-3 py-2"><StatusBadge status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmRunOpen}
        title={t('m6.wages.confirmRunTitle')}
        message={t('m6.wages.confirmRunBody', { count: preview.lines.length, total: formatPaise(preview.totalPaise) })}
        confirmLabel={t('m6.wages.generate')}
        busy={runMutation.isPending}
        onConfirm={() => runMutation.mutate()}
        onCancel={() => setConfirmRunOpen(false)}
      />
    </section>
  );
}
export default WagesPage;
