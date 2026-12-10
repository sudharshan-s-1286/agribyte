/** Raw materials API. Counters are read-only; stock changes are not exposed. */
import { apiClient } from './client.js';

export async function listMaterials(params = {}) { const res = await apiClient.get('/materials', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getMaterial(id) { const res = await apiClient.get(`/materials/${id}`); return res.data.data; }
export async function createMaterial(body) { const res = await apiClient.post('/materials', body); return res.data.data; }
export async function updateMaterial(id, patch) { const res = await apiClient.patch(`/materials/${id}`, patch); return res.data.data; }
