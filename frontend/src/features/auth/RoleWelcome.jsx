/** Role-specific welcome page. No fake business dashboard. */
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/useAuth.js';
import { welcomeForRole } from '../../app/navConfig.js';

export function RoleWelcome() {
  const { t } = useTranslation();
  const { user, role } = useAuth();
  const welcome = welcomeForRole(role);

  return (
    <section className="mx-auto max-w-3xl">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-medium uppercase tracking-wide text-brand-600">
          {role ?? '—'}
        </p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">{t(welcome.titleKey)}</h1>
        <p className="mt-2 text-slate-600">{t('welcome.hello', { name: user?.name ?? '' })}</p>
        <p className="mt-1 text-sm text-slate-500">{t('welcome.subtitle')}</p>

        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm text-slate-600">{t('welcome.upcomingBody')}</p>
        </div>

        <dl className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3">
            <dt className="text-xs uppercase tracking-wide text-slate-500">{t('welcome.role')}</dt>
            <dd className="mt-1 text-sm font-medium text-slate-800">{role}</dd>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <dt className="text-xs uppercase tracking-wide text-slate-500">{t('app.language')}</dt>
            <dd className="mt-1 text-sm font-medium text-slate-800">{user?.language ?? 'en'}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

export default RoleWelcome;
