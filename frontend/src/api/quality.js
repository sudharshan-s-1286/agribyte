/** Quality inspections API (M6). */
import { apiClient } from './client.js';

export async function getQualityQueue(params = {}) {
  const res = await apiClient.get('/quality/queue', { params });
  return { items: res.data.data ?? [], meta: res.data.meta ?? {} };
}

export async function listInspections(params = {}) {
  const res = await apiClient.get('/inspections', { params });
  return { items: res.data.data ?? [], meta: res.data.meta ?? {} };
}

export async function createInspection(batchId, body, idempotencyKey) {
  const res = await apiClient.post(`/batches/${batchId}/inspections`, body, {
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return { ...res.data.data, meta: res.data.meta };
}
