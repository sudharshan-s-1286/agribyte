/** Artisan roster list + create/edit (M5). */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { listArtisans, createArtisan, updateArtisan, getArtisan } from '../../api/artisans.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';

const SKILLS = ['WEAVING', 'DYEING', 'FINISHING', 'SPINNING', 'WARPING', 'OTHER'];
const emptyForm = { name: '', nameTa: '', phone: '', village: '', skills: [], joinedOn: '', paymentPreference: 'CASH', status: 'ACTIVE' };

export function ArtisansPage() {
  const { t } = useTranslation(); const { role } = useAuth(); const queryClient = useQueryClient();
  const canManage = ['ADMIN', 'MANAGER'].includes(role);
  const [creating, setCreating] = useState(false); const [editing, setEditing] = useState(null); const [error, setError] = useState('');
  const [form, setForm] = useState(emptyForm);
  const query = useQuery({ queryKey: ['artisans'], queryFn: () => listArtisans({ limit: 50, sort: 'artisanNo' }) });
  const items = query.data?.items ?? [];

  function resetForm() { setForm(emptyForm); setError(''); }
  function handleChange(field, value) { setForm((p) => ({ ...p, [field]: value })); }
  function toggleSkill(skill) { setForm((p) => ({ ...p, skills: p.skills.includes(skill) ? p.skills.filter((s) => s !== skill) : [...p.skills, skill] })); }
  async function submit(event) {
    event.preventDefault(); setError('');
    if (!form.name.trim() || !form.phone.trim()) { setError(t('m5.artisans.errors.required')); return; }
    if (!/^[6-9]\d{9}$/.test(form.phone)) { setError(t('m5.artisans.errors.phone')); return; }
    try {
      if (editing) await updateArtisan(editing.id, { name: form.name, nameTa: form.nameTa || undefined, phone: form.phone, village: form.village || undefined, skills: form.skills, joinedOn: form.joinedOn || undefined, paymentPreference: form.paymentPreference, status: form.status });
      else await createArtisan({ name: form.name, nameTa: form.nameTa || undefined, phone: form.phone, village: form.village || undefined, skills: form.skills, joinedOn: form.joinedOn || undefined, paymentPreference: form.paymentPreference, status: form.status });
      setCreating(false); setEditing(null); resetForm(); await queryClient.invalidateQueries({ queryKey: ['artisans'] });
    } catch (err) { setError(apiErrorMessage(err)); }
  }
  function startEdit(a) { setEditing(a); setCreating(true); setForm({ name: a.name, nameTa: a.nameTa ?? '', phone: a.phone, village: a.village ?? '', skills: [...(a.skills ?? [])], joinedOn: a.joinedOn ?? '', paymentPreference: a.paymentPreference ?? 'CASH', status: a.status ?? 'ACTIVE' }); }

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m5.artisans.title')} subtitle={t('m5.artisans.subtitle')} actions={canManage && !creating && !editing ? <Button onClick={() => { resetForm(); setCreating(true); }}>{t('m5.artisans.create')}</Button> : null} />
    {(canManage && (creating || editing)) ? <form onSubmit={submit} noValidate className="mb-5 rounded-2xl border border-slate-200 bg-white p-4"><h2 className="text-lg font-semibold">{editing ? t('m5.artisans.edit') : t('m5.artisans.create')}</h2>{error ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}<div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.name')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.name} onChange={(e) => handleChange('name', e.target.value)} required /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.nameTa')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.nameTa} onChange={(e) => handleChange('nameTa', e.target.value)} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.phone')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.phone} onChange={(e) => handleChange('phone', e.target.value)} required /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.village')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.village} onChange={(e) => handleChange('village', e.target.value)} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m5.artisans.joinedOn')}<input type="date" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.joinedOn} onChange={(e) => handleChange('joinedOn', e.target.value)} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m5.artisans.paymentPreference')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.paymentPreference} onChange={(e) => handleChange('paymentPreference', e.target.value)}><option value="CASH">CASH</option><option value="BANK">BANK</option></select></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.status')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.status} onChange={(e) => handleChange('status', e.target.value)}><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option></select></label>
      <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">{t('m5.artisans.skills')}</legend><div className="mt-2 flex flex-wrap gap-2">{SKILLS.map((s) => <label key={s} className={['inline-flex items-center gap-1 rounded-lg border px-3 py-1 text-sm', form.skills.includes(s) ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-300 bg-white text-slate-700'].join(' ')}><input type="checkbox" checked={form.skills.includes(s)} onChange={() => toggleSkill(s)} />{s}</label>)}</div></fieldset>
    </div><div className="mt-4 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => { setCreating(false); setEditing(null); resetForm(); }} disabled={false}>{t('common.cancel')}</Button><Button type="submit" disabled={false}>{t('common.save')}</Button></div></form> : null}
    {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : items.length === 0 ? <EmptyState title={t('m5.artisans.empty')} message={t('m5.artisans.emptyBody')} action={canManage ? <Button onClick={() => { resetForm(); setCreating(true); }}>{t('m5.artisans.create')}</Button> : null} /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m5.artisans.no')}</th><th className="px-4 py-3">{t('m2.fields.name')}</th><th className="px-4 py-3">{t('m2.fields.phone')}</th><th className="px-4 py-3">{t('m2.fields.village')}</th><th className="px-4 py-3">{t('m5.artisans.skills')}</th><th className="px-4 py-3">{t('m5.artisans.paymentPref')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th><th className="px-4 py-3">{t('m2.actions')}</th></tr></thead><tbody>{items.map((a) => <tr key={a.id} className="border-t border-slate-100"><td className="px-4 py-3 font-medium">{a.artisanNo}</td><td className="px-4 py-3">{a.name}{a.nameTa ? <span className="block text-xs text-slate-500">{a.nameTa}</span> : null}</td><td className="px-4 py-3">{a.phone}</td><td className="px-4 py-3">{a.village}</td><td className="px-4 py-3"><span className="inline-flex flex-wrap gap-1">{a.skills.map((s) => <span key={s} className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-xs">{s}</span>)}</span></td><td className="px-4 py-3">{a.paymentPreference}</td><td className="px-4 py-3"><StatusBadge status={a.status} /></td><td className="px-4 py-3">{canManage ? <Button variant="secondary" onClick={() => startEdit(a)}>{t('common.edit')}</Button> : null}</td></tr>)}</tbody></table></div>}
  </section>;
}
export default ArtisansPage;
