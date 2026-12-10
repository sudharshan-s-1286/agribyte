// @vitest-environment jsdom
/**
 * `ProtectedRoute` route guards: unauthenticated → /login; role-limited →
 * /unauthorized; loading state; authenticated render. Server remains authority.
 */
import { beforeEach, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './ProtectedRoute.jsx';

let authState;
vi.mock('../auth/useAuth.js', () => ({
  useAuth: () => authState,
}));

function renderWithRouter(ui, initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/login" element={<div>login-page</div>} />
        <Route path="/unauthorized" element={<div>unauthorized-page</div>} />
        <Route
          path="/"
          element={
            <ProtectedRoute roles={undefined} {...(ui.props ?? {})}>
              {ui.children ?? <div>protected-content</div>}
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  authState = { isAuthenticated: false, user: null, loading: false };
});

test('unauthenticated users are redirected to /login', () => {
  renderWithRouter({});
  expect(screen.getByText('login-page')).toBeTruthy();
  expect(screen.queryByText('protected-content')).toBeNull();
});

test('authenticated users see protected content', () => {
  authState = { isAuthenticated: true, user: { role: 'MANAGER' }, loading: false };
  renderWithRouter({});
  expect(screen.getByText('protected-content')).toBeTruthy();
});

test('role-limited routes redirect disallowed roles to /unauthorized', () => {
  authState = { isAuthenticated: true, user: { role: 'ARTISAN' }, loading: false };
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/unauthorized" element={<div>unauthorized-page</div>} />
        <Route
          path="/"
          element={
            <ProtectedRoute roles={['ADMIN', 'MANAGER']}>
              <div>protected-content</div>
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText('unauthorized-page')).toBeTruthy();
});

test('role-limited routes allow listed roles', () => {
  authState = { isAuthenticated: true, user: { role: 'MANAGER' }, loading: false };
  render(
    <MemoryRouter>
      <ProtectedRoute roles={['ADMIN', 'MANAGER']}>
        <div>protected-content</div>
      </ProtectedRoute>
    </MemoryRouter>,
  );
  expect(screen.getByText('protected-content')).toBeTruthy();
});

test('loading shows AuthLoadingState, no premature redirect', () => {
  authState = { isAuthenticated: false, user: null, loading: true };
  render(
    <MemoryRouter>
      <ProtectedRoute>
        <div>protected-content</div>
      </ProtectedRoute>
    </MemoryRouter>,
  );
  expect(screen.queryByText('protected-content')).toBeNull();
  expect(screen.queryByText('login-page')).toBeNull();
});
