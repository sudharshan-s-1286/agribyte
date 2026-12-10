/**
 * Structured logging (Pino, JSON). Request ids are attached by the
 * `requestId` middleware. Secrets are redacted. Passwords, password hashes,
 * JWTs, Authorization headers, JWT_SECRET / AI_INTERNAL_KEY /
 * SEED_DEFAULT_PASSWORD values are never logged.
 */
import { pino } from 'pino';

const level = process.env.LOG_LEVEL ?? 'info';

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers["x-internal-key"]',
  'req.headers["x-api-key"]',
  'headers.authorization',
  'headers["x-internal-key"]',
  'password',
  'currentPassword',
  'newPassword',
  'tempPassword',
  'temporaryPassword',
  'passwordHash',
  'password_hash',
  'token',
  'accessToken',
  'jwt',
  'secret',
  'JWT_SECRET',
  'AI_INTERNAL_KEY',
  'SEED_DEFAULT_PASSWORD',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.tempPassword',
  '*.passwordHash',
  '*.password_hash',
  '*.token',
  '*.secret',
  '*.jwt',
];

export const logger = pino({
  name: 'agribyte-api',
  level: level === 'silent' ? 'silent' : level,
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  // Never serialize huge bodies or secrets.
  serializers: { err: pino.stdSerializers.err },
  base: { service: 'agribyte-api' },
});

/**
 * Scrub secrets that can appear inside error message strings (e.g. MongoDB
 * duplicate-key errors echo key values; driver errors can echo connection
 * strings with credentials). Safe to call on any string.
 * @param {unknown} message
 * @returns {string}
 */
export function scrubSecrets(message) {
  if (typeof message !== 'string') return String(message ?? '');
  return message
    .replace(/(mongodb(?:\+srv)?:\/\/)([^@\s]+)@/gi, '$1[REDACTED]@')
    .replace(/(password["'\s:=]+)[^\s"',;]+/gi, '$1[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9\-._]+/g, '[REDACTED_JWT]');
}

export default logger;
