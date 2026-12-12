/**
 * Auth API. Through `src/api` only. Login accepts email or phone.
 * PATCH language `en` / `ta`. Change password. No secrets in logs.
 */
import { apiClient, USER_KEY } from './client.js';

/**
 * Dev-only UI mock: when `true`, any credentials "log in" locally with a fake
 * token and every real API call then fails with 401. Must stay `false`; the
 * backend `/api/auth/login` and `/api/auth/me` are live.
 */
export const TEMP_BYPASS_BACKEND_AUTH = false;

function buildMockUser(credentials = {}) {
  const identifier = credentials.identifier?.trim() || 'dev@local';
  const role = credentials.role || 'ADMIN';
  return {
    id: 'dev-user-1',
    name: identifier,
    identifier,
    role,
    artisanId: role === 'ARTISAN' ? 'dev-artisan-1' : null,
    language: 'en',
    status: 'ACTIVE',
  };
}

/**
 * @param {{identifier: string, password: string, role?: string}} credentials
 * @returns {Promise<{token: string, user: object}>}
 */
export async function login(credentials) {
  if (TEMP_BYPASS_BACKEND_AUTH) {
    return {
      token: 'dev-bypass-token',
      user: buildMockUser(credentials),
    };
  }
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
  if (TEMP_BYPASS_BACKEND_AUTH) {
    try {
      const raw = localStorage.getItem(USER_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      /* ignore storage errors */
    }
    return buildMockUser();
  }
  const res = await apiClient.get('/auth/me');
  return res.data.data;
}

/** @param {'en'|'ta'} language */
export async function updateLanguage(language) {
  if (TEMP_BYPASS_BACKEND_AUTH) {
    try {
      const raw = localStorage.getItem(USER_KEY);
      const existing = raw ? JSON.parse(raw) : buildMockUser();
      return { ...existing, language };
    } catch {
      return { ...buildMockUser(), language };
    }
  }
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
