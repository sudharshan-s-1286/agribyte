/** Batch detail: issue materials, assignments, attendance, entries, progress (M5). */
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams, Link } from 'react-router-dom';
import { getBatch, issueMaterials, listAssignments, createAssignment } from '../../api/batches.js';
import { listArtisans } from '../../api/artisans.js';
import { markAttendanceBulk, listAttendance } from '../../api/attendance.js';
import { createEntry, verifyEntry, verifyEntriesBulk, rejectEntry, listEntries } from '../../api/productionEntries.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatQty } from '../../lib/format.js';

function newUuid() { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); }); }
function todayKey() { return new Date().toISOString().slice(0, 10); }

export function BatchDetailPage() {
  const { t } = useTranslation(); const { id } = useParams(); const { role } = useAuth(); const queryClient = useQueryClient();
  const [issueKey] = useState(() => newUuid()); const [issueOpen, setIssueOpen] = useState(false); const [assignOpen, setAssignOpen] = useState(false); const [attendanceOpen, setAttendanceOpen] = useState(false); const [attendanceDate, setAttendanceDate] = useState(todayKey());
  const [assignForm, setAssignForm] = useState({ artisanId: '', taskCode: '', assignedQty: 1 }); const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [selectedEntryIds, setSelectedEntryIds] = useState([]); const [rejectTarget, setRejectTarget] = useState(null); const [rejectReason, setRejectReason] = useState('');
  const [bulkMessage, setBulkMessage] = useState(''); const [entryForm, setEntryForm] = useState({ assignmentId: '', qty: 1, workDate: todayKey() });
  const [formError, setFormError] = useState('');
  const canIssue = ['ADMIN', 'MANAGER', 'STOREKEEPER'].includes(role);
  const canAssign = ['ADMIN', 'MANAGER', 'SUPERVISOR'].includes(role);
  const canVerify = ['ADMIN', 'MANAGER', 'SUPERVISOR'].includes(role);
  const canAttendance = ['SUPERVISOR'].includes(role);
  const canSubmitOnBehalf = ['SUPERVISOR'].includes(role);

  const query = useQuery({ queryKey: ['batches', id], queryFn: () => getBatch(id) });
  const artisansQuery = useQuery({ queryKey: ['artisans', 'batch-assign'], queryFn: () => listArtisans({ limit: 100, status: 'ACTIVE', sort: 'name' }), enabled: canAssign || canAttendance });
  const assignmentsQuery = useQuery({ queryKey: ['batches', id, 'assignments'], queryFn: () => listAssignments(id), enabled: !!id });
  const attendanceQuery = useQuery({ queryKey: ['attendance', { dateKey: attendanceDate }], queryFn: () => listAttendance({ dateKey: attendanceDate }), enabled: !!id && canAttendance });
  const entriesQuery = useQuery({ queryKey: ['entries', { batchId: id }], queryFn: () => listEntries({ batchId: id, limit: 100 }), enabled: !!id });
  const invalidateBatchData = async () => {
    await queryClient.invalidateQueries({ queryKey: ['batches', id] });
    await queryClient.invalidateQueries({ queryKey: ['batches', id, 'assignments'] });
    await queryClient.invalidateQueries({ queryKey: ['entries', { batchId: id }] });
  };
  const attendanceMutation = useMutation({
    mutationFn: (body) => markAttendanceBulk({
      dateKey: body.dateKey,
      batchId: id,
      records: (body.records ?? []).map(({ artisanId, status }) => ({ artisanId, status })),
    }),
    onSuccess: async () => { setAttendanceOpen(false); setFormError(''); setAttendanceRecords([]); await queryClient.invalidateQueries({ queryKey: ['attendance'] }); await queryClient.invalidateQueries({ queryKey: ['entries'] }); },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });
  const assignMutation = useMutation({ mutationFn: () => createAssignment(id, assignForm), onSuccess: async () => { setAssignOpen(false); setAssignForm({ artisanId: '', taskCode: '', assignedQty: 1 }); setFormError(''); await invalidateBatchData(); }, onError: (err) => setFormError(apiErrorMessage(err)) });
  const issueMutation = useMutation({ mutationFn: () => issueMaterials(id, issueKey), onSuccess: async () => { setIssueOpen(false); setFormError(''); await invalidateBatchData(); await queryClient.invalidateQueries({ queryKey: ['materials'] }); await queryClient.invalidateQueries({ queryKey: ['orders'] }); }, onError: (err) => setFormError(apiErrorMessage(err)) });
  const createEntryMutation = useMutation({
    mutationFn: () => {
      const assignment = assignments.find((a) => String(a.id) === String(entryForm.assignmentId));
      return createEntry({ assignmentId: entryForm.assignmentId, qty: Number(entryForm.qty), workDate: entryForm.workDate, ...(assignment?.artisanId ? { artisanId: assignment.artisanId } : {}) });
    },
    onSuccess: async () => { setFormError(''); setEntryForm({ assignmentId: '', qty: 1, workDate: todayKey() }); await invalidateBatchData(); },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });
  const verifyMutation = useMutation({
    mutationFn: (entryId) => verifyEntry(entryId),
    onSuccess: async () => { setFormError(''); setBulkMessage(''); await invalidateBatchData(); await queryClient.invalidateQueries({ queryKey: ['orders'] }); },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });
  const verifyBulkMutation = useMutation({
    mutationFn: (ids) => verifyEntriesBulk(ids),
    onSuccess: async (res) => {
      setFormError('');
      const results = res?.results ?? [];
      const succeeded = results.filter((r) => r.ok || r.success).length;
      setBulkMessage(t('m5.batches.bulkVerifyResult', { succeeded, total: results.length || selectedEntryIds.length }));
      setSelectedEntryIds([]);
      await invalidateBatchData();
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });
  const rejectMutation = useMutation({
    mutationFn: () => rejectEntry(rejectTarget.id, rejectReason.trim()),
    onSuccess: async () => { setRejectTarget(null); setRejectReason(''); setFormError(''); await invalidateBatchData(); },
    onError: (err) => setFormError(apiErrorMessage(err)),
  });

  if (query.isLoading) return <LoadingState />; if (query.isError) return <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />;
  const batch = query.data; if (!batch) return <EmptyState title={t('m5.batches.notFound')} />;
  const artisans = artisansQuery.data?.items ?? [];
  const assignments = Array.isArray(assignmentsQuery.data) ? assignmentsQuery.data : (assignmentsQuery.data?.items ?? []);
  const entries = entriesQuery.data?.items ?? [];
  const submittedEntries = entries.filter((e) => e.status === 'SUBMITTED');
  const verifiedByTask = batch.progress?.verifiedByTask ?? {};
  const routing = (batch.routing ?? []).slice().sort((a, b) => Number(a.sequence) - Number(b.sequence)).map((r) => r.taskCode);
  if (routing.length === 0) {
    return (
      <section className="mx-auto max-w-7xl">
        <PageHeader title={batch.batchNo} subtitle={t('m5.batches.detail.subtitle', { orderNo: batch.orderNo, product: batch.productName, plannedQty: batch.plannedQty })} actions={<Link to="/batches"><Button variant="secondary">{t('m3.back')}</Button></Link>} />
        <ErrorState message={t('m5.batches.missingRouting')} onRetry={() => query.refetch()} />
      </section>
    );
  }

  return <section className="mx-auto max-w-7xl"><PageHeader title={batch.batchNo} subtitle={t('m5.batches.detail.subtitle', { orderNo: batch.orderNo, product: batch.productName, plannedQty: batch.plannedQty })} actions={<><Link to="/batches"><Button variant="secondary">{t('m3.back')}</Button></Link><StatusBadge status={batch.status} /></>} />
    {formError ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</p> : null}
    {canIssue && batch.status === 'PLANNED' ? <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4"><Button onClick={() => setIssueOpen(true)} disabled={issueMutation.isPending}>{issueMutation.isPending ? t('m5.batches.issuing') : t('m5.batches.issue')}</Button></div> : null}

    <div className="mb-5 grid gap-5 lg:grid-cols-[1.5fr_1fr]"><div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-semibold">{t('m5.batches.assigned')}</h2>{assignments.length === 0 ? <p className="text-sm text-slate-500">{t('m5.batches.noAssignments')}</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">{t('m5.batches.artisan')}</th><th>{t('m5.batches.task')}</th><th>{t('m5.batches.assignedQty')}</th><th>{t('m5.batches.verified')}</th><th>{t('m5.batches.remaining')}</th></tr></thead><tbody>{assignments.map((a) => { const verified = Number(verifiedByTask[a.taskCode] ?? 0); const verifiedForArtisan = entries.filter((e) => String(e.assignmentId) === String(a.id) && e.status === 'VERIFIED').reduce((s, e) => s + Number(e.verifiedQty ?? e.qty), 0); return <tr key={a.id} className="border-t border-slate-100"><td className="py-2">{a.artisanNo} — {a.artisanName}</td><td>{a.taskCode}</td><td>{formatQty(a.assignedQty)}</td><td>{formatQty(verifiedForArtisan)}</td><td>{formatQty(Math.max(0, a.assignedQty - verifiedForArtisan))}</td></tr>; })}</tbody></table></div>}{canAssign && ['MATERIAL_ISSUED', 'IN_PROGRESS'].includes(batch.status) ? <div className="mt-3 flex gap-2"><Button variant="secondary" onClick={() => { setAssignForm({ artisanId: '', taskCode: '', assignedQty: 1 }); setAssignOpen(true); }}>{t('m5.batches.addAssignment')}</Button></div> : null}</div>

      <div className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-semibold">{t('m5.batches.progress')}</h2>{batch.status === 'PLANNED' ? <p className="text-sm text-slate-500">{t('m5.batches.progressBeforeIssue')}</p> : <div className="grid gap-3 sm:grid-cols-3">{routing.map((task) => { const target = batch.plannedQty; const verified = Number(verifiedByTask[task] ?? 0); const pct = target > 0 ? Math.round((verified / target) * 100) : 0; return <div key={task} className="rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs uppercase text-slate-500">{task}</p><div className="mt-1 h-2 rounded-full bg-slate-200 overflow-hidden"><div className={['h-full transition-all duration-300', pct === 100 ? 'bg-green-600' : pct > 0 ? 'bg-brand-600' : 'bg-slate-200'].join(' ')} style={{ width: `${Math.min(pct, 100)}%` }} /></div><p className="mt-1 text-sm font-semibold">{verified} / {target} ({pct}%)</p></div>; })}</div>}{batch.status === 'PENDING_QC' ? <p className="mt-3 text-sm font-medium text-green-700">{t('m5.batches.pendingQc')}</p> : null}</div>
    </div><div className="space-y-4">
      {canAttendance && ['MATERIAL_ISSUED', 'IN_PROGRESS', 'PENDING_QC'].includes(batch.status) ? <div className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-semibold">{t('m5.batches.attendance')}</h2><div className="flex flex-wrap gap-2"><input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} max={todayKey()} /><Button variant="secondary" onClick={() => { setAttendanceRecords(artisans.map((a) => ({ artisanId: a.id, artisanName: a.name, status: 'PRESENT' }))); setAttendanceOpen(true); }} disabled={attendanceMutation.isPending}>{attendanceMutation.isPending ? t('common.loading') : t('m5.batches.markAttendance')}</Button></div></div> : null}

      <div className="rounded-xl border border-slate-200 bg-white p-4"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{t('m5.batches.entries')}</h2>{canVerify && selectedEntryIds.length > 0 ? <Button size="sm" onClick={() => verifyBulkMutation.mutate(selectedEntryIds)} disabled={verifyBulkMutation.isPending}>{t('m5.batches.verifySelected', { count: selectedEntryIds.length })}</Button> : null}</div>
        {bulkMessage ? <p className="mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">{bulkMessage}</p> : null}
        {canSubmitOnBehalf && assignments.length > 0 && ['MATERIAL_ISSUED', 'IN_PROGRESS'].includes(batch.status) ? <form onSubmit={(e) => { e.preventDefault(); createEntryMutation.mutate(); }} className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="mb-2 text-xs font-semibold uppercase text-slate-600">{t('m5.batches.submitEntryOnBehalf')}</p><div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]"><select className="min-h-tap rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm" value={entryForm.assignmentId} onChange={(e) => setEntryForm((p) => ({ ...p, assignmentId: e.target.value }))} required><option value="">{t('m5.myWork.selectAssignment')}</option>{assignments.map((a) => <option key={a.id} value={a.id}>{a.artisanName} — {a.taskCode}</option>)}</select><input type="number" min="1" className="min-h-tap rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm" value={entryForm.qty} onChange={(e) => setEntryForm((p) => ({ ...p, qty: Number(e.target.value) }))} required /><input type="date" max={todayKey()} className="min-h-tap rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm" value={entryForm.workDate} onChange={(e) => setEntryForm((p) => ({ ...p, workDate: e.target.value }))} required /><Button type="submit" size="sm" disabled={createEntryMutation.isPending || !entryForm.assignmentId}>{t('m5.myWork.submit')}</Button></div></form> : null}
        {entries.length === 0 ? <p className="text-sm text-slate-500">{t('m5.batches.noEntries')}</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr>{canVerify ? <th className="py-2 pr-2"></th> : null}<th className="py-2">{t('m5.batches.entryNo')}</th><th>{t('m5.batches.artisan')}</th><th>{t('m5.batches.task')}</th><th>{t('m5.batches.date')}</th><th>{t('m5.batches.qty')}</th><th>{t('m2.fields.status')}</th>{canVerify ? <th>{t('m2.actions')}</th> : null}</tr></thead><tbody>{entries.map((e) => <tr key={e.id} className="border-t border-slate-100">{canVerify ? <td className="py-2 pr-2">{e.status === 'SUBMITTED' ? <input type="checkbox" aria-label={e.entryNo} checked={selectedEntryIds.includes(e.id)} onChange={(ev) => setSelectedEntryIds((prev) => ev.target.checked ? [...prev, e.id] : prev.filter((x) => x !== e.id))} /> : null}</td> : null}<td className="py-2">{e.entryNo}</td><td>{e.artisanName}</td><td>{e.taskCode}</td><td>{e.workDateKey}</td><td>{formatQty(e.qty)}</td><td><StatusBadge status={e.status} /></td>{canVerify ? <td className="py-2">{e.status === 'SUBMITTED' ? <div className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => verifyMutation.mutate(e.id)} disabled={verifyMutation.isPending}>{t('m5.batches.verify')}</Button><Button size="sm" variant="danger" onClick={() => { setRejectTarget(e); setRejectReason(''); }} disabled={rejectMutation.isPending}>{t('m5.batches.reject')}</Button></div> : null}</td> : null}</tr>)}</tbody></table></div>}</div>
    </div></div>

    <ConfirmDialog open={Boolean(rejectTarget)} title={t('m5.batches.rejectTitle', { entryNo: rejectTarget?.entryNo ?? '' })} message={t('m5.batches.rejectReason')} confirmLabel={t('m5.batches.rejectLabel')} busy={rejectMutation.isPending} onConfirm={() => rejectMutation.mutate()} onCancel={() => setRejectTarget(null)}><input className="mt-3 w-full min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder={t('m5.batches.rejectReason')} required /></ConfirmDialog>
    <ConfirmDialog open={issueOpen} title={t('m5.batches.issueTitle', { batchNo: batch.batchNo })} message={t('m5.batches.issueBody', { batchNo: batch.batchNo })} confirmLabel={t('m5.batches.issueLabel')} busy={issueMutation.isPending} onConfirm={() => issueMutation.mutate()} onCancel={() => setIssueOpen(false)} />
    <ConfirmDialog open={assignOpen} title={t('m5.batches.assignTitle')} message={t('m5.batches.assignBody')} confirmLabel={t('m5.batches.assignLabel')} busy={assignMutation.isPending} onConfirm={() => assignMutation.mutate()} onCancel={() => setAssignOpen(false)}><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="flex flex-col gap-1 text-sm font-medium">{t('m5.batches.artisan')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={assignForm.artisanId} onChange={(e) => setAssignForm((p) => ({ ...p, artisanId: e.target.value }))} required><option value="">{t('m5.batches.selectArtisan')}</option>{artisans.filter((a) => a.status === 'ACTIVE').map((a) => <option key={a.id} value={a.id}>{a.artisanNo} — {a.name} ({a.skills.join(', ')})</option>)}</select></label><label className="flex flex-col gap-1 text-sm font-medium">{t('m5.batches.task')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={assignForm.taskCode} onChange={(e) => setAssignForm((p) => ({ ...p, taskCode: e.target.value }))} required><option value="">{t('m5.batches.selectTask')}</option>{routing.map((t) => <option key={t} value={t}>{t}</option>)}</select></label><label className="flex flex-col gap-1 text-sm font-medium">{t('m5.batches.assignedQty')}<input type="number" min="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={assignForm.assignedQty} onChange={(e) => setAssignForm((p) => ({ ...p, assignedQty: Number(e.target.value) }))} required /></label></div></ConfirmDialog>
    <ConfirmDialog open={attendanceOpen} title={t('m5.batches.attendanceTitle', { date: attendanceDate })} message={t('m5.batches.attendanceBody')} confirmLabel={t('m5.batches.attendanceLabel')} busy={attendanceMutation.isPending} onConfirm={() => attendanceMutation.mutate({ dateKey: attendanceDate, records: attendanceRecords })} onCancel={() => setAttendanceOpen(false)}><div className="overflow-x-auto max-h-80"><table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">{t('m5.batches.artisan')}</th><th>{t('m5.batches.status')}</th></tr></thead><tbody>{attendanceRecords.map((r, i) => <tr key={r.artisanId} className="border-t border-slate-100"><td className="py-2">{r.artisanName}</td><td><select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={r.status} onChange={(e) => { const arr = [...attendanceRecords]; arr[i] = { ...arr[i], status: e.target.value }; setAttendanceRecords(arr); }}><option value="PRESENT">{t('m5.attendance.present')}</option><option value="HALF_DAY">{t('m5.attendance.halfDay')}</option><option value="ABSENT">{t('m5.attendance.absent')}</option></select></td></tr>)}</tbody></table></div></ConfirmDialog>
  </section>;
}
export default BatchDetailPage;
