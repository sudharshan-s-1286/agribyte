/** Purchase orders API (M4). */
import { apiClient } from './client.js';

export async function listPurchaseOrders(params = {}) { const res = await apiClient.get('/purchase-orders', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getPurchaseOrder(id) { const res = await apiClient.get(`/purchase-orders/${id}`); return res.data.data; }
export async function createPurchaseOrder(body) { const res = await apiClient.post('/purchase-orders', body); return res.data.data; }
export async function receivePurchaseOrder(id, body, idempotencyKey) { const res = await apiClient.post(`/purchase-orders/${id}/receive`, body, { headers: { 'Idempotency-Key': idempotencyKey } }); return { ...res.data.data, meta: res.data.meta }; }
export async function cancelPurchaseOrder(id, reason) { const res = await apiClient.post(`/purchase-orders/${id}/cancel`, { reason }); return res.data.data; }
