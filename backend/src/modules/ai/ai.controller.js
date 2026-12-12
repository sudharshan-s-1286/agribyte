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

export async function qualityModelStatus(req, res) {
  res.json({ success: true, data: await aiService.getQualityModelStatus() });
}

export async function qualityInspect(req, res) {
  const data = await aiService.inspectFabricImage({
    bytes: req.body,
    filename: req.headers['x-filename'],
    contentType: req.headers['content-type'],
    confidence: req.query.confidence,
  });
  res.json({ success: true, data });
}

export async function forecastStatus(req, res) {
  res.json({ success: true, data: await aiService.getForecastStatus() });
}

export async function forecastDemand(req, res) {
  const data = await aiService.forecastDemand(req.body, {
    authorization: req.headers.authorization,
  });
  res.json({ success: true, data });
}

export async function listDocuments(req, res) {
  res.json({ success: true, data: await aiService.listDocuments() });
}

export async function ingestDocument(req, res) {
  const data = await aiService.ingestDocument({
    bytes: req.body,
    filename: req.headers['x-filename'],
    contentType: req.headers['content-type'],
  });
  res.json({ success: true, data });
}
