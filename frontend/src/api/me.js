/** Artisan self-service (`/me`) API. Identity is always the token's artisanId. */
import { apiClient } from './client.js';

export async function getMyAssignments(params = {}) { const res = await apiClient.get('/me/assignments', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getMyAttendance(params = {}) { const res = await apiClient.get('/me/attendance', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getMyEntries(params = {}) { const res = await apiClient.get('/me/entries', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getMyWages(params = {}) { const res = await apiClient.get('/me/wages', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getMyPayments(params = {}) { const res = await apiClient.get('/me/payments', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
