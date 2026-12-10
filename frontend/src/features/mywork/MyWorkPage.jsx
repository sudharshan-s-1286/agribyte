/** My Work — artisan self-service (M5). Assignments, attendance, entries. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams, Link } from 'react-router-dom';
import { getMyAssignments, getMyAttendance, getMyEntries } from '../../api/me.js';
import { createEntry } from '../../api/productionEntries.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatQty } from '../../lib/format.js';

function todayKey() { return new Date().toISOString().slice(0, 10); }

export function MyWorkPage({ initialTab = 'assignments' }) {
  const { t } = useTranslation(); const { role, user } = useAuth(); const queryClient = useQueryClient();
  const [selectedTab, setSelectedTab] = useState(initialTab);
  const [entryForm, setEntryForm] = useState({ assignmentId: '', qty: 1, workDate: todayKey() });
  const [formError, setFormError] = useState('');

  const assignmentsQuery = useQuery({ queryKey: ['me', 'assignments'], queryFn: () => getMyAssignments({ limit: 100 }), enabled: role === 'ARTISAN' });
  const attendanceQuery = useQuery({ queryKey: ['me', 'attendance'], queryFn: () => getMyAttendance({ limit: 100 }), enabled: role === 'ARTISAN' });
  const entriesQuery = useQuery({ queryKey: ['me', 'entries'], queryFn: () => getMyEntries({ limit: 100 }), enabled: role === 'ARTISAN' });
  const entryMutation = useMutation({
    mutationFn: () => createEntry({ assignmentId: entryForm.assignmentId, qty: Number(entryForm.qty), workDate: entryForm.workDate }),
    onSuccess: async () => { setFormError(''); setEntryForm({ assignmentId: '', qty: 1, workDate: todayKey() }); await queryClient.invalidateQueries({ queryKey: ['me', 'entries'] }); await queryClient.invalidateQueries({ queryKey: ['me', 'assignments'] }); },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });

  if (role !== 'ARTISAN') return <section className="mx-auto max-w-7xl"><PageHeader title={t('m5.myWork.title')} subtitle={t('m5.myWork.artisanOnly')} actions={<Link to="/"><Button variant="secondary">{t('m3.back')}</Button></Link>} /></section>;

  const assignments = assignmentsQuery.data?.items ?? [];
  const attendance = attendanceQuery.data?.items ?? [];
  const entries = entriesQuery.data?.items ?? [];

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m5.myWork.title')} subtitle={t('m5.myWork.subtitle', { name: user?.name ?? 'Artisan' })} actions={<Link to="/"><Button variant="secondary">{t('m3.back')}</Button></Link>} />
    <div className="mb-5 flex gap-2 border-b border-slate-200">{['assignments', 'attendance', 'entries'].map((tab) => <button key={tab} type="button" className={['min-h-tap px-4 py-2 text-sm font-semibold', selectedTab === tab ? 'border-b-2 border-brand-600 text-brand-700' : 'text-slate-500'].join(' ')} onClick={() => setSelectedTab(tab)}>{t(`m5.myWork.tabs.${tab}`)}</button>)}</div>

    {selectedTab === 'assignments' ? <div className="space-y-4">
      {assignments.length === 0 ? <EmptyState title={t('m5.myWork.noAssignments')} /> : assignments.map((a) => <article key={a.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex justify-between gap-2"><h2 className="font-semibold">{a.taskCode}</h2><StatusBadge status={a.status} /></div><p className="mt-1 text-sm text-slate-600">{a.batchNo} — {a.orderNo} — {a.productName}</p><div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs"><div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">{t('m5.myWork.assigned')}</p><p className="mt-1 font-semibold">{formatQty(a.assignedQty)}</p></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">{t('m5.myWork.completed')}</p><p className="mt-1 font-semibold">{formatQty(a.completedQty ?? 0)}</p></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">{t('m5.myWork.remaining')}</p><p className="mt-1 font-semibold">{formatQty(Math.max(0, a.assignedQty - (a.completedQty ?? 0)))}</p></div></div></article>)}
    </div> : selectedTab === 'attendance' ? <div className="space-y-4">
      {attendance.length === 0 ? <EmptyState title={t('m5.myWork.noAttendance')} /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m5.myWork.date')}</th><th className="px-4 py-3">{t('m5.myWork.status')}</th><th className="px-4 py-3">{t('m5.myWork.batch')}</th></tr></thead><tbody>{attendance.map((a) => <tr key={a.id} className="border-t border-slate-100"><td className="px-4 py-3">{a.dateKey}</td><td className="px-4 py-3"><StatusBadge status={a.status} /></td><td className="px-4 py-3">{a.batchId ? a.batchId.slice(0, 8) : t('m5.myWork.none')}</td></tr>)}</tbody></table></div>}
    </div> : <div className="space-y-4">
      {formError ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</p> : null}
      <div className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-semibold">{t('m5.myWork.submitEntry')}</h2><div className="grid gap-3 sm:grid-cols-3"><label className="flex flex-col gap-1 text-sm font-medium">{t('m5.myWork.assignment')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={entryForm.assignmentId} onChange={(e) => setEntryForm((p) => ({ ...p, assignmentId: e.target.value }))} required><option value="">{t('m5.myWork.selectAssignment')}</option>{assignments.filter((a) => a.status === 'ASSIGNED' || a.status === 'IN_PROGRESS').map((a) => <option key={a.id} value={a.id}>{a.taskCode} — {a.batchNo} (rem: {formatQty(Math.max(0, a.assignedQty - (a.completedQty ?? 0)))})</option>)}</select></label><label className="flex flex-col gap-1 text-sm font-medium">{t('m5.myWork.qty')}<input type="number" min="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={entryForm.qty} onChange={(e) => setEntryForm((p) => ({ ...p, qty: Number(e.target.value) }))} required /></label><label className="flex flex-col gap-1 text-sm font-medium">{t('m5.myWork.date')}<input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={entryForm.workDate} onChange={(e) => setEntryForm((p) => ({ ...p, workDate: e.target.value }))} max={todayKey()} required /></label></div><div className="mt-3 flex justify-end"><Button onClick={() => entryMutation.mutate()} disabled={entryMutation.isPending}>{entryMutation.isPending ? t('common.loading') : t('m5.myWork.submit')}</Button></div></div>
      {entriesQuery.isLoading ? <LoadingState /> : entriesQuery.isError ? <ErrorState message={apiErrorMessage(entriesQuery.error)} onRetry={() => entriesQuery.refetch()} /> : entries.length === 0 ? <EmptyState title={t('m5.myWork.noEntries')} /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m5.myWork.entryNo')}</th><th className="px-4 py-3">{t('m5.myWork.task')}</th><th className="px-4 py-3">{t('m5.myWork.date')}</th><th className="px-4 py-3">{t('m5.myWork.qty')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th></tr></thead><tbody>{entries.map((e) => <tr key={e.id} className="border-t border-slate-100"><td className="px-4 py-3">{e.entryNo}</td><td className="px-4 py-3">{e.taskCode}</td><td className="px-4 py-3">{e.workDateKey}</td><td className="px-4 py-3">{formatQty(e.qty)}</td><td className="px-4 py-3"><StatusBadge status={e.status} />{e.status === 'REJECTED' && e.rejectionReason ? <span className="block text-xs text-red-600 mt-1">{e.rejectionReason}</span> : null}</td></tr>)}</tbody></table></div>}
    </div>}
  </section>;
}
export default MyWorkPage;
