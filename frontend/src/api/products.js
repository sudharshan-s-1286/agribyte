/** Products + versioned BOM API. */
import { apiClient } from './client.js';

export async function listProducts(params = {}) { const res = await apiClient.get('/products', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getProduct(id) { const res = await apiClient.get(`/products/${id}`); return res.data.data; }
export async function createProduct(body) { const res = await apiClient.post('/products', body); return res.data.data; }
export async function getActiveBom(productId) { const res = await apiClient.get(`/products/${productId}/bom`); return res.data.data; }
export async function updateBom(productId, lines) { const res = await apiClient.put(`/products/${productId}/bom`, { lines }); return res.data.data; }
export async function calculateBom(productId, qty) { const res = await apiClient.get(`/products/${productId}/bom/calculate`, { params: { qty } }); return res.data.data; }
