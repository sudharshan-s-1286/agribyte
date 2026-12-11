/**
 * Auth API. Through `src/api` only. Login accepts email or phone.
 * PATCH language `en` / `ta`. Change password. No secrets in logs.
 */
import { apiClient } from './client.js';

/**
 * @param {{identifier: string, password: string, role?: string}} credentials
 * @returns {Promise<{token: string, user: object}>}
 */
export async function login(credentials) {
  const res = await apiClient.post('/auth/login', credentials);
  return res.data.data;
}

/**
 * Public registration (`POST /api/auth/register`). Account starts in PENDING status.
 * @param {{name: string, identifier: string, password: string, confirmPassword: string, role: string}} body
 */
export async function register(body) {
  const res = await apiClient.post('/auth/register', body);
  return res.data.data;
}

/** @returns {Promise<object>} current user from DB; never includes passwordHash */
export async function me() {
  const res = await apiClient.get('/auth/me');
  return res.data.data;
}

/** @param {'en'|'ta'} language */
export async function updateLanguage(language) {
  const res = await apiClient.patch('/auth/me', { language });
  return res.data.data;
}

/**
 * @param {{currentPassword: string, newPassword: string}} body
 */
export async function changePassword(body) {
  const res = await apiClient.post('/auth/change-password', body);
  return res.data.data;
}
