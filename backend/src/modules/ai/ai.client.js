/**
 * Node client for the optional FastAPI service. Short timeout, one retry on
 * network error only, circuit breaker after 3 consecutive failures for 60 s.
 * Any failure degrades to the deterministic Node calculation (caller).
 */
import { getEnv } from '../../config/env.js';
import { logger, scrubSecrets } from '../../config/logger.js';

const FAILURE_THRESHOLD = 3;
const OPEN_MS = 60_000;

const state = { consecutiveFailures: 0, openUntil: 0 };

export function resetAiCircuit() {
  state.consecutiveFailures = 0;
  state.openUntil = 0;
}

export function aiCircuitState() {
  return { consecutiveFailures: state.consecutiveFailures, openUntil: state.openUntil, isOpen: Date.now() < state.openUntil };
}

function recordFailure() {
  state.consecutiveFailures += 1;
  if (state.consecutiveFailures >= FAILURE_THRESHOLD) {
    state.openUntil = Date.now() + OPEN_MS;
    state.consecutiveFailures = 0;
  }
}

/**
 * POST /v1/inventory/recommend. Returns `{ok:true,data}` or `{ok:false,reason}`.
 * Never throws and never logs the internal key, URL credentials, or payload.
 * @param {object} payload
 */
export async function requestInventoryRecommendation(payload) {
  const env = getEnv();
  if (!env.AI_INTERNAL_KEY) return { ok: false, reason: 'not_configured' };
  if (Date.now() < state.openUntil) return { ok: false, reason: 'circuit_open' };

  const base = String(env.AI_SERVICE_URL ?? '').replace(/\/+$/, '');
  if (!base) return { ok: false, reason: 'not_configured' };
  const url = `${base}/v1/inventory/recommend`;
  const timeoutMs = Number(env.AI_TIMEOUT_MS ?? 3000);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Internal-Key': env.AI_INTERNAL_KEY },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!response.ok) {
        recordFailure();
        return { ok: false, reason: `http_${response.status}` };
      }
      const data = await response.json();
      state.consecutiveFailures = 0;
      return { ok: true, data };
    } catch (err) {
      clearTimeout(timer);
      // Network error or timeout: retry once, then open the circuit on repeat failures.
      if (attempt === 0) continue;
      recordFailure();
      logger.warn(
        { errName: err instanceof Error ? err.name : typeof err, errMessage: scrubSecrets(err instanceof Error ? err.message : String(err)) },
        'AI inventory recommendation call failed; using Node fallback',
      );
      return { ok: false, reason: 'network_error' };
    }
  }
  return { ok: false, reason: 'network_error' };
}

/**
 * POST /api/v1/chatbot/ask on the FastAPI AI service.
 * Keeps AI_INTERNAL_KEY server-side and forwards caller Authorization header for live ERP tools.
 * @param {{ question: string, authorization?: string }} params
 */
export async function requestChatbotAsk({ question, authorization }) {
  const env = getEnv();
  const base = String(env.AI_SERVICE_URL ?? '').replace(/\/+$/, '');
  if (!base || !env.AI_INTERNAL_KEY) {
    return { ok: false, reason: 'not_configured', status: 503, message: 'AI chatbot service is not configured.' };
  }

  const url = `${base}/api/v1/chatbot/ask`;
  const rawTimeout = Number(env.AI_CHATBOT_TIMEOUT_MS ?? process.env.AI_CHATBOT_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 60000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    'Content-Type': 'application/json',
    'X-Internal-API-Key': env.AI_INTERNAL_KEY,
  };
  if (authorization) {
    headers.Authorization = authorization;
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ question }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      let detail = `AI chatbot returned status ${response.status}.`;
      try {
        const errBody = await response.json();
        if (typeof errBody?.detail === 'string' && errBody.detail.trim()) {
          detail = errBody.detail.trim();
        }
      } catch {
        // Ignore non-JSON upstream error bodies
      }
      return {
        ok: false,
        reason: 'upstream_error',
        status: response.status >= 500 ? 502 : response.status,
        message: scrubSecrets(detail),
      };
    }

    const data = await response.json();
    return { ok: true, data };
  } catch (err) {
    clearTimeout(timer);
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    logger.warn(
      { errName: err instanceof Error ? err.name : typeof err, errMessage: scrubSecrets(err instanceof Error ? err.message : String(err)) },
      'AI chatbot request failed',
    );
    return isTimeout
      ? { ok: false, reason: 'timeout', status: 504, message: 'AI chatbot timed out. Please try again.' }
      : { ok: false, reason: 'unavailable', status: 503, message: 'AI chatbot service is currently unavailable.' };
  }
}

/**
 * Shared caller for the internal-key Vishwa endpoints (quality, forecasting,
 * documents). Keeps AI_INTERNAL_KEY server-side; `authorization` (caller's JWT)
 * is forwarded only when provided, for endpoints that read live ERP data.
 * @param {{method: string, path: string, jsonBody?: object, formData?: FormData, authorization?: string}} params
 */
export async function requestAiService({ method, path, jsonBody, formData, authorization }) {
  const env = getEnv();
  const base = String(env.AI_SERVICE_URL ?? '').replace(/\/+$/, '');
  if (!base || !env.AI_INTERNAL_KEY) {
    return { ok: false, reason: 'not_configured', status: 503, message: 'AI service is not configured.' };
  }

  const rawTimeout = Number(env.AI_CHATBOT_TIMEOUT_MS ?? process.env.AI_CHATBOT_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 60000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = { 'X-Internal-API-Key': env.AI_INTERNAL_KEY };
  if (authorization) headers.Authorization = authorization;
  let body;
  if (formData) {
    body = formData; // fetch sets the multipart Content-Type with boundary
  } else if (jsonBody !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(jsonBody);
  }

  try {
    const response = await fetch(`${base}${path}`, { method, headers, body, signal: controller.signal });
    clearTimeout(timer);

    if (!response.ok) {
      let detail = `AI service returned status ${response.status}.`;
      try {
        const errBody = await response.json();
        if (typeof errBody?.detail === 'string' && errBody.detail.trim()) {
          detail = errBody.detail.trim();
        }
      } catch {
        // Ignore non-JSON upstream error bodies
      }
      return {
        ok: false,
        reason: 'upstream_error',
        status: response.status >= 500 ? 502 : response.status,
        message: scrubSecrets(detail),
      };
    }

    const data = await response.json();
    return { ok: true, data };
  } catch (err) {
    clearTimeout(timer);
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    logger.warn(
      { errName: err instanceof Error ? err.name : typeof err, errMessage: scrubSecrets(err instanceof Error ? err.message : String(err)) },
      'AI service request failed',
    );
    return isTimeout
      ? { ok: false, reason: 'timeout', status: 504, message: 'AI service timed out. Please try again.' }
      : { ok: false, reason: 'unavailable', status: 503, message: 'AI service is currently unavailable.' };
  }
}

/** @param {{bytes: Buffer, filename: string, contentType?: string, confidence?: number, authorization?: string}} params */
export function requestQualityInspect({ bytes, filename, contentType, confidence, authorization }) {
  const formData = new FormData();
  formData.append('file', new Blob([bytes], { type: contentType || 'application/octet-stream' }), filename);
  const query = confidence === undefined ? '' : `?confidence=${encodeURIComponent(String(confidence))}`;
  return requestAiService({ method: 'POST', path: `/api/v1/quality/inspect${query}`, formData, authorization });
}

/** @param {{bytes: Buffer, filename: string, contentType?: string, authorization?: string}} params */
export function requestDocumentIngest({ bytes, filename, contentType, authorization }) {
  const formData = new FormData();
  formData.append('file', new Blob([bytes], { type: contentType || 'application/octet-stream' }), filename);
  return requestAiService({ method: 'POST', path: '/api/v1/documents', formData, authorization });
}

export default {
  requestInventoryRecommendation,
  requestChatbotAsk,
  requestAiService,
  requestQualityInspect,
  requestDocumentIngest,
  resetAiCircuit,
  aiCircuitState,
};
