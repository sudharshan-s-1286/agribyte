/**
 * Health service. Reports real application + database + transaction status.
 * Never reports healthy DB when none exists. No secrets. Exact missing
 * configuration when MongoDB isn't configured.
 */
import { databaseStatus, db } from '../../config/db.js';
import { scrubSecrets } from '../../config/logger.js';

export const APP_NAME = 'agribyte';
export const APP_VERSION = '0.1.0';

const AI_DEEP_CHECK_TIMEOUT_MS = 25_000; // longer only for `?deep=1` wake-up

/**
 * `?deep=1`: wake + ping the optional FastAPI `GET /health`. Never throws;
 * reports truthfully; no secrets. AI outage never affects ERP health.
 * @returns {Promise<{requested: true, ok: boolean, status?: number, serviceStatus?: string|null, error?: string}>}
 */
async function checkAiService() {
  const rawBase = process.env.AI_SERVICE_URL?.trim() || 'http://localhost:8000';
  let healthUrl;
  try {
    healthUrl = `${rawBase.replace(/\/+$/, '')}/health`;
    new URL(healthUrl); // validate
  } catch {
    return { requested: true, ok: false, error: 'AI_SERVICE_URL must be a valid URL.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_DEEP_CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(healthUrl, { headers: { Accept: 'application/json' }, signal: controller.signal });
    let serviceStatus = null;
    try {
      const body = await res.json();
      serviceStatus = typeof body?.status === 'string' ? body.status : null;
    } catch {
      /* body not JSON; status code is enough */
    }
    return { requested: true, ok: res.ok, status: res.status, serviceStatus };
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    const message = aborted ? 'timed out' : err instanceof Error ? err.message : String(err);
    return { requested: true, ok: false, error: scrubSecrets(message).slice(0, 300) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {{deep?: boolean}} [options]
 * @returns {Promise<object>}
 */
export async function getHealth(options = {}) {
  const database = databaseStatus();
  const environment = process.env.NODE_ENV ?? 'development';

  // If DB just became connected (e.g. tests) and no probe has run, run once.
  // (Doesn't invent support; `checkTransactionSupport` would set the flag.)
  const transactionsSupported = Boolean(db.transactionsSupported);

  const status = database.connected ? 'ok' : 'degraded';

  return {
    status, // application + overall status
    applicationStatus: 'ok', // the API process itself is up
    app: APP_NAME,
    name: APP_NAME,
    version: APP_VERSION,
    environment,
    database,
    transactionsSupported,
    transactions: {
      supported: transactionsSupported,
      probeResult: Boolean(db.transactionsProbeResult),
      mode: db.transactionsMode,
      lastCheckedAt: db.lastProbeAt,
      error: db.transactionsProbeError,
    },
    // What the operator must provide right now.
    missingConfiguration: database.missingConfiguration,
    timestamp: new Date().toISOString(),
    // `?deep=1` optional AI-service ping. Never affects ERP `status`.
    ...(options.deep ? { deepCheck: { aiService: await checkAiService() } } : {}),
  };
}
