/**
 * Rule-based inventory recommendation. Honest label: deterministic formula,
 * `isMachineLearning:false`. Prefers the FastAPI mirror; on any failure (or a
 * numeric mismatch) returns the Node calculation. When the AI numbers differ
 * from Node, Node values win and `parityMismatch:true` is reported.
 */
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { logger } from '../../config/logger.js';
import { computeMaterialPlan } from '../inventory/inventory.calc.js';
import * as ordersService from '../orders/orders.service.js';
import * as batchesService from '../production/batches.service.js';
import * as qualityService from '../quality/quality.service.js';
import * as wagesService from '../wages/wages.service.js';
import * as dashboardService from '../dashboard/dashboard.service.js';
import * as reportsService from '../reports/reports.service.js';
import {
  requestAiService,
  requestChatbotAsk,
  requestDocumentIngest,
  requestInventoryRecommendation,
  requestQualityInspect,
} from './ai.client.js';

const NUMERIC_FIELDS = ['requiredQty', 'available', 'shortage', 'projectedAfter', 'recommendedQty'];
const EPSILON = 1e-6;

function normalizeNodeItems(inputs) {
  return computeMaterialPlan(inputs, 1).map((item) => ({
    materialId: String(item.materialId),
    code: item.code,
    requiredQty: item.requiredQty,
    available: item.available,
    shortage: item.shortage,
    projectedAfter: item.projectedAfter,
    status: item.status,
    recommendedQty: item.recommendedQty,
    warnings: [],
  }));
}

function normalizeAiItems(data) {
  if (!data || !Array.isArray(data.items)) return null;
  const items = [];
  for (const item of data.items) {
    if (!item || typeof item !== 'object' || typeof item.materialId !== 'string') return null;
    const status = item.status;
    if (!['SHORTAGE', 'BELOW_REORDER', 'OK'].includes(status)) return null;
    for (const field of NUMERIC_FIELDS) {
      if (typeof item[field] !== 'number' || !Number.isFinite(item[field])) return null;
    }
    items.push({
      materialId: String(item.materialId),
      code: item.code ?? '',
      requiredQty: item.requiredQty,
      available: item.available,
      shortage: item.shortage,
      projectedAfter: item.projectedAfter,
      status,
      recommendedQty: item.recommendedQty,
      warnings: Array.isArray(item.warnings) ? item.warnings.map(String).slice(0, 10) : [],
    });
  }
  return items;
}

function sameNumbers(a, b) {
  for (const field of NUMERIC_FIELDS) {
    if (Math.abs(Number(a[field]) - Number(b[field])) > EPSILON) return false;
  }
  return a.status === b.status;
}

function parityMatches(nodeItems, aiItems) {
  if (nodeItems.length !== aiItems.length) return false;
  const aiById = new Map(aiItems.map((item) => [item.materialId, item]));
  for (const node of nodeItems) {
    const ai = aiById.get(node.materialId);
    if (!ai || !sameNumbers(node, ai)) return false;
  }
  return true;
}

/**
 * @param {string} orderId
 * @param {{requestId?:string|null}} [context]
 */
export async function getInventoryRecommendation(orderId, context = {}) {
  assertObjectId(orderId);
  let inputs;
  try {
    const result = await ordersService.getRecommendationInputs(orderId);
    inputs = result.items;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('INTERNAL_ERROR', 500, 'Unable to build recommendation inputs');
  }
  if (inputs.length === 0) throw new AppError('INVALID_STATE', 409, 'Order has no BOM material requirements');

  const nodeItems = normalizeNodeItems(inputs);
  const aiResult = await requestInventoryRecommendation({ requestId: context.requestId ?? null, orderQty: 1, items: inputs });

  if (aiResult.ok) {
    const aiItems = normalizeAiItems(aiResult.data);
    if (aiItems) {
      if (!parityMatches(nodeItems, aiItems)) {
        logger.warn({ orderId, itemCount: nodeItems.length }, 'AI inventory recommendation parity mismatch; using Node values');
        return {
          orderId,
          items: nodeItems,
          source: 'ai-service',
          method: 'RULE_BASED',
          isMachineLearning: false,
          parityMismatch: true,
          generatedAt: new Date().toISOString(),
        };
      }
      return {
        orderId,
        items: aiItems,
        source: 'ai-service',
        method: 'RULE_BASED',
        isMachineLearning: false,
        parityMismatch: false,
        generatedAt: new Date().toISOString(),
      };
    }
  }

  return {
    orderId,
    items: nodeItems,
    source: 'node-fallback',
    method: 'RULE_BASED',
    isMachineLearning: false,
    parityMismatch: false,
    fallbackReason: aiResult.ok ? 'invalid_ai_schema' : aiResult.reason,
    generatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// M7 Manufacturing Insights Assistant (non-generative, deterministic)
// ---------------------------------------------------------------------------

const STAFF_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
const ORDER_NO_RE = /\bORD-\d{4}-\d{4}\b/i;
const BATCH_NO_RE = /\bBATCH-\d{4}\b/i;

const ASSISTANT_TOOLS = [
  {
    name: 'get_dashboard_summary',
    description: 'Overview of orders, batches, low stock, attendance, and pending wages',
    roles: ['ADMIN', 'MANAGER'],
    example: 'What is the dashboard summary?',
  },
  {
    name: 'get_low_stock',
    description: 'List materials currently below reorder level',
    roles: ['ADMIN', 'MANAGER', 'STOREKEEPER'],
    example: 'Which materials are low in stock?',
  },
  {
    name: 'get_material_shortages',
    description: 'Material shortages for a specific order (e.g. ORD-2026-0001)',
    roles: ['ADMIN', 'MANAGER', 'STOREKEEPER'],
    example: 'What is short for ORD-2026-0001?',
  },
  {
    name: 'get_order_status',
    description: 'Current status of an order (e.g. ORD-2026-0001)',
    roles: STAFF_ROLES,
    example: 'What is the status of ORD-2026-0001?',
  },
  {
    name: 'get_production_progress',
    description: 'Verified progress of a production batch (e.g. BATCH-0001)',
    roles: ['ADMIN', 'MANAGER', 'SUPERVISOR'],
    example: 'What is the progress of BATCH-0001?',
  },
  {
    name: 'get_quality_summary',
    description: 'Quality inspection summary and defects (optional BATCH-0001)',
    roles: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'INSPECTOR'],
    example: 'Are there quality defects in BATCH-0001?',
  },
  {
    name: 'get_pending_wages',
    description: 'Pending artisan wage entries and total payable amount',
    roles: ['ADMIN', 'MANAGER', 'ACCOUNTANT'],
    example: 'How much wages are pending?',
  },
];

export function listToolsForRole(role) {
  const permitted = ASSISTANT_TOOLS.filter((tool) => tool.roles.includes(role));
  return {
    tools: permitted.map(({ name, description }) => ({ name, description })),
    suggestedQuestions: permitted.map((t) => t.example),
  };
}

async function runTool(toolName, { role, orderNo, batchNo }) {
  const def = ASSISTANT_TOOLS.find((t) => t.name === toolName);
  if (!def || !def.roles.includes(role)) {
    throw AppError.forbidden(`Role ${role} is not permitted to use ${toolName}`);
  }

  if (toolName === 'get_dashboard_summary') {
    const s = await dashboardService.getSummary(role, { bypassCache: true });
    return `Orders: ${s.orders?.total ?? 0} total (${s.orders?.pending ?? 0} pending, ${s.orders?.completed ?? 0} completed). Active batches: ${s.batches?.active ?? 0}. Low-stock materials: ${s.lowStockCount ?? 0}. Pending wages: ₹${((s.pendingWagesPaise ?? 0) / 100).toLocaleString('en-IN')}.`;
  }

  if (toolName === 'get_low_stock') {
    const rep = await reportsService.getInventoryStatusReport({ lowStock: 'true' });
    if (rep.items.length === 0) return 'No materials are currently below reorder level.';
    const list = rep.items.map((m) => `${m.name} (${m.code}): available ${m.available} ${m.unit} vs reorder ${m.reorderLevel} ${m.unit}`).join('; ');
    return `${rep.items.length} material(s) are low in stock: ${list}.`;
  }

  if (toolName === 'get_material_shortages') {
    if (!orderNo) return 'Please specify an order number such as ORD-2026-0001 to check material shortages.';
    const res = await ordersService.listOrders({ q: orderNo, limit: 5 });
    const order = res.items.find((o) => o.orderNo.toUpperCase() === orderNo.toUpperCase());
    if (!order) return `No order found matching ${orderNo}.`;
    const shortages = (order.materialPlan ?? []).filter((m) => Number(m.shortage ?? 0) > 0);
    if (shortages.length === 0) return `${order.orderNo} has no recorded material shortages (status: ${order.status}).`;
    const parts = shortages.map((m) => `${m.name || m.code} is short by ${m.shortage} ${m.unit}`);
    return `${order.orderNo} is short of ${shortages.length} material(s): ${parts.join(' and ')}.`;
  }

  if (toolName === 'get_order_status') {
    if (!orderNo) {
      const res = await ordersService.listOrders({ limit: 5 });
      if (res.items.length === 0) return 'No orders found in the system.';
      return `Latest orders: ${res.items.map((o) => `${o.orderNo} (${o.status})`).join(', ')}.`;
    }
    const res = await ordersService.listOrders({ q: orderNo, limit: 5 });
    const order = res.items.find((o) => o.orderNo.toUpperCase() === orderNo.toUpperCase());
    if (!order) return `No order found matching ${orderNo}.`;
    return `${order.orderNo} for ${order.customerName || 'customer'} is currently ${order.status} (total ₹${(Number(order.totalPaise ?? 0) / 100).toLocaleString('en-IN')}).`;
  }

  if (toolName === 'get_production_progress') {
    if (!batchNo) {
      const res = await batchesService.listBatches({ limit: 5 });
      if (res.items.length === 0) return 'No production batches found.';
      return `Recent batches: ${res.items.map((b) => `${b.batchNo} (${b.status})`).join(', ')}.`;
    }
    const res = await batchesService.listBatches({ q: batchNo, limit: 5 });
    const batch = res.items.find((b) => b.batchNo.toUpperCase() === batchNo.toUpperCase());
    if (!batch) return `No batch found matching ${batchNo}.`;
    const tasks = Object.entries(batch.progress?.verifiedByTask ?? {})
      .map(([k, v]) => `${k}: ${v}/${batch.plannedQty}`)
      .join(', ');
    return `${batch.batchNo} (${batch.productName}, planned ${batch.plannedQty}) is ${batch.status}. Verified by task: ${tasks || 'none yet'}.`;
  }

  if (toolName === 'get_quality_summary') {
    let batchId;
    if (batchNo) {
      const res = await batchesService.listBatches({ q: batchNo, limit: 5 });
      const batch = res.items.find((b) => b.batchNo.toUpperCase() === batchNo.toUpperCase());
      if (!batch) return `No batch found matching ${batchNo}.`;
      batchId = batch.id;
    }
    const insp = await qualityService.listInspections({ ...(batchId ? { batchId } : {}), limit: 20 });
    if (insp.items.length === 0) return batchNo ? `No quality inspections recorded for ${batchNo}.` : 'No quality inspections recorded yet.';
    const totals = insp.items.reduce(
      (acc, q) => ({
        accepted: acc.accepted + Number(q.acceptedQty ?? 0),
        rejected: acc.rejected + Number(q.rejectedQty ?? 0),
        rework: acc.rework + Number(q.reworkQty ?? 0),
        scrap: acc.scrap + Number(q.scrapQty ?? 0),
      }),
      { accepted: 0, rejected: 0, rework: 0, scrap: 0 },
    );
    return `${insp.items.length} inspection(s)${batchNo ? ` for ${batchNo}` : ''}: ${totals.accepted} accepted, ${totals.rejected} rejected (${totals.rework} rework, ${totals.scrap} scrap).`;
  }

  if (toolName === 'get_pending_wages') {
    const pending = await wagesService.listWages({ status: 'PENDING', limit: 100 });
    const totalPaise = pending.items.reduce((s, w) => s + Number(w.amountPaise ?? 0), 0);
    if (pending.items.length === 0) return 'There are no pending wages (₹0).';
    return `There are ${pending.items.length} pending wage entry(s) totaling ₹${(totalPaise / 100).toLocaleString('en-IN')}.`;
  }

  throw AppError.forbidden('Unsupported tool');
}

export async function askAssistant(question, role) {
  const q = String(question ?? '').trim();
  const lower = q.toLowerCase();
  const orderMatch = q.match(ORDER_NO_RE);
  const batchMatch = q.match(BATCH_NO_RE);
  const orderNo = orderMatch ? orderMatch[0].toUpperCase() : null;
  const batchNo = batchMatch ? batchMatch[0].toUpperCase() : null;

  const matchedTools = [];
  if (lower.includes('short')) matchedTools.push('get_material_shortages');
  if (lower.includes('low stock') || lower.includes('low-stock')) matchedTools.push('get_low_stock');
  if (lower.includes('progress')) matchedTools.push('get_production_progress');
  if (lower.includes('defect') || lower.includes('quality')) matchedTools.push('get_quality_summary');
  if (lower.includes('wage') || lower.includes('pay')) matchedTools.push('get_pending_wages');
  if (lower.includes('status') && !matchedTools.includes('get_material_shortages')) matchedTools.push('get_order_status');
  if (matchedTools.length === 0 && (lower.includes('summary') || lower.includes('dashboard'))) {
    matchedTools.push('get_dashboard_summary');
  }

  const selectedTools = [...new Set(matchedTools)].slice(0, 2);
  if (selectedTools.length === 0) {
    const { tools, suggestedQuestions } = listToolsForRole(role);
    return {
      answer: `I can only answer using approved live ERP tools (${tools.map((t) => t.name).join(', ')}). Try one of the suggested questions.`,
      toolsUsed: [],
      source: 'node-template',
      isGenerative: false,
      suggestedQuestions,
    };
  }

  const parts = [];
  for (const toolName of selectedTools) {
    parts.push(await runTool(toolName, { role, orderNo, batchNo }));
  }

  return {
    answer: parts.join(' '),
    toolsUsed: selectedTools,
    source: 'node-template',
    isGenerative: false,
  };
}

export async function askVishwaChatbot(question, { authorization } = {}) {
  const result = await requestChatbotAsk({ question, authorization });
  if (!result.ok) {
    const code = result.reason === 'timeout'
      ? 'AI_TIMEOUT'
      : (result.reason === 'not_configured' || result.reason === 'unavailable')
        ? 'AI_UNAVAILABLE'
        : 'AI_UPSTREAM_ERROR';
    throw new AppError(code, result.status ?? 502, result.message ?? 'AI chatbot request failed.');
  }
  return result.data;
}

function throwUpstream(result, label) {
  const code = result.reason === 'timeout'
    ? 'AI_TIMEOUT'
    : (result.reason === 'not_configured' || result.reason === 'unavailable')
      ? 'AI_UNAVAILABLE'
      : 'AI_UPSTREAM_ERROR';
  throw new AppError(code, result.status ?? 502, result.message ?? `${label} request failed.`);
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.bmp', '.webp']);
const DOCUMENT_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);

/**
 * Validate an uploaded file forwarded to the AI service: non-empty, within the
 * 10 MB AI-service limit, basename-only filename with an allowed extension.
 * @param {Buffer} bytes
 * @param {string} filename
 * @param {Set<string>} allowedExtensions
 * @returns {{bytes: Buffer, filename: string}}
 */
function validateUpload(bytes, filename, allowedExtensions) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw AppError.badRequest('Uploaded file is empty.');
  }
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw AppError.badRequest('Uploaded file exceeds the 10 MB size limit.');
  }
  // Clients percent-encode the name (headers must be Latin-1); decode, tolerating raw names.
  let name = String(filename ?? '');
  try {
    name = decodeURIComponent(name);
  } catch {
    // Not valid percent-encoding: keep the raw header value; extension checks below still apply.
  }
  const base = name.split(/[\\/]/).pop()?.trim() ?? '';
  const ext = base.slice(base.lastIndexOf('.')).toLowerCase();
  if (!base || base === '.' || base === '..' || base.length > 255 || !allowedExtensions.has(ext)) {
    throw AppError.badRequest(`Unsupported file type. Allowed: ${[...allowedExtensions].join(', ')}.`);
  }
  return { bytes, filename: base };
}

export async function getQualityModelStatus() {
  const result = await requestAiService({ method: 'GET', path: '/api/v1/quality/model-status' });
  if (!result.ok) throwUpstream(result, 'Fabric model status');
  return result.data;
}

export async function inspectFabricImage({ bytes, filename, contentType, confidence }) {
  const file = validateUpload(bytes, filename, IMAGE_EXTENSIONS);
  const result = await requestQualityInspect({ ...file, contentType, confidence });
  if (!result.ok) throwUpstream(result, 'Fabric inspection');
  return result.data;
}

export async function getForecastStatus() {
  const result = await requestAiService({ method: 'GET', path: '/api/v1/forecast/status' });
  if (!result.ok) throwUpstream(result, 'Forecast status');
  return result.data;
}

export async function forecastDemand(payload, { authorization } = {}) {
  const result = await requestAiService({
    method: 'POST',
    path: '/api/v1/forecast/demand',
    jsonBody: payload,
    authorization,
  });
  if (!result.ok) throwUpstream(result, 'Demand forecast');
  return result.data;
}

export async function listDocuments() {
  const result = await requestAiService({ method: 'GET', path: '/api/v1/documents' });
  if (!result.ok) throwUpstream(result, 'Document list');
  return result.data;
}

export async function ingestDocument({ bytes, filename, contentType }) {
  const file = validateUpload(bytes, filename, DOCUMENT_EXTENSIONS);
  const result = await requestDocumentIngest({ ...file, contentType });
  if (!result.ok) throwUpstream(result, 'Document ingestion');
  return result.data;
}

export default {
  getInventoryRecommendation,
  listToolsForRole,
  askAssistant,
  askVishwaChatbot,
  getQualityModelStatus,
  inspectFabricImage,
  getForecastStatus,
  forecastDemand,
  listDocuments,
  ingestDocument,
};
