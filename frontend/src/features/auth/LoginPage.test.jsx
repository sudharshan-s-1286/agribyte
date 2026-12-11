// @vitest-environment jsdom
/**
 * LoginPage: email/phone + password, show/hide, validation feedback, generic
 * login error, loading state, rate-limit message, responsive + language shell.
 * `useAuth` is mocked; server remains authority.
 */
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from 'i18next';
import '../../i18n/index.js';
import { LoginPage } from './LoginPage.jsx';

let auth;
vi.mock('../../auth/useAuth.js', () => ({
  useAuth: () => auth,
}));

function renderLogin() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
}

/** @param {string} key */
function t(key) {
  return i18n.t(key);
}

beforeEach(() => {
  auth = {
    login: vi.fn().mockResolvedValue({}),
    isAuthenticated: false,
    loading: false,
  };
});

function fillAndSubmit(identifier, password) {
  fireEvent.change(screen.getByLabelText(t('auth.identifier')), { target: { value: identifier } });
  fireEvent.change(screen.getByLabelText(t('auth.password')), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: t('common.login') }));
}

test('renders identifier + password, show/hide toggle, language toggle; responsive classes', () => {
  const { container } = renderLogin();
  expect(screen.getByLabelText(t('auth.identifier'))).toBeTruthy();
  const passwordInput = screen.getByLabelText(t('auth.password'));
  expect(passwordInput.type).toBe('password');
  const showButton = screen.getByRole('button', { name: t('auth.showPassword') });
  fireEvent.click(showButton);
  expect(passwordInput.type).toBe('text');
  expect(screen.getByRole('button', { name: t('auth.hidePassword') })).toBeTruthy();
  expect(container.querySelector('.w-full.max-w-md')).toBeTruthy();
  expect(screen.getByLabelText(t('app.language'))).toBeTruthy(); // language toggle
});

test('client validation feedback: required fields + invalid identifier; no server call', async () => {
  renderLogin();
  fireEvent.click(screen.getByRole('button', { name: t('common.login') }));
  await waitFor(() => expect(screen.getByText(t('auth.requiredIdentifier'))).toBeTruthy());
  expect(screen.getByText(t('auth.requiredPassword'))).toBeTruthy();
  expect(auth.login).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText(t('auth.identifier')), { target: { value: 'not-an-identifier' } });
  fireEvent.change(screen.getByLabelText(t('auth.password')), { target: { value: 'x' } });
  fireEvent.click(screen.getByRole('button', { name: t('common.login') }));
  await waitFor(() => expect(screen.getByText(t('auth.invalidIdentifier'))).toBeTruthy());
  expect(auth.login).not.toHaveBeenCalled();
});

test('accepts email or phone identifiers; calls auth.login; shows loading while submitting', async () => {
  let resolveLogin;
  auth.login.mockReturnValue(new Promise((resolve) => { resolveLogin = resolve; }));
  renderLogin();
  fireEvent.change(screen.getByLabelText(t('auth.role')), { target: { value: 'MANAGER' } });
  fillAndSubmit('manager@erp.demo', 'password123');

  await waitFor(() => expect(auth.login).toHaveBeenCalledWith('manager@erp.demo', 'password123', 'MANAGER'));
  // loading state on submit button + disabled
  expect(screen.getByRole('button', { name: t('common.loading') })).toBeTruthy();
  expect(screen.getByRole('button', { name: t('common.loading') }).disabled).toBe(true);
  resolveLogin({});
  await waitFor(() => expect(screen.getByRole('button', { name: t('common.login') })).toBeTruthy());

  fireEvent.change(screen.getByLabelText(t('auth.role')), { target: { value: 'ARTISAN' } });
  fireEvent.change(screen.getByLabelText(t('auth.identifier')), { target: { value: '9000030001' } });
  fireEvent.change(screen.getByLabelText(t('auth.password')), { target: { value: 'password123' } });
  fireEvent.click(screen.getByRole('button', { name: t('common.login') }));
  await waitFor(() => expect(auth.login).toHaveBeenCalledWith('9000030001', 'password123', 'ARTISAN'));
});

test('generic login error on rejection; no server internals; rate-limit message on 429', async () => {
  auth.login.mockRejectedValueOnce({ response: { status: 401, data: { error: { message: 'Invalid identifier or password' } } } });
  renderLogin();
  fillAndSubmit('manager@erp.demo', 'wrong-password');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(t('auth.genericError')));

  auth.login.mockRejectedValueOnce({ response: { status: 429 } });
  fillAndSubmit('manager@erp.demo', 'wrong-password');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(t('auth.rateLimited')));
});
