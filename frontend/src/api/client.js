/**
 * Single Axios instance. **All frontend API communication goes through `src/api`.**
 * Base URL from `VITE_API_URL`. Bearer JWT attached on every request.
 * Token persisted in localStorage (blueprint choice); never any API secrets.
 * 401 responses clear auth and emit `agribyte:unauthorized`. No secrets logged.
 */
import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api';
export const TOKEN_KEY = 'agribyte.token';
export const USER_KEY = 'agribyte.user';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null; // storage unavailable (e.g. privacy mode); in-memory still works
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable; in-memory state still applies */
  }
}

export function clearStoredAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    /* ignore storage errors */
  }
}

/** @type {import('axios').AxiosInstance} */
export const apiClient = axios.create({
  baseURL: API_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const requestUrl = String(error?.config?.url ?? '');
    const isLoginAttempt = requestUrl.includes('/auth/login');
    if (status === 401 && !isLoginAttempt) {
      clearStoredAuth();
      try {
        window.dispatchEvent(new CustomEvent('agribyte:unauthorized'));
      } catch {
        /* non-browser env */
      }
    }
    // Never log request/response bodies (could contain secrets); callers show safe messages.
    return Promise.reject(error);
  },
);

/**
 * Safe message extraction from an API error; never surfaces raw internals.
 * @param {unknown} error
 * @param {string} [fallback]
 */
export function apiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const data = /** @type {{response?: {data?: {error?: {message?: string}, message?: string}}}} */ (error)?.response
    ?.data;
  const message = data?.error?.message ?? data?.message;
  if (typeof message === 'string' && message.length > 0 && message.length < 300) return message;
  return fallback;
}

export default apiClient;
