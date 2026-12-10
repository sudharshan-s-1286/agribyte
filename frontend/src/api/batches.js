/** Production batches, material issue, and assignments API (M5). */
import { apiClient } from './client.js';

export async function listBatches(params = {}) { const res = await apiClient.get('/batches', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getBatch(id) { const res = await apiClient.get(`/batches/${id}`); return res.data.data; }
export async function createBatch(body) { const res = await apiClient.post('/batches', body); return res.data.data; }
export async function issueMaterials(id, idempotencyKey) { const res = await apiClient.post(`/batches/${id}/issue-materials`, {}, { headers: { 'Idempotency-Key': idempotencyKey } }); return { ...res.data.data, meta: res.data.meta }; }
export async function listAssignments(id) { const res = await apiClient.get(`/batches/${id}/assignments`); return res.data.data ?? []; }
export async function createAssignment(id, body) { const res = await apiClient.post(`/batches/${id}/assignments`, body); return res.data.data; }
