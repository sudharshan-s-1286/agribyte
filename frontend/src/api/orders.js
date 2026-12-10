/** Orders API. */
import { apiClient } from './client.js';

export async function listOrders(params = {}) { const res = await apiClient.get('/orders', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getOrder(id) { const res = await apiClient.get(`/orders/${id}`); return res.data.data; }
export async function createOrder(body) { const res = await apiClient.post('/orders', body); return res.data.data; }
export async function updateOrder(id, patch) { const res = await apiClient.patch(`/orders/${id}`, patch); return res.data.data; }
export async function checkMaterials(id) { const res = await apiClient.post(`/orders/${id}/check-materials`, {}); return res.data.data; }
export async function confirmOrder(id, idempotencyKey) { const res = await apiClient.post(`/orders/${id}/confirm`, {}, { headers: { 'Idempotency-Key': idempotencyKey } }); return { ...res.data.data, meta: res.data.meta }; }
export async function cancelOrder(id, reason) { const res = await apiClient.post(`/orders/${id}/cancel`, { reason }); return res.data.data; }
export async function deliverOrder(id, note) { const res = await apiClient.post(`/orders/${id}/deliver`, note ? { note } : {}); return res.data.data; }
