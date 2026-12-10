/** Customers API. All frontend communication through `src/api`. */
import { apiClient } from './client.js';

export async function listCustomers(params = {}) { const res = await apiClient.get('/customers', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getCustomer(id) { const res = await apiClient.get(`/customers/${id}`); return res.data.data; }
export async function createCustomer(body) { const res = await apiClient.post('/customers', body); return res.data.data; }
export async function updateCustomer(id, patch) { const res = await apiClient.patch(`/customers/${id}`, patch); return res.data.data; }
