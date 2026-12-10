/**
 * Centralized error handler. Safe responses: no stack traces, no secrets, no
 * raw driver internals in production. Logs with request id (scrubbed).
 */
import { scrubSecrets, logger } from '../../config/logger.js';
import { AppError } from './AppError.js';

/** Keys that must never appear in error `details`. */
const SENSITIVE_DETAIL_KEY_RE =
  /pass(word)?|passwordhash|password_hash|hash|token|jwt|secret|key|credential|auth(orization)?|otp|pin/i;

/**
 * Recursively scrub secrets from error `details`. Strings are scrubbed;
 * sensitive keys are dropped. Never echoes raw internals. Bounded depth/size.
 * @param {unknown} value
 * @param {number} [depth]
 * @returns {unknown}
 */
function sanitizeDetails(value, depth = 0) {
  if (value === null || value === undefined) return value ?? null;
  if (depth > 4) return '[truncated]';
  if (typeof value === 'string') return scrubSecrets(value).slice(0, 500);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeDetails(item, depth + 1));
  if (typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_DETAIL_KEY_RE.test(k)) continue;
      out[k] = sanitizeDetails(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

function isProduction() {
  return (process.env.NODE_ENV ?? 'development') === 'production';
}

/**
 * @param {unknown} err
 * @returns {{status:number, code:string, message:string, details?:unknown}}
 */
export function mapError(err) {
  if (err instanceof AppError) {
    return {
      status: err.httpStatus,
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }

  // Zod
  if (err && typeof err === 'object' && err.name === 'ZodError') {
    const issues = /** @type {{issues?: unknown[]}} */ (err).issues ?? [];
    return {
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: issues,
    };
  }

  // Mongoose CastError (e.g. bad ObjectId reaching a query)
  if (err && typeof err === 'object' && err.name === 'CastError') {
    return { status: 422, code: 'VALIDATION_ERROR', message: 'Malformed identifier or value' };
  }

  // MongoDB duplicate key
  if (err && typeof err === 'object' && /** @type {{code?: number}} */ (err).code === 11000) {
    return { status: 409, code: 'DUPLICATE', message: 'A record with this unique value already exists' };
  }

  // JWT (should normally be converted inside `authenticate`, but map anyway)
  if (err && typeof err === 'object') {
    const name = /** @type {{name?: string}} */ (err).name;
    if (name === 'JsonWebTokenError' || name === 'TokenExpiredError' || name === 'NotBeforeError') {
      return { status: 401, code: 'UNAUTHENTICATED', message: 'Invalid or expired authentication token' };
    }
  }

  // MongoDB / body-parser syntax errors
  if (err && typeof err === 'object' && err.name === 'SyntaxError' && /** @type {{status?: number}} */ (err).status === 400) {
    return { status: 400, code: 'VALIDATION_ERROR', message: 'Malformed request body' };
  }
  if (err && typeof err === 'object' && /** @type {{type?: string}} */ (err).type === 'entity.too.large') {
    return { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large (limit 100 KB)' };
  }

  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: isProduction() ? 'Internal server error' : 'Internal server error',
  };
}

/**
 * @param {unknown} err
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} _next
 */
export function errorHandler(err, req, res, _next) {
  const mapped = mapError(err);
  const requestId = req.id ?? req.headers['x-request-id'] ?? undefined;

  logger.error(
    {
      requestId,
      method: req.method,
      url: typeof req.originalUrl === 'string' ? scrubSecrets(req.originalUrl) : req.originalUrl,
      errName: err instanceof Error ? err.name : typeof err,
      errMessage: scrubSecrets(err instanceof Error ? err.message : String(err)),
      code: mapped.code,
      status: mapped.status,
      // stack only in non-production logs, never in responses
      ...(isProduction() ? {} : { stack: err instanceof Error ? scrubSecrets(err.stack ?? '') : undefined }),
    },
    'request error',
  );

  /** @type {{success:false, error:{code:string,message:string,details?:unknown}}} */
  const body = {
    success: false,
    error: { code: mapped.code, message: scrubSecrets(mapped.message) },
  };
  if (mapped.details !== undefined && mapped.code !== 'INTERNAL_ERROR') body.error.details = sanitizeDetails(mapped.details);

  res.status(mapped.status).json(body);
}

/** 404 handler for unknown routes. */
export function notFound(req, res) {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Resource not found' },
  });
}
