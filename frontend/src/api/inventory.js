/** Append-only inventory movement ledger (M4 read-only). */
import { apiClient } from './client.js';

export async function listMovements(params = {}) { const res = await apiClient.get('/inventory/movements', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
