// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../../i18n/index.js';
import { SignupPage } from './SignupPage.jsx';

const authApi = vi.hoisted(() => ({ register: vi.fn() }));
vi.mock('../../api/auth.js', () => authApi);
vi.mock('../../auth/useAuth.js', () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));

function renderSignup() {
  return render(
    <MemoryRouter>
      <SignupPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authApi.register.mockResolvedValue({ user: { id: 'u1', status: 'PENDING', role: 'MANAGER' } });
});

test('SignupPage validates fields, submits requested role, and shows pending approval message', async () => {
  renderSignup();
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New User' } });
  fireEvent.change(screen.getByLabelText('Email or phone'), { target: { value: 'new@erp.demo' } });
  fireEvent.click(screen.getByLabelText('Role'));
  fireEvent.click(screen.getByRole('option', { name: 'Manager' }));
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123!' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Password123!' } });
  fireEvent.click(screen.getByRole('button', { name: 'Request account' }));

  await waitFor(() => expect(authApi.register).toHaveBeenCalledTimes(1));
  expect(authApi.register.mock.calls[0][0]).toEqual({
    name: 'New User',
    identifier: 'new@erp.demo',
    password: 'Password123!',
    confirmPassword: 'Password123!',
    role: 'MANAGER',
  });
  await waitFor(() => expect(screen.getByText('Registration submitted and pending ADMIN approval.')).toBeTruthy());
});
