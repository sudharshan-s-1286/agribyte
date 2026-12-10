// @vitest-environment jsdom
/**
 * `AuthProvider` + `useAuth`. Token + user persisted (localStorage); rehydrated
 * via GET /auth/me; login applies session; logout clears; 401 event clears;
 * passwordHash never persisted; no secrets logged. API mocked.
 */
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from './AuthProvider.jsx';
import { useAuth } from './useAuth.js';
import { TOKEN_KEY, USER_KEY } from '../api/client.js';

const authApi = vi.hoisted(() => ({
  login: vi.fn(),
  me: vi.fn(),
  updateLanguage: vi.fn(),
  changePassword: vi.fn(),
}));

vi.mock('../api/auth.js', () => authApi);
vi.mock('../i18n/index.js', () => ({ changeAppLanguage: vi.fn(async () => {}) }));

function Probe() {
  const { token, user, role, isAuthenticated, loading, login, logout, updateLanguage, clearSession } = useAuth();
  return (
    <div>
      <p data-testid="token">{token ?? 'none'}</p>
      <p data-testid="role">{role ?? 'none'}</p>
      <p data-testid="name">{user?.name ?? 'none'}</p>
      <p data-testid="authed">{isAuthenticated ? 'yes' : 'no'}</p>
      <p data-testid="loading">{loading ? 'yes' : 'no'}</p>
      <p data-testid="language">{user?.language ?? 'none'}</p>
      <button type="button" onClick={() => login('manager@erp.demo', 'password123')}>do-login</button>
      <button type="button" onClick={() => logout()}>do-logout</button>
      <button type="button" onClick={() => updateLanguage('ta')}>do-lang</button>
      <button type="button" onClick={() => clearSession()}>do-clear</button>
    </div>
  );
}

function renderProvider() {
  return render(
    <MemoryRouter>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  authApi.me.mockResolvedValue(null);
});

test('initial: no token → not authenticated; loading resolves; no /me call', async () => {
  renderProvider();
  await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('no'));
  expect(screen.getByTestId('authed').textContent).toBe('no');
  expect(screen.getByTestId('role').textContent).toBe('none');
  expect(authApi.me).not.toHaveBeenCalled();
});

test('rehydrate: stored token + valid /me restores session; strips passwordHash', async () => {
  localStorage.setItem(TOKEN_KEY, 'stored-jwt');
  localStorage.setItem(USER_KEY, JSON.stringify({ id: '1', name: 'Old', role: 'MANAGER' }));
  authApi.me.mockResolvedValue({
    id: '1',
    name: 'Cluster Manager',
    role: 'MANAGER',
    artisanId: null,
    language: 'ta',
    status: 'ACTIVE',
    passwordHash: 'LEAKED-HASH',
  });
  renderProvider();
  await waitFor(() => expect(screen.getByTestId('name').textContent).toBe('Cluster Manager'));
  expect(screen.getByTestId('authed').textContent).toBe('yes');
  expect(screen.getByTestId('role').textContent).toBe('MANAGER');
  expect(screen.getByTestId('token').textContent).toBe('stored-jwt');
  const persisted = localStorage.getItem(USER_KEY) ?? '';
  expect(persisted).not.toContain('passwordHash');
  expect(persisted).not.toContain('LEAKED-HASH');
});

test('rehydrate failure clears session', async () => {
  localStorage.setItem(TOKEN_KEY, 'stored-jwt');
  authApi.me.mockRejectedValue({ response: { status: 401 } });
  renderProvider();
  await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('no'));
  expect(screen.getByTestId('authed').textContent).toBe('no');
  expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
});

test('login applies session + persists token/user; no passwordHash; logout clears everything', async () => {
  authApi.login.mockResolvedValue({
    token: 'fresh-jwt',
    user: { id: '7', name: 'Cluster Manager', role: 'MANAGER', artisanId: null, language: 'en', passwordHash: 'x' },
  });
  renderProvider();
  await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('no'));

  fireEvent.click(screen.getByText('do-login'));
  await waitFor(() => expect(screen.getByTestId('authed').textContent).toBe('yes'));
  expect(screen.getByTestId('token').textContent).toBe('fresh-jwt');
  expect(screen.getByTestId('role').textContent).toBe('MANAGER');
  expect(localStorage.getItem(TOKEN_KEY)).toBe('fresh-jwt');
  const persisted = localStorage.getItem(USER_KEY) ?? '';
  expect(persisted).toContain('Cluster Manager');
  expect(persisted).not.toContain('passwordHash');

  fireEvent.click(screen.getByText('do-logout'));
  await waitFor(() => expect(screen.getByTestId('authed').textContent).toBe('no'));
  expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  expect(localStorage.getItem(USER_KEY)).toBeNull();
  expect(screen.getByTestId('name').textContent).toBe('none');
});

test('updateLanguage persists + applies; agribyte:unauthorized event clears session', async () => {
  localStorage.setItem(TOKEN_KEY, 'jwt');
  authApi.me.mockResolvedValue({ id: '1', name: 'A', role: 'ARTISAN', artisanId: 'art-1', language: 'en' });
  authApi.updateLanguage.mockResolvedValue({ id: '1', name: 'A', role: 'ARTISAN', artisanId: 'art-1', language: 'ta' });
  renderProvider();
  await waitFor(() => expect(screen.getByTestId('authed').textContent).toBe('yes'));

  fireEvent.click(screen.getByText('do-lang'));
  await waitFor(() => expect(screen.getByTestId('language').textContent).toBe('ta'));
  expect(authApi.updateLanguage).toHaveBeenCalledWith('ta');

  // auto 401 handling
  window.dispatchEvent(new CustomEvent('agribyte:unauthorized'));
  await waitFor(() => expect(screen.getByTestId('authed').textContent).toBe('no'));
  expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
});

test('useAuth throws outside provider', () => {
  function Bare() {
    useAuth();
    return null;
  }
  const err = vi.spyOn(console, 'error').mockImplementation(() => {}); // React logs render errors
  expect(() => render(<Bare />)).toThrow(/useAuth/);
  err.mockRestore();
});
