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

export default { requestInventoryRecommendation, resetAiCircuit, aiCircuitState };
