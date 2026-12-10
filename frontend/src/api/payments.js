/** Payments API (M6). */
import { apiClient } from './client.js';

export async function listPayments(params = {}) {
  const res = await apiClient.get('/payments', { params });
  return { items: res.data.data ?? [], meta: res.data.meta ?? {} };
}

export async function getPayment(id) {
  const res = await apiClient.get(`/payments/${id}`);
  return res.data.data;
}

export async function createPayment(body, idempotencyKey) {
  const res = await apiClient.post('/payments', body, {
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return { ...res.data.data, meta: res.data.meta };
}

export async function reconcilePayment(id) {
  const res = await apiClient.post(`/payments/${id}/reconcile`, {});
  return { ...res.data.data, meta: res.data.meta };
}
