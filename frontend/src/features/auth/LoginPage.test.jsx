// @vitest-environment jsdom
/**
 * LoginPage: email/phone + password, show/hide, glass role listbox, validation
 * feedback, translated auth/network errors, loading state that ignores repeat
 * clicks, rate-limit message, language switch. `useAuth` is mocked; the server
 * remains the authority and the role value sent is the unchanged role code.
 */
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from 'i18next';
import '../../i18n/index.js';
import { TEMP_BYPASS_BACKEND_AUTH } from '../../api/auth.js';
import { LoginPage, landingPath, loginErrorKey } from './LoginPage.jsx';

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
  fireEvent.change(screen.getByLabelText(t('login.identifier')), { target: { value: identifier } });
  fireEvent.change(screen.getByLabelText(t('login.password')), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: t('login.submit') }));
}

/** Pick a role through the custom listbox (mouse path). */
function chooseRole(code) {
  fireEvent.click(screen.getByLabelText(t('login.role')));
  fireEvent.click(screen.getByRole('option', { name: t(`roles.${code}`) }));
}

test('renders identifier + password, show/hide toggle, role listbox and language switch', () => {
  renderLogin();
  const id = screen.getByLabelText(t('login.identifier'));
  expect(id.getAttribute('autocomplete')).toBe('username');
  expect(id.getAttribute('inputmode')).toBe('email');
  const passwordInput = screen.getByLabelText(t('login.password'));
  expect(passwordInput.type).toBe('password');
  fireEvent.click(screen.getByRole('button', { name: t('login.showPassword') }));
  expect(passwordInput.type).toBe('text');
  expect(screen.getByRole('button', { name: t('login.hidePassword') })).toBeTruthy();
  expect(screen.getByRole('radiogroup', { name: t('app.language') })).toBeTruthy();
  // Role shows the translated name, never the raw code.
  expect(screen.getByLabelText(t('login.role')).textContent).toContain(t('roles.ADMIN'));
  expect(screen.queryByText(/forgot/i)).toBeNull(); // no reset endpoint → no link
});

test('role listbox keyboard: ArrowDown opens, arrows move, Enter selects, Esc closes', () => {
  renderLogin();
  const trigger = screen.getByLabelText(t('login.role'));
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  const list = screen.getByRole('listbox');
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(list, { key: 'ArrowDown' });
  fireEvent.keyDown(list, { key: 'Enter' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(trigger.textContent).toContain(t('roles.MANAGER'));
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(trigger.textContent).toContain(t('roles.MANAGER'));
});

test('client validation feedback: required fields + invalid identifier; no server call', async () => {
  renderLogin();
  fireEvent.click(screen.getByRole('button', { name: t('login.submit') }));
  await waitFor(() => expect(screen.getAllByText(t('login.errorRequired')).length).toBe(2));
  expect(auth.login).not.toHaveBeenCalled();

  if (!TEMP_BYPASS_BACKEND_AUTH) {
    fireEvent.change(screen.getByLabelText(t('login.identifier')), { target: { value: 'not-an-identifier' } });
    fireEvent.change(screen.getByLabelText(t('login.password')), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: t('login.submit') }));
    await waitFor(() => expect(screen.getByText(t('auth.invalidIdentifier'))).toBeTruthy());
    expect(auth.login).not.toHaveBeenCalled();
  }
});

test('accepts email or phone identifiers; sends the role code; spinner ignores repeat clicks', async () => {
  let resolveLogin;
  auth.login.mockReturnValue(new Promise((resolve) => { resolveLogin = resolve; }));
  renderLogin();
  chooseRole('MANAGER');
  fillAndSubmit('manager@erp.demo', 'password123');

  await waitFor(() => expect(auth.login).toHaveBeenCalledWith('manager@erp.demo', 'password123', 'MANAGER'));
  const busy = screen.getByRole('button', { name: t('login.submitting') });
  expect(busy.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(busy);
  fireEvent.click(busy);
  expect(auth.login).toHaveBeenCalledTimes(1); // repeat clicks ignored
  resolveLogin({});
  await waitFor(() => expect(screen.getByRole('button', { name: t('login.submit') })).toBeTruthy());

  chooseRole('ARTISAN');
  fillAndSubmit('9000030001', 'password123');
  await waitFor(() => expect(auth.login).toHaveBeenCalledWith('9000030001', 'password123', 'ARTISAN'));
});

test('translated errors: 401 → invalid details, 429 → rate limit, no response → network; never server text', async () => {
  auth.login.mockRejectedValueOnce({ response: { status: 401, data: { error: { message: 'Invalid identifier or password' } } } });
  renderLogin();
  fillAndSubmit('manager@erp.demo', 'wrong-password');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(t('login.errorInvalid')));
  expect(screen.queryByText(/Invalid identifier or password/)).toBeNull();

  auth.login.mockRejectedValueOnce({ response: { status: 429 } });
  fillAndSubmit('manager@erp.demo', 'wrong-password');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(t('auth.rateLimited')));

  auth.login.mockRejectedValueOnce(new Error('Network Error'));
  fillAndSubmit('manager@erp.demo', 'password123');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(t('login.errorNetwork')));
});

test('loginErrorKey maps role mismatch and 5xx', () => {
  expect(loginErrorKey({ response: { status: 403, data: { error: { message: 'Role mismatch' } } } })).toBe('auth.roleMismatch');
  expect(loginErrorKey({ response: { status: 503 } })).toBe('login.errorNetwork');
  expect(loginErrorKey({ response: { status: 401 } })).toBe('login.errorInvalid');
});

test('after login, the root and the removed Home page land on the dashboard; deep links are kept', () => {
  expect(landingPath(undefined)).toBe('/dashboard');
  expect(landingPath('/')).toBe('/dashboard');
  expect(landingPath('/home')).toBe('/dashboard');
  expect(landingPath('/orders/42')).toBe('/orders/42');
});
