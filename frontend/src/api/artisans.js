/** Artisan roster API (M5). */
import { apiClient } from './client.js';

export async function listArtisans(params = {}) { const res = await apiClient.get('/artisans', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function getArtisan(id) { const res = await apiClient.get(`/artisans/${id}`); return res.data.data; }
export async function createArtisan(body) { const res = await apiClient.post('/artisans', body); return res.data.data; }
export async function updateArtisan(id, patch) { const res = await apiClient.patch(`/artisans/${id}`, patch); return res.data.data; }
