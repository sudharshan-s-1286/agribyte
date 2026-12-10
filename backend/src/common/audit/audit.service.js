/**
 * Audit service. Called by **services**, not controllers. Append-only.
 * Logging failures are caught and written to pino so the business operation is
 * not lost. Snapshots are sanitized: never passwords, password hashes, JWTs,
 * secrets; changed/non-sensitive fields only.
 */
import mongoose from 'mongoose';
import { scrubSecrets, logger } from '../../config/logger.js';
import { AuditLog } from './auditLog.model.js';

/** Keys whose values must never be persisted in audit payloads. */
const SENSITIVE_KEY_RE = /pass(word)?|passwordhash|password_hash|hash|token|jwt|secret|key|credential|auth|otp|pin/i;

/**
 * Whether a key name looks secret. `mustChangePassword` is an account *flag*,
 * not a secret, even though it contains "Password".
 * @param {string} key
 */
function isSensitiveKey(key) {
  if (key === 'mustChangePassword') return false;
  return SENSITIVE_KEY_RE.test(key);
}

/** Recursively strip sensitive keys + truncate. Returns safe plain data. */
export function sanitizeAuditValue(value, depth = 0) {
  if (value === null || value === undefined) return value ?? null;
  if (depth > 4) return '[truncated]';
  if (value instanceof Date) return value.toISOString();
  if (value instanceof mongoose.Types.ObjectId) return value.toString();
  if (typeof value === 'string') return scrubSecrets(value).slice(0, 500);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeAuditValue(item, depth + 1));
  if (typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (isSensitiveKey(k)) continue;
      out[k] = sanitizeAuditValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

/**
 * @typedef {object} AuditEntry
 * @property {string|mongoose.Types.ObjectId|null} [actorId]
 * @property {string|null} [actorRole]
 * @property {string} action
 * @property {string} entityType
 * @property {string|mongoose.Types.ObjectId} entityId
 * @property {string} [summary]
 * @property {unknown} [before]
 * @property {unknown} [after]
 * @property {string|null} [requestId]
 */

/**
 * Append an audit record. `at` is server time. Never throws into the caller.
 * @param {AuditEntry} entry
 * @returns {Promise<void>}
 */
export async function log(entry) {
  try {
    const actorId =
      entry.actorId && mongoose.Types.ObjectId.isValid(String(entry.actorId)) ? entry.actorId : null;
    await AuditLog.create({
      actorId,
      actorRole: entry.actorRole ?? null,
      action: String(entry.action).slice(0, 80),
      entityType: String(entry.entityType).slice(0, 80),
      entityId: entry.entityId,
      summary: scrubSecrets(entry.summary ?? '').slice(0, 500),
      before: sanitizeAuditValue(entry.before ?? null),
      after: sanitizeAuditValue(entry.after ?? null),
      requestId: entry.requestId ? scrubSecrets(String(entry.requestId)).slice(0, 128) : null,
      at: new Date(),
    });
  } catch (err) {
    // Failures in logging are caught + logged; business operation is not lost.
    logger.error(
      {
        errName: err instanceof Error ? err.name : typeof err,
        errMessage: scrubSecrets(err instanceof Error ? err.message : String(err)),
        action: entry?.action,
        entityType: entry?.entityType,
      },
      'audit logging failed',
    );
  }
}

export const auditService = { log, sanitizeAuditValue };
export const audit = { log };
export default auditService;
