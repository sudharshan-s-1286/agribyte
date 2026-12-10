/**
 * User-management API (ADMIN; MANAGER read where permitted server-side).
 * Server remains the authority; hidden UI actions are not security. Never
 * reads/writes `passwordHash`. Through `src/api` only.
 */
import { apiClient } from './client.js';

export async function listUsers() {
  const res = await apiClient.get('/users');
  return res.data.data;
}

/**
 * @param {{name: string, email?: string, phone?: string, role: string,
 *   artisanId?: string, tempPassword: string}} body
 */
export async function createUser(body) {
  const res = await apiClient.post('/users', body);
  return res.data.data;
}

/**
 * @param {string} id
 * @param {{role?: string, status?: 'ACTIVE'|'INACTIVE'}} patch
 */
export async function updateUser(id, patch) {
  const res = await apiClient.patch(`/users/${id}`, patch);
  return res.data.data;
}

/** @param {string} id @returns {Promise<{id:string,temporaryPassword:string}>} */
export async function resetPassword(id) {
  const res = await apiClient.post(`/users/${id}/reset-password`);
  return res.data.data; // temporaryPassword shown once; caller must not log it
}
