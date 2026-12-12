/**
 * Settings — every role.
 * - Appearance (accent, glass frost) and Motion (reduce motion, sidebar
 *   Open/Dock, intro replay) are client-side preferences that apply live and
 *   persist (PreferencesProvider → localStorage).
 * - Profile is read-only: the API only lets users change their own language.
 * - Language uses the existing `PATCH /auth/me`; Security uses the existing
 *   `POST /auth/change-password` (min 8 characters, server-validated).
 */
import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { changePassword } from '../../api/auth.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { ACCENTS, usePreferences } from '../../theme/PreferencesProvider.jsx';
import { useLanguageSwitch } from '../../app/UserMenu.jsx';
import { useBreakpoint } from '../../lib/hooks.js';
import { setCustomizeOpen } from '../../app/sidebarLayout.js';
import { formatDateIN } from '../../lib/format.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/Button.jsx';
import { Avatar, GlassCard, KeyChip } from '../../components/glass/Glass.jsx';
import { Segmented, Slider, Swatches, Toggle } from '../../components/glass/Controls.jsx';

const PASSWORD_MIN = 8; // matches backend changePassword validation

function SettingsCard({ id, title, subtitle, className = '', delay = 0, children }) {
  return (
    <GlassCard as="section" delay={delay} aria-labelledby={id} className={['p-6 sm:p-8', className].join(' ')}>
      <header className="border-b border-white/45 pb-5">
        <h2 id={id} className="card-title">{title}</h2>
        {subtitle ? <p className="card-subtitle mt-1">{subtitle}</p> : null}
      </header>
      <div className="divide-y divide-white/45">{children}</div>
    </GlassCard>
  );
}

function Row({ title, hint, children, stack = false }) {
  return (
    <div className={['flex gap-4 py-5 last:pb-0', stack ? 'flex-col' : 'flex-col sm:flex-row sm:items-center sm:justify-between'].join(' ')}>
      <div className="min-w-0">
        <p className="text-[16px] font-semibold text-ink">{title}</p>
        {hint ? <div className="mt-1 text-sm text-ink-2">{hint}</div> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function ReadOnlyField({ label, value }) {
  const { t } = useTranslation();
  const id = useId();
  const empty = value == null || String(value).trim() === '';
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <input id={id} readOnly value={empty ? t('settings.notSet') : value} className={['glass-input truncate', empty ? '!text-ink-muted' : ''].join(' ')} />
    </div>
  );
}

export function SettingsPage() {
  const { t } = useTranslation();
  const prefs = usePreferences();
  const { user, role } = useAuth();
  const { current, setLanguage } = useLanguageSwitch();
  const { isDesktop } = useBreakpoint();
  const roleName = role ? t(`roles.${role}`, { defaultValue: '' }) : '';

  return (
    <section>
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <div className="grid gap-6 xl:grid-cols-2">
        <SettingsCard id="settings-appearance" title={t('settings.appearance')} subtitle={t('settings.appearanceHint')}>
          <Row title={t('settings.accent')} hint={t('settings.accentHint')}>
            <Swatches
              label={t('settings.accent')}
              value={prefs.accent}
              onChange={prefs.setAccent}
              options={Object.entries(ACCENTS).map(([key, accent]) => ({ value: key, color: accent.swatch, label: t(accent.labelKey) }))}
            />
          </Row>
          <Row title={t('settings.frost')} hint={t('settings.frostHint', { value: prefs.frost })}>
            <div className="w-full sm:w-[240px]">
              <Slider value={prefs.frost} min={0} max={200} step={5} onChange={prefs.setFrost} label={t('settings.frost')} valueText={`${prefs.frost}%`} />
            </div>
          </Row>
        </SettingsCard>

        <SettingsCard id="settings-motion" title={t('settings.motion')} subtitle={t('settings.motionHint')} delay={0.05}>
          <Row title={t('settings.reduceMotion')} hint={prefs.systemReduceMotion ? t('settings.reduceMotionSystem') : t('settings.reduceMotionHint')}>
            <Toggle checked={prefs.reduceMotion || prefs.systemReduceMotion} disabled={prefs.systemReduceMotion} onChange={prefs.setReduceMotion} label={t('settings.reduceMotion')} />
          </Row>
          <Row title={t('settings.sidebar')} hint={isDesktop ? <span className="inline-flex flex-wrap items-center gap-1.5">{t('settings.sidebarHint')} <KeyChip>[</KeyChip></span> : t('settings.sidebarDesktopOnly')}>
            <Segmented label={t('settings.sidebar')} value={prefs.sidebar} onChange={prefs.setSidebar} options={[{ value: 'open', label: t('settings.sidebarOpen') }, { value: 'dock', label: t('settings.sidebarDock') }]} />
          </Row>
          <Row title={t('settings.sidebarPages')} hint={t('settings.sidebarPagesHint')}>
            <Button variant="secondary" onClick={() => setCustomizeOpen(true)}><SlidersHorizontal size={16} aria-hidden="true" />{t('settings.customize')}</Button>
          </Row>
          <Row title={t('settings.intro')} hint={prefs.motionReduced ? t('settings.introDisabled') : t('settings.introHint')}>
            <Button variant="secondary" onClick={prefs.replayIntro} disabled={prefs.motionReduced}><RotateCcw size={16} aria-hidden="true" />{t('settings.replay')}</Button>
          </Row>
        </SettingsCard>

        <SettingsCard id="settings-profile" title={t('settings.profile')} subtitle={t('settings.profileHint')} className="xl:col-span-2" delay={0.1}>
          <div className="flex items-center gap-5 py-5">
            <Avatar name={user?.name} size={88} ring />
            <div className="min-w-0">
              <p className="truncate text-[22px] font-semibold text-ink">{user?.name || t('settings.notSet')}</p>
              <p className="text-[15px] text-ink-2">{roleName || t('settings.notSet')}</p>
            </div>
          </div>
          <div className="py-5">
            <div className="grid gap-4 sm:grid-cols-2 min-[1100px]:grid-cols-4">
              <ReadOnlyField label={t('settings.displayName')} value={user?.name} />
              <ReadOnlyField label={t('settings.email')} value={user?.email} />
              <ReadOnlyField label={t('settings.phone')} value={user?.phone} />
              <ReadOnlyField label={t('settings.role')} value={roleName} />
            </div>
            <p className="mt-4 text-sm text-ink-2">{t('settings.profileReadOnly')}</p>
          </div>
        </SettingsCard>

        <SettingsCard id="settings-region" title={t('settings.region')} subtitle={t('settings.regionHint')} delay={0.15}>
          <Row title={t('settings.language')} hint={t('settings.languageHint')}>
            <Segmented label={t('settings.language')} value={current} onChange={setLanguage} options={[{ value: 'en', label: t('common.english') }, { value: 'ta', label: t('common.tamil') }]} />
          </Row>
          <Row title={t('settings.currency')} hint={t('settings.currencyHint')}>
            <span className="text-[15px] font-semibold text-ink">₹ INR</span>
          </Row>
          <Row title={t('settings.units')} hint={t('settings.unitsValue')}>
            <span className="text-[15px] font-semibold text-ink">kg · m · pcs</span>
          </Row>
          <Row title={t('settings.dates')} hint={t('settings.datesHint')}>
            <span className="text-[15px] font-semibold text-ink">{formatDateIN(new Date(), current)}</span>
          </Row>
        </SettingsCard>

        <PasswordCard />
      </div>
    </section>
  );
}

function PasswordCard() {
  const { t } = useTranslation();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const mutation = useMutation({ mutationFn: (body) => changePassword(body), onSuccess: () => setForm({ currentPassword: '', newPassword: '', confirm: '' }) });

  function validate(values) {
    const next = {};
    if (!values.currentPassword) next.currentPassword = t('settings.required');
    if (!values.newPassword) next.newPassword = t('settings.required');
    else if (values.newPassword.length < PASSWORD_MIN) next.newPassword = t('settings.passwordMin');
    if (!values.confirm) next.confirm = t('settings.required');
    else if (values.newPassword !== values.confirm) next.confirm = t('settings.passwordMismatch');
    return next;
  }

  function submit(event) {
    event.preventDefault();
    mutation.reset();
    const next = validate(form);
    setErrors(next);
    if (Object.keys(next).length) return;
    mutation.mutate({ currentPassword: form.currentPassword, newPassword: form.newPassword });
  }

  const field = (key, label, autoComplete) => {
    const errorId = `pw-${key}-error`;
    return (
      <div>
        <label htmlFor={`pw-${key}`} className="field-label">{label}</label>
        <input
          id={`pw-${key}`}
          type="password"
          autoComplete={autoComplete}
          className={['glass-input', errors[key] ? '!shadow-[0_0_0_2px_#C8283F]' : ''].join(' ')}
          value={form[key]}
          aria-invalid={Boolean(errors[key])}
          aria-describedby={errors[key] ? errorId : undefined}
          onChange={(e) => { const value = e.target.value; setForm((f) => ({ ...f, [key]: value })); if (errors[key]) setErrors((er) => ({ ...er, [key]: undefined })); }}
        />
        {errors[key] ? <p id={errorId} className="mt-1.5 text-sm font-medium text-[#B4233A]">{errors[key]}</p> : null}
      </div>
    );
  };

  return (
    <SettingsCard id="settings-security" title={t('settings.security')} subtitle={t('settings.securityHint')} delay={0.2}>
      <form onSubmit={submit} noValidate className="space-y-4 pt-5">
        {field('currentPassword', t('settings.currentPassword'), 'current-password')}
        <div className="grid gap-4 sm:grid-cols-2">
          {field('newPassword', t('settings.newPassword'), 'new-password')}
          {field('confirm', t('settings.confirmPassword'), 'new-password')}
        </div>
        {mutation.isError ? <p className="rounded-[16px] bg-[#FDE4E7]/85 px-4 py-2.5 text-sm text-[#8F1D2E]" role="alert">{apiErrorMessage(mutation.error)}</p> : null}
        {mutation.isSuccess ? <p className="rounded-[16px] bg-[#2EA05A]/[.16] px-4 py-2.5 text-sm text-[#16603A]" role="status">{t('settings.passwordChanged')}</p> : null}
        <div className="flex justify-end">
          <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? t('common.working') : t('settings.changePassword')}</Button>
        </div>
      </form>
    </SettingsCard>
  );
}

export default SettingsPage;
