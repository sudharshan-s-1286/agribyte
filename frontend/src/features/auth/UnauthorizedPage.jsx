/** `UnauthorizedPage`. Role not permitted (frontend convenience; server enforces). */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export function UnauthorizedPage() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700" aria-hidden="true">
          !
        </div>
        <h1 className="text-xl font-semibold text-slate-900">{t('unauthorized.title')}</h1>
        <p className="mt-2 text-sm text-slate-600">{t('unauthorized.body')}</p>
        <Link
          to="/"
          className="mt-5 inline-flex min-h-tap items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {t('unauthorized.backHome')}
        </Link>
      </div>
    </div>
  );
}

export default UnauthorizedPage;
