/** Quality queue + INITIAL / REINSPECTION form + inspection history (M6). */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getQualityQueue, listInspections, createInspection } from '../../api/quality.js';
import { listEntries } from '../../api/productionEntries.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';

const DEFECT_CATEGORIES = ['COLOUR_BLEED', 'WEAVE_DEFECT', 'SIZE_MISMATCH', 'STAIN', 'TEAR', 'FINISHING_DEFECT', 'OTHER'];

function newUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function QualityPage() {
  const { t } = useTranslation();
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const canInspect = role === 'INSPECTOR';

  const [selectedBatch, setSelectedBatch] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => newUuid());
  const [inspectedQty, setInspectedQty] = useState(0);
  const [acceptedQty, setAcceptedQty] = useState(0);
  const [defects, setDefects] = useState([]);
  const [reinspectionItems, setReinspectionItems] = useState([]);
  const [formError, setFormError] = useState('');

  const queueQuery = useQuery({ queryKey: ['quality', 'queue'], queryFn: () => getQualityQueue({ limit: 50 }) });
  const inspectionsQuery = useQuery({ queryKey: ['quality', 'inspections'], queryFn: () => listInspections({ limit: 50 }) });
  const entriesQuery = useQuery({
    queryKey: ['entries', { batchId: selectedBatch?.id }],
    queryFn: () => listEntries({ batchId: selectedBatch.id, limit: 100 }),
    enabled: !!selectedBatch,
  });

  const queue = queueQuery.data?.items ?? [];
  const inspections = inspectionsQuery.data?.items ?? [];
  const batchEntries = entriesQuery.data?.items ?? [];

  function openInspection(batch) {
    setSelectedBatch(batch);
    setIdempotencyKey(newUuid());
    setFormError('');
    if (batch.status === 'PENDING_QC') {
      setInspectedQty(batch.plannedQty);
      setAcceptedQty(batch.plannedQty);
      setDefects([]);
      setReinspectionItems([]);
    } else {
      const outstanding = Number(batch.progress?.reworkOutstandingQty ?? 0);
      setInspectedQty(outstanding);
      setAcceptedQty(outstanding);
      setDefects([]);
      setReinspectionItems([]);
    }
  }

  const mutation = useMutation({
    mutationFn: () => {
      const isInitial = selectedBatch.status === 'PENDING_QC';
      const body = isInitial
        ? {
            type: 'INITIAL',
            inspectedQty: Number(inspectedQty),
            acceptedQty: Number(acceptedQty),
            defects: defects.map((d) => ({
              category: d.category,
              qty: Number(d.qty),
              disposition: d.disposition,
              ...(d.productionEntryId ? { productionEntryId: d.productionEntryId } : {}),
              ...(d.note ? { note: d.note } : {}),
            })),
          }
        : {
            type: 'REINSPECTION',
            inspectedQty: Number(inspectedQty),
            acceptedQty: Number(acceptedQty),
            ...(reinspectionItems.length > 0
              ? {
                  reinspectionItems: reinspectionItems.map((item) => ({
                    ...(item.productionEntryId ? { productionEntryId: item.productionEntryId } : {}),
                    acceptedQty: Number(item.acceptedQty),
                    scrapQty: Number(item.scrapQty),
                  })),
                }
              : {}),
          };
      return createInspection(selectedBatch.id, body, idempotencyKey);
    },
    onSuccess: async () => {
      setSelectedBatch(null);
      setFormError('');
      await queryClient.invalidateQueries({ queryKey: ['quality'] });
      await queryClient.invalidateQueries({ queryKey: ['batches'] });
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });

  function submit(e) {
    e.preventDefault();
    setFormError('');
    mutation.mutate();
  }

  return (
    <section className="mx-auto max-w-7xl space-y-6">
      <PageHeader title={t('m6.quality.title')} subtitle={t('m6.quality.subtitle')} />

      {selectedBatch && canInspect ? (
        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              {selectedBatch.status === 'PENDING_QC'
                ? t('m6.quality.initialTitle', { batchNo: selectedBatch.batchNo })
                : t('m6.quality.reinspectionTitle', { batchNo: selectedBatch.batchNo })}
            </h2>
            <Button type="button" variant="secondary" onClick={() => setSelectedBatch(null)}>
              {t('common.cancel')}
            </Button>
          </div>
          {formError ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m6.quality.inspectedQty')}
              <input type="number" min="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={inspectedQty} onChange={(e) => setInspectedQty(Number(e.target.value))} required />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('m6.quality.acceptedQty')}
              <input type="number" min="0" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={acceptedQty} onChange={(e) => setAcceptedQty(Number(e.target.value))} required />
            </label>
          </div>

          {selectedBatch.status === 'PENDING_QC' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{t('m6.quality.defects')}</p>
                <Button type="button" variant="secondary" size="sm" onClick={() => setDefects((d) => [...d, { category: 'COLOUR_BLEED', qty: 1, disposition: 'REWORK', productionEntryId: '', note: '' }])}>
                  {t('m6.quality.addDefect')}
                </Button>
              </div>
              {defects.map((d, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-[1.2fr_0.7fr_1fr_1.5fr_auto]">
                  <select aria-label={t('m6.quality.category')} className="min-h-tap rounded-lg border border-slate-300 px-2 py-1 text-sm" value={d.category} onChange={(e) => setDefects((arr) => arr.map((x, i) => (i === idx ? { ...x, category: e.target.value } : x)))}>
                    {DEFECT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <input aria-label={t('m6.quality.defectQty')} type="number" min="1" className="min-h-tap rounded-lg border border-slate-300 px-2 py-1 text-sm" value={d.qty} onChange={(e) => setDefects((arr) => arr.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) } : x)))} />
                  <select aria-label={t('m6.quality.disposition')} className="min-h-tap rounded-lg border border-slate-300 px-2 py-1 text-sm" value={d.disposition} onChange={(e) => setDefects((arr) => arr.map((x, i) => (i === idx ? { ...x, disposition: e.target.value } : x)))}>
                    <option value="REWORK">REWORK</option>
                    <option value="SCRAP">SCRAP</option>
                  </select>
                  <select aria-label={t('m6.quality.taggedEntry')} className="min-h-tap rounded-lg border border-slate-300 px-2 py-1 text-sm" value={d.productionEntryId} onChange={(e) => setDefects((arr) => arr.map((x, i) => (i === idx ? { ...x, productionEntryId: e.target.value } : x)))}>
                    <option value="">{t('m6.quality.untagged')}</option>
                    {batchEntries.filter((be) => be.status === 'VERIFIED').map((be) => (
                      <option key={be.id} value={be.id}>{be.entryNo} — {be.artisanName} ({be.taskCode})</option>
                    ))}
                  </select>
                  <Button type="button" variant="secondary" size="sm" onClick={() => setDefects((arr) => arr.filter((_, i) => i !== idx))}>
                    {t('m2.products.remove')}
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{t('m6.quality.reinspectionItems')}</p>
                <Button type="button" variant="secondary" size="sm" onClick={() => setReinspectionItems((items) => [...items, { productionEntryId: '', acceptedQty: Number(acceptedQty), scrapQty: 0 }])}>
                  {t('m6.quality.addReinspectionItem')}
                </Button>
              </div>
              {reinspectionItems.map((item, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                  <select aria-label={t('m6.quality.taggedEntry')} className="min-h-tap rounded-lg border border-slate-300 px-2 py-1 text-sm" value={item.productionEntryId} onChange={(e) => setReinspectionItems((arr) => arr.map((x, i) => (i === idx ? { ...x, productionEntryId: e.target.value } : x)))}>
                    <option value="">{t('m6.quality.untagged')}</option>
                    {batchEntries.filter((be) => be.heldQty > 0).map((be) => (
                      <option key={be.id} value={be.id}>{be.entryNo} — {be.artisanName} (held: {be.heldQty})</option>
                    ))}
                  </select>
                  <input aria-label={t('m6.quality.acceptedQty')} type="number" min="0" className="min-h-tap rounded-lg border border-slate-300 px-2 py-1 text-sm" value={item.acceptedQty} onChange={(e) => setReinspectionItems((arr) => arr.map((x, i) => (i === idx ? { ...x, acceptedQty: Number(e.target.value) } : x)))} />
                  <input aria-label={t('m6.quality.scrapQty')} type="number" min="0" className="min-h-tap rounded-lg border border-slate-300 px-2 py-1 text-sm" value={item.scrapQty} onChange={(e) => setReinspectionItems((arr) => arr.map((x, i) => (i === idx ? { ...x, scrapQty: Number(e.target.value) } : x)))} />
                  <Button type="button" variant="secondary" size="sm" onClick={() => setReinspectionItems((arr) => arr.filter((_, i) => i !== idx))}>
                    {t('m2.products.remove')}
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? t('common.working') : t('m6.quality.submit')}
            </Button>
          </div>
        </form>
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 font-semibold">{t('m6.quality.queueTitle')}</h2>
        {queueQuery.isLoading ? <LoadingState /> : queueQuery.isError ? <ErrorState message={apiErrorMessage(queueQuery.error)} onRetry={() => queueQuery.refetch()} /> : queue.length === 0 ? <EmptyState title={t('m6.quality.queueEmpty')} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t('m5.batches.no')}</th>
                  <th className="px-4 py-3">{t('m5.batches.product')}</th>
                  <th className="px-4 py-3">{t('m5.batches.plannedQty')}</th>
                  <th className="px-4 py-3">{t('m6.quality.reworkOutstanding')}</th>
                  <th className="px-4 py-3">{t('m2.fields.status')}</th>
                  {canInspect ? <th className="px-4 py-3">{t('m2.actions')}</th> : null}
                </tr>
              </thead>
              <tbody>
                {queue.map((b) => (
                  <tr key={b.id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-medium">{b.batchNo}</td>
                    <td className="px-4 py-3">{b.productName}</td>
                    <td className="px-4 py-3">{b.plannedQty}</td>
                    <td className="px-4 py-3">{b.progress?.reworkOutstandingQty ?? 0}</td>
                    <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                    {canInspect ? (
                      <td className="px-4 py-3">
                        <Button size="sm" onClick={() => openInspection(b)}>
                          {b.status === 'PENDING_QC' ? t('m6.quality.inspect') : t('m6.quality.reinspect')}
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 font-semibold">{t('m6.quality.historyTitle')}</h2>
        {inspectionsQuery.isLoading ? <LoadingState /> : inspectionsQuery.isError ? <ErrorState message={apiErrorMessage(inspectionsQuery.error)} onRetry={() => inspectionsQuery.refetch()} /> : inspections.length === 0 ? <EmptyState title={t('m6.quality.historyEmpty')} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t('m6.quality.inspectionNo')}</th>
                  <th className="px-4 py-3">{t('m6.quality.type')}</th>
                  <th className="px-4 py-3">{t('m6.quality.inspectedQty')}</th>
                  <th className="px-4 py-3">{t('m6.quality.acceptedQty')}</th>
                  <th className="px-4 py-3">{t('m6.quality.rejectedQty')}</th>
                  <th className="px-4 py-3">{t('m6.quality.reworkQty')}</th>
                  <th className="px-4 py-3">{t('m6.quality.scrapQty')}</th>
                </tr>
              </thead>
              <tbody>
                {inspections.map((qi) => (
                  <tr key={qi.id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-medium">{qi.inspectionNo}</td>
                    <td className="px-4 py-3"><StatusBadge status={qi.type} /></td>
                    <td className="px-4 py-3">{qi.inspectedQty}</td>
                    <td className="px-4 py-3">{qi.acceptedQty}</td>
                    <td className="px-4 py-3">{qi.rejectedQty}</td>
                    <td className="px-4 py-3">{qi.reworkQty}</td>
                    <td className="px-4 py-3">{qi.scrapQty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
export default QualityPage;
