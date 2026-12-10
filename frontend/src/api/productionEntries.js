/** Production entries + verification API (M5). */
import { apiClient } from './client.js';

export async function listEntries(params = {}) { const res = await apiClient.get('/production-entries', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function createEntry(body) { const res = await apiClient.post('/production-entries', body); return res.data.data; }
export async function verifyEntry(id, verifiedQty) { const res = await apiClient.post(`/production-entries/${id}/verify`, verifiedQty ? { verifiedQty } : {}); return res.data.data; }
export async function verifyEntriesBulk(ids) { const res = await apiClient.post('/production-entries/verify-bulk', { ids }); return res.data.data; }
export async function rejectEntry(id, reason) { const res = await apiClient.post(`/production-entries/${id}/reject`, { reason }); return res.data.data; }
