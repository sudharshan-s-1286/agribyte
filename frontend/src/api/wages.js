/** Wage rates, preview, generation, and wage entries API (M6). */
import { apiClient } from './client.js';

export async function listWageRates(params = {}) {
  const res = await apiClient.get('/wage-rates', { params });
  return { items: res.data.data ?? [], meta: res.data.meta ?? {} };
}

export async function createWageRate(body) {
  const res = await apiClient.post('/wage-rates', body);
  return res.data.data;
}

export async function previewWages(params = {}) {
  const res = await apiClient.get('/wages/preview', { params });
  return res.data.data ?? { lines: [], totalPaise: 0 };
}

export async function runWages(body) {
  const res = await apiClient.post('/wages/run', body);
  return res.data.data;
}

export async function listWages(params = {}) {
  const res = await apiClient.get('/wages', { params });
  return { items: res.data.data ?? [], meta: res.data.meta ?? {} };
}
