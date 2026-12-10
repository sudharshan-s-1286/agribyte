/** Suppliers API. */
import { apiClient } from './client.js';

export async function listSuppliers(params = {}) { const res = await apiClient.get('/suppliers', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function createSupplier(body) { const res = await apiClient.post('/suppliers', body); return res.data.data; }
export async function updateSupplier(id, patch) { const res = await apiClient.patch(`/suppliers/${id}`, patch); return res.data.data; }
