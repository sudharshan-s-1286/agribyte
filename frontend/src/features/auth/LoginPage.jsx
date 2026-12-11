/**
 * `LoginPage`. Email/phone + password, show/hide, loading, validation feedback,
 * generic login error, responsive mobile, language toggle, "Waking the
 * server…". Redirects to role home after login. Server remains authority.
 */
import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/useAuth.js';
import { ROLES } from '../../app/navConfig.js';
import { Button } from '../../components/Button.jsx';
import { changeAppLanguage } from '../../i18n/index.js';
import { apiErrorMessage } from '../../api/client.js';
import { isValidIdentifier } from '../../lib/validation.js';

export function LoginPage() {
  const { t, i18n } = useTranslation();
  const { login, isAuthenticated, loading: authLoading } = useAuth();
  const location = useLocation();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [selectedRole, setSelectedRole] = useState('ADMIN');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState({}); // local validation
  const [serverError, setServerError] = useState(''); // generic
  const [waking, setWaking] = useState(false);

  if (authLoading) {
    return null; // ProtectedRoute handles; login page waits quietly
  }
  if (isAuthenticated) {
    const from = location.state?.from?.pathname ?? '/';
    return <Navigate to={from} replace />;
  }

  function validate() {
    const next = {};
    if (!identifier.trim()) next.identifier = t('auth.requiredIdentifier');
    else if (!isValidIdentifier(identifier)) next.identifier = t('auth.invalidIdentifier');
    if (!password) next.password = t('auth.requiredPassword');
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function onSubmit(event) {
    event.preventDefault();
    setServerError('');
    if (!validate()) return;

    setSubmitting(true);
    // "Waking the server…" on a slow response (Render cold start).
    const wakingTimer = setTimeout(() => setWaking(true), 4000);
    try {
      await login(identifier.trim(), password, selectedRole);
      // navigate happens via isAuthenticated → Navigate; explicit fallback:
      const from = location.state?.from?.pathname ?? '/';
      window.history.replaceState(null, '', from); // no-op safeguard; Navigate handles
    } catch (err) {
      const status = err?.response?.status;
      const msg = err?.response?.data?.error?.message ?? '';
      if (status === 429) setServerError(t('auth.rateLimited'));
      else if (msg.toLowerCase().includes('role')) setServerError(t('auth.roleMismatch'));
      else setServerError(t('auth.genericError')); // never reveal which check failed
      // Swallow a safe message hint from API only when it's our own generic auth message.
      void apiErrorMessage(err, t('auth.genericError'));
    } finally {
      clearTimeout(wakingTimer);
      setWaking(false);
      setSubmitting(false);
    }
  }

  const currentLang = i18n.language?.startsWith('ta') ? 'ta' : 'en';

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="mb-6 text-center">
          <p className="text-2xl font-bold tracking-tight text-brand-700">{t('app.name')}</p>
          <h1 className="mt-3 text-xl font-semibold text-slate-900">{t('auth.title')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('auth.subtitle')}</p>
        </div>

        {waking ? (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
            {t('auth.serverWaking')}
          </div>
        ) : null}

        {serverError ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {serverError}
          </div>
        ) : null}

        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="identifier" className="text-sm font-medium text-slate-800">
              {t('auth.identifier')}
            </label>
            <input
              id="identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              inputMode="email"
              placeholder={t('auth.identifierPlaceholder')}
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              className={[
                'min-h-tap rounded-lg border px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                errors.identifier ? 'border-red-400' : 'border-slate-300',
              ].join(' ')}
              aria-invalid={errors.identifier ? true : undefined}
              aria-describedby={errors.identifier ? 'identifier-error' : undefined}
              disabled={submitting}
            />
            {errors.identifier ? (
              <p id="identifier-error" className="text-xs font-medium text-red-600" role="alert">
                {errors.identifier}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="password" className="text-sm font-medium text-slate-800">
              {t('auth.password')}
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={[
                  'min-h-tap w-full rounded-lg border px-3 py-2 pr-20 text-base outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                  errors.password ? 'border-red-400' : 'border-slate-300',
                ].join(' ')}
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={errors.password ? 'password-error' : undefined}
                disabled={submitting}
              />
              <button
                type="button"
                onClick={() => setShowPassword((show) => !show)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-xs font-semibold text-slate-600 hover:text-slate-900"
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                tabIndex={0}
              >
                {showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
              </button>
            </div>
            {errors.password ? (
              <p id="password-error" className="text-xs font-medium text-red-600" role="alert">
                {errors.password}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="role" className="text-sm font-medium text-slate-800">
              {t('auth.role')}
            </label>
            <select
              id="role"
              name="role"
              value={selectedRole}
              onChange={(event) => setSelectedRole(event.target.value)}
              disabled={submitting}
              className="min-h-tap rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <Button type="submit" disabled={submitting} className="w-full">
            {submitting ? t('common.loading') : t('common.login')}
          </Button>
        </form>

        <p className="mt-4 text-center text-sm text-slate-600">
          {t('auth.noAccount')}{' '}
          <Link to="/signup" className="font-semibold text-brand-700 hover:underline">
            {t('auth.signupLink')}
          </Link>
        </p>

        <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
          <label htmlFor="language" className="text-slate-600">
            {t('app.language')}
          </label>
          <select
            id="language"
            className="min-h-tap rounded-lg border border-slate-300 bg-white px-2 py-1"
            value={currentLang}
            onChange={(event) => changeAppLanguage(/** @type {'en'|'ta'} */ (event.target.value))}
          >
            <option value="en">{t('common.english')}</option>
            <option value="ta">{t('common.tamil')}</option>
          </select>
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
