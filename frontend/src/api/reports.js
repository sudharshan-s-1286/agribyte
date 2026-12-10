/** Three MVP reports API (M7). */
import { apiClient } from './client.js';

export async function getInventoryStatusReport(params = {}) {
  const res = await apiClient.get('/reports/inventory-status', { params });
  return res.data.data;
}

export async function getProductionSummaryReport(params = {}) {
  const res = await apiClient.get('/reports/production-summary', { params });
  return res.data.data;
}

export async function getWagePaymentStatementReport(params = {}) {
  const res = await apiClient.get('/reports/wage-payment-statement', { params });
  return res.data.data;
}
