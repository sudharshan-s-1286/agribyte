/**
 * `LoginPage`. Email/phone + password + role, show/hide password, inline field
 * validation, translated auth/network errors, "Waking the server…" notice,
 * English | தமிழ் switch. Redirects to the role home after login. The auth
 * call, the role value sent and the server's authority are unchanged; only the
 * presentation is glass (see AuthShell).
 */
import { useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/useAuth.js';
import { ROLES } from '../../app/navConfig.js';
import { TEMP_BYPASS_BACKEND_AUTH } from '../../api/auth.js';
import { isValidIdentifier } from '../../lib/validation.js';
import { AuthBanner, AuthCardHeader, AuthShell, PasswordField, RoleListbox, SubmitButton, TextField } from './AuthShell.jsx';

/** Post-login destination: where the user was headed, else the Dashboard (never the old launcher). */
export function landingPath(from) {
  return !from || from === '/' || from === '/home' ? '/dashboard' : from;
}

/** Map a failed login to a translated message key — never raw server text. */
export function loginErrorKey(err) {
  if (!err?.response) return 'login.errorNetwork'; // no response: offline, DNS, CORS, timeout
  const status = err.response.status;
  if (status === 429) return 'auth.rateLimited';
  const msg = String(err.response.data?.error?.message ?? '').toLowerCase();
  if (msg.includes('role')) return 'auth.roleMismatch';
  if (status >= 500) return 'login.errorNetwork';
  return 'login.errorInvalid'; // never reveal which check failed
}

export function LoginPage() {
  const { t } = useTranslation();
  const { login, isAuthenticated, loading: authLoading } = useAuth();
  const location = useLocation();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [selectedRole, setSelectedRole] = useState('ADMIN');
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState({}); // local validation (message keys)
  const [serverError, setServerError] = useState(''); // message key
  const [waking, setWaking] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const inFlight = useRef(false);

  if (authLoading) {
    return null; // ProtectedRoute handles; login page waits quietly
  }
  if (isAuthenticated) {
    const from = landingPath(location.state?.from?.pathname);
    return <Navigate to={from} replace />;
  }

  function validate() {
    const next = {};
    if (!identifier.trim()) next.identifier = 'login.errorRequired';
    else if (!TEMP_BYPASS_BACKEND_AUTH && !isValidIdentifier(identifier)) next.identifier = 'auth.invalidIdentifier';
    if (!password) next.password = 'login.errorRequired';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (inFlight.current) return; // repeat clicks while signing in are ignored
    setServerError('');
    if (!validate()) {
      setShakeKey((k) => k + 1);
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    // "Waking the server…" on a slow response (Render cold start).
    const wakingTimer = setTimeout(() => setWaking(true), 4000);
    try {
      await login(identifier.trim(), password, selectedRole);
      // navigate happens via isAuthenticated → Navigate; explicit fallback:
      const from = landingPath(location.state?.from?.pathname);
      window.history.replaceState(null, '', from); // no-op safeguard; Navigate handles
    } catch (err) {
      setServerError(loginErrorKey(err));
      setShakeKey((k) => k + 1);
    } finally {
      clearTimeout(wakingTimer);
      inFlight.current = false;
      setWaking(false);
      setSubmitting(false);
    }
  }

  return (
    <AuthShell shakeKey={shakeKey}>
      <AuthCardHeader title={t('login.title')} subtitle={t('login.subtitle')} />

      {waking ? <AuthBanner tone="info">{t('auth.serverWaking')}</AuthBanner> : null}
      <AuthBanner>{serverError ? t(serverError) : ''}</AuthBanner>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <TextField
          id="identifier"
          name="identifier"
          type="text"
          label={t('login.identifier')}
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={t('login.identifierPlaceholder')}
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          readOnly={submitting}
          error={errors.identifier ? t(errors.identifier) : ''}
        />

        <PasswordField
          id="password"
          label={t('login.password')}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password ? t(errors.password) : ''}
        />

        <RoleListbox id="role" label={t('login.role')} value={selectedRole} onChange={setSelectedRole} options={ROLES} disabled={submitting} />

        <SubmitButton busy={submitting} label={t('login.submit')} busyLabel={t('login.submitting')} />
      </form>

      <p className="mt-6 text-center text-[15px] text-ink-2">
        {t('login.noAccount')}{' '}
        <Link to="/signup" className="inline-flex min-h-[44px] items-center font-semibold text-[rgb(var(--accent-700))] underline-offset-4 hover:underline">
          {t('login.signUp')}
        </Link>
      </p>
    </AuthShell>
  );
}

export default LoginPage;
