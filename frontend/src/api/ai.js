/** Rule-based inventory recommendation & Insights Assistant API (M4 + M7). */
import { apiClient } from './client.js';

export async function inventoryRecommendation(orderId) { const res = await apiClient.post('/ai/inventory-recommendation', { orderId }); return res.data.data; }
export async function getAiTools() { const res = await apiClient.get('/ai/tools'); return res.data.data; }
export async function askAi(question) { const res = await apiClient.post('/ai/ask', { question }); return res.data.data; }
export async function askChatbot(question) {
  const res = await apiClient.post('/ai/chatbot', { question }, { timeout: 90000 });
  return res.data.data;
}
