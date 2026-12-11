/**
 * `SignupPage`. Public registration with requested role. Account stays `PENDING`
 * until approved by an authenticated `ADMIN`. Preserves LoginPage design.
 */
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/useAuth.js';
import { ROLES } from '../../app/navConfig.js';
import * as authApi from '../../api/auth.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button } from '../../components/Button.jsx';
import { changeAppLanguage } from '../../i18n/index.js';
import { isValidIdentifier } from '../../lib/validation.js';

export function SignupPage() {
  const { t, i18n } = useTranslation();
  const { isAuthenticated, loading: authLoading } = useAuth();

  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState('ARTISAN');
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  if (authLoading) return null;
  if (isAuthenticated) return <Navigate to="/" replace />;

  function validate() {
    const next = {};
    if (!name.trim()) next.name = t('auth.requiredName');
    if (!identifier.trim()) next.identifier = t('auth.requiredIdentifier');
    else if (!isValidIdentifier(identifier)) next.identifier = t('auth.invalidIdentifier');
    if (!password || password.length < 8) next.password = t('auth.passwordMinLength');
    if (password !== confirmPassword) next.confirmPassword = t('auth.passwordMismatch');
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function onSubmit(event) {
    event.preventDefault();
    setServerError('');
    setSuccessMessage('');
    if (!validate()) return;

    setSubmitting(true);
    try {
      await authApi.register({
        name: name.trim(),
        identifier: identifier.trim(),
        password,
        confirmPassword,
        role,
      });
      setSuccessMessage(t('auth.signupSuccess'));
      setName('');
      setIdentifier('');
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setServerError(apiErrorMessage(err, t('auth.signupError')));
    } finally {
      setSubmitting(false);
    }
  }

  const currentLang = i18n.language?.startsWith('ta') ? 'ta' : 'en';

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="mb-6 text-center">
          <p className="text-2xl font-bold tracking-tight text-brand-700">{t('app.name')}</p>
          <h1 className="mt-3 text-xl font-semibold text-slate-900">{t('auth.signupTitle')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('auth.signupSubtitle')}</p>
        </div>

        {successMessage ? (
          <div className="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800" role="status">
            {successMessage}
          </div>
        ) : null}

        {serverError ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {serverError}
          </div>
        ) : null}

        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="signup-name" className="text-sm font-medium text-slate-800">{t('m2.fields.name')}</label>
            <input
              id="signup-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
              className="min-h-tap rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            />
            {errors.name ? <p className="text-xs font-medium text-red-600" role="alert">{errors.name}</p> : null}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="signup-identifier" className="text-sm font-medium text-slate-800">{t('auth.identifier')}</label>
            <input
              id="signup-identifier"
              type="text"
              placeholder={t('auth.identifierPlaceholder')}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              disabled={submitting}
              className="min-h-tap rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            />
            {errors.identifier ? <p className="text-xs font-medium text-red-600" role="alert">{errors.identifier}</p> : null}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="signup-role" className="text-sm font-medium text-slate-800">{t('auth.role')}</label>
            <select
              id="signup-role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              disabled={submitting}
              className="min-h-tap rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="signup-password" className="text-sm font-medium text-slate-800">{t('auth.password')}</label>
            <input
              id="signup-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              className="min-h-tap rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            />
            {errors.password ? <p className="text-xs font-medium text-red-600" role="alert">{errors.password}</p> : null}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="signup-confirm" className="text-sm font-medium text-slate-800">{t('auth.confirmPassword')}</label>
            <input
              id="signup-confirm"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={submitting}
              className="min-h-tap rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            />
            {errors.confirmPassword ? <p className="text-xs font-medium text-red-600" role="alert">{errors.confirmPassword}</p> : null}
          </div>

          <Button type="submit" disabled={submitting} className="w-full">
            {submitting ? t('common.loading') : t('auth.signupSubmit')}
          </Button>
        </form>

        <p className="mt-4 text-center text-sm text-slate-600">
          {t('auth.haveAccount')}{' '}
          <Link to="/login" className="font-semibold text-brand-700 hover:underline">
            {t('common.login')}
          </Link>
        </p>

        <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
          <label htmlFor="signup-language" className="text-slate-600">{t('app.language')}</label>
          <select
            id="signup-language"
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
export default SignupPage;
