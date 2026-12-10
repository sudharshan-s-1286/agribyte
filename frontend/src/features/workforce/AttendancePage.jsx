/** Attendance bulk marking (M5) — SUPERVISOR only. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { listArtisans } from '../../api/artisans.js';
import { markAttendanceBulk, listAttendance } from '../../api/attendance.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';

function todayKey() { return new Date().toISOString().slice(0, 10); }

export function AttendancePage() {
  const { t } = useTranslation(); const { role } = useAuth(); const queryClient = useQueryClient();
  const canCreate = ['SUPERVISOR'].includes(role);
  const [dateKey, setDateKey] = useState(todayKey()); const [records, setRecords] = useState([]); const [error, setError] = useState('');
  const artisansQuery = useQuery({ queryKey: ['artisans', 'attendance'], queryFn: () => listArtisans({ limit: 100, status: 'ACTIVE', sort: 'name' }) });
  const attendanceQuery = useQuery({ queryKey: ['attendance', { dateKey }], queryFn: () => listAttendance({ dateKey, limit: 100 }), enabled: !!dateKey });
  const artisans = artisansQuery.data?.items ?? []; const existing = attendanceQuery.data?.items ?? [];

  function initRecords() {
    setRecords(artisans.map((a) => { const ex = existing.find((e) => String(e.artisanId) === String(a.id)); return { artisanId: a.id, artisanName: a.name, status: ex?.status ?? 'PRESENT' }; }));
  }
  function toggleRecord(i) { setRecords((r) => r.map((rec, idx) => idx === i ? { ...rec, status: rec.status === 'PRESENT' ? 'HALF_DAY' : rec.status === 'HALF_DAY' ? 'ABSENT' : 'PRESENT' } : rec)); }

  const mutation = useMutation({
    mutationFn: (body) => markAttendanceBulk({
      dateKey: body.dateKey,
      records: (body.records ?? []).map(({ artisanId, status }) => ({ artisanId, status })),
    }),
    onSuccess: async () => { setError(''); await queryClient.invalidateQueries({ queryKey: ['attendance'] }); },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m5.attendance.title')} subtitle={t('m5.attendance.subtitle', { date: dateKey })} actions={canCreate ? <Button onClick={initRecords} disabled={mutation.isPending}>{mutation.isPending ? t('common.loading') : t('m5.attendance.load')}</Button> : null} />
    <div className="mb-4 grid gap-3 sm:grid-cols-[auto_1fr]"><label className="flex items-center gap-2 text-sm font-medium">{t('m5.attendance.date')}<input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={dateKey} onChange={(e) => setDateKey(e.target.value)} max={todayKey()} /></label></div>
    {canCreate && records.length > 0 ? <form onSubmit={(e) => { e.preventDefault(); mutation.mutate({ dateKey, records }); }} className="mb-5 rounded-xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-semibold">{t('m5.attendance.mark')}</h2>{error ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">{t('m5.attendance.artisan')}</th><th>{t('m5.attendance.status')}</th></tr></thead><tbody>{records.map((r, i) => <tr key={r.artisanId} className="border-t border-slate-100"><td className="py-2">{r.artisanName}</td><td><select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={r.status} onChange={(e) => { const arr = [...records]; arr[i] = { ...arr[i], status: e.target.value }; setRecords(arr); }}><option value="PRESENT">{t('m5.attendance.present')}</option><option value="HALF_DAY">{t('m5.attendance.halfDay')}</option><option value="ABSENT">{t('m5.attendance.absent')}</option></select></td></tr>)}</tbody></table></div>
      <div className="mt-4 flex justify-end"><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? t('common.loading') : t('m5.attendance.submit')}</Button></div>
    </form> : canCreate ? <EmptyState title={t('m5.attendance.loadArtisans')} /> : null}
    {attendanceQuery.isLoading ? <LoadingState /> : attendanceQuery.isError ? <ErrorState message={apiErrorMessage(attendanceQuery.error)} onRetry={() => attendanceQuery.refetch()} /> : existing.length === 0 ? <EmptyState title={t('m5.attendance.noRecords')} /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m5.attendance.artisan')}</th><th className="px-4 py-3">{t('m5.attendance.status')}</th><th className="px-4 py-3">{t('m5.attendance.markedBy')}</th></tr></thead><tbody>{existing.map((r) => <tr key={r.id} className="border-t border-slate-100"><td className="px-4 py-3">{r.artisanName} <span className="text-xs text-slate-500">({r.artisanNo})</span></td><td className="px-4 py-3"><StatusBadge status={r.status} /></td><td className="px-4 py-3">{r.markedBy}</td></tr>)}</tbody></table></div>}
  </section>;
}
export default AttendancePage;
