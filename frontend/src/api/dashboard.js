/** Dashboard summary & activity API (M7). */
import { apiClient } from './client.js';

export async function getDashboardSummary() {
  const res = await apiClient.get('/dashboard/summary');
  return res.data.data;
}

export async function getDashboardActivity() {
  const res = await apiClient.get('/dashboard/activity');
  return res.data.data ?? [];
}
