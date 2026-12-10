/** Attendance API (M5). */
import { apiClient } from './client.js';

export async function listAttendance(params = {}) { const res = await apiClient.get('/attendance', { params }); return { items: res.data.data ?? [], meta: res.data.meta ?? {} }; }
export async function markAttendanceBulk(body) { const res = await apiClient.post('/attendance/bulk', body); return res.data.data; }
