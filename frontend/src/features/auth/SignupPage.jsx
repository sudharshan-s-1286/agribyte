/**
 * `SignupPage`. Public registration with requested role. Account stays `PENDING`
 * until approved by an authenticated `ADMIN`. Same glass shell as LoginPage.
 */
import { useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/useAuth.js';
import { ROLES } from '../../app/navConfig.js';
import * as authApi from '../../api/auth.js';
import { apiErrorMessage } from '../../api/client.js';
import { isValidIdentifier } from '../../lib/validation.js';
import { AuthBanner, AuthCardHeader, AuthShell, PasswordField, RoleListbox, SubmitButton, TextField } from './AuthShell.jsx';

export function SignupPage() {
  const { t } = useTranslation();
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
  const [shakeKey, setShakeKey] = useState(0);
  const inFlight = useRef(false);

  if (authLoading) return null;
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  function validate() {
    const next = {};
    if (!name.trim()) next.name = t('login.errorRequired');
    if (!identifier.trim()) next.identifier = t('login.errorRequired');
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
    if (inFlight.current) return; // repeat clicks while submitting are ignored
    if (!validate()) {
      setShakeKey((k) => k + 1);
      return;
    }

    inFlight.current = true;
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
      setShakeKey((k) => k + 1);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <AuthShell shakeKey={shakeKey}>
      <AuthCardHeader title={t('auth.signupTitle')} subtitle={t('auth.signupSubtitle')} />

      <AuthBanner tone="success">{successMessage}</AuthBanner>
      <AuthBanner>{serverError}</AuthBanner>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <TextField
          id="signup-name"
          type="text"
          label={t('m2.fields.name')}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          readOnly={submitting}
          error={errors.name}
        />
        <TextField
          id="signup-identifier"
          type="text"
          label={t('login.identifier')}
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={t('login.identifierPlaceholder')}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          readOnly={submitting}
          error={errors.identifier}
        />
        <RoleListbox id="signup-role" label={t('login.role')} value={role} onChange={setRole} options={ROLES} disabled={submitting} />
        <PasswordField
          id="signup-password"
          label={t('login.password')}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
        />
        <PasswordField
          id="signup-confirm"
          label={t('auth.confirmPassword')}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          error={errors.confirmPassword}
        />
        <SubmitButton busy={submitting} label={t('auth.signupSubmit')} busyLabel={t('common.loading')} />
      </form>

      <p className="mt-6 text-center text-[15px] text-ink-2">
        {t('auth.haveAccount')}{' '}
        <Link to="/login" className="inline-flex min-h-[44px] items-center font-semibold text-[rgb(var(--accent-700))] underline-offset-4 hover:underline">
          {t('login.submit')}
        </Link>
      </p>
    </AuthShell>
  );
}

export default SignupPage;
