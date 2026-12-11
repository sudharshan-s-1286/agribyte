/** Thin AI controller. */
import * as aiService from './ai.service.js';

export async function inventoryRecommendation(req, res) {
  const data = await aiService.getInventoryRecommendation(req.body.orderId, {
    requestId: req.id ?? req.requestId ?? null,
  });
  res.json({ success: true, data });
}

export async function getTools(req, res) {
  res.json({ success: true, data: aiService.listToolsForRole(req.user.role) });
}

export async function ask(req, res) {
  res.json({ success: true, data: await aiService.askAssistant(req.body.question, req.user.role) });
}

export async function chatbotAsk(req, res) {
  const data = await aiService.askVishwaChatbot(req.body.question, {
    authorization: req.headers.authorization,
  });
  res.json({ success: true, data });
}
