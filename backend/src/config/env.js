/**
 * Environment configuration. Everything is validated with Zod at boot.
 * Fail-fast in production; in development/test, MongoDB + JWT can be absent
 * (health reports exactly what is missing; an ephemeral in-memory dev JWT
 * secret is generated). No secrets are printed.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  JWT_EXPIRES_IN_DEFAULT,
  JWT_SECRET_MIN_LENGTH,
} from './constants.js';

const NODE_ENVS = ['development', 'test', 'production'];

/** @returns {string[]} */
function parseCorsOrigins(raw) {
  const list = String(raw ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  for (const origin of list) {
    if (origin === '*' || origin.includes('*')) {
      throw new Error('CORS_ORIGINS must not contain a wildcard "*". List exact origins.');
    }
    try {
      const url = new URL(origin);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error(`CORS origin "${origin}" must use http:// or https://`);
      }
      if (url.pathname !== '/' && url.pathname !== '') {
        throw new Error(`CORS origin "${origin}" must be an origin only (no path).`);
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('CORS')) throw err;
      throw new Error(`CORS origin "${origin}" is not a valid URL origin.`);
    }
  }
  return list;
}

const rawEnvSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    NODE_ENV: z.enum(NODE_ENVS).default('development'),
    MONGODB_URI: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    JWT_SECRET: z
      .string()
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    JWT_EXPIRES_IN: z.string().trim().min(1).default(JWT_EXPIRES_IN_DEFAULT),
    CORS_ORIGINS: z.string().optional(),
    USE_TRANSACTIONS: z.enum(['auto', 'on', 'off']).default('auto'),
    LOG_LEVEL: z.string().trim().min(1).default('info'),
    SEED_DEFAULT_PASSWORD: z
      .string()
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    AI_SERVICE_URL: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    AI_INTERNAL_KEY: z
      .string()
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    AI_TIMEOUT_MS: z.coerce.number().int().min(1).max(30000).default(3000),
    AI_CHATBOT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).optional(),
  });

/** @typedef {z.infer<typeof rawEnvSchema>} RawEnv */

function formatZodIssues(error) {
  return error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

/** Load backend/.env if present (does not override existing env vars). */
export function loadDotEnv() {
  if (typeof process.loadEnvFile !== 'function') return;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const backendRoot = path.resolve(here, '../..');
  const candidates = [path.resolve(process.cwd(), '.env'), path.resolve(backendRoot, '.env')];
  const seen = new Set();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (!existsSync(candidate)) continue;
    try {
      process.loadEnvFile(candidate);
      return; // first .env found wins; existing env vars are not overridden
    } catch (err) {
      // Malformed .env must not fail silently, but must not leak contents.
      const safeMessage = err instanceof Error ? err.message : String(err);
      console.error(`[env] could not load ${candidate}: ${safeMessage.replace(/=.*/, '=[REDACTED]')}`);
      return;
    }
  }
}

/** @returns {string} */
function resolveJwtSecret(secret, nodeEnv) {
  if (secret) {
    if (Buffer.byteLength(secret, 'utf8') < JWT_SECRET_MIN_LENGTH) {
      throw new Error(
        `JWT_SECRET must be at least ${JWT_SECRET_MIN_LENGTH} random bytes (characters). ` +
          'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64\'))"',
      );
    }
    return secret;
  }
  if (nodeEnv === 'production') {
    throw new Error('JWT_SECRET is required in production. Set a value of at least 32 random bytes.');
  }
  // Development/test convenience: ephemeral secret, never printed. Tokens
  // invalidate on restart. NOT acceptable in production.
  return randomBytes(32).toString('hex');
}

/** @typedef {ReturnType<typeof parseEnv>} Env */

/**
 * @param {NodeJS.ProcessEnv} source
 * @returns {object}
 */
export function parseEnv(source = process.env) {
    const parsed = rawEnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${formatZodIssues(parsed.error)}`);
  }

  const base = parsed.data;
  const nodeEnv = base.NODE_ENV;

  // CORS
  let corsOriginsRaw = base.CORS_ORIGINS;
  if (corsOriginsRaw === undefined || corsOriginsRaw.trim() === '') {
    if (nodeEnv === 'production') {
      throw new Error('CORS_ORIGINS is required in production. List exact origin(s), no wildcard.');
    }
    corsOriginsRaw =
      nodeEnv === 'test' ? 'http://localhost:5173' : 'http://localhost:5173,http://localhost:3000,http://localhost:5000';
  }
  const CORS_ORIGINS = parseCorsOrigins(corsOriginsRaw);

  // Production-required secrets
  const MONGODB_URI = base.MONGODB_URI;
  if (nodeEnv === 'production' && !MONGODB_URI) {
    throw new Error('MONGODB_URI is required in production. Set your MongoDB Atlas connection string.');
  }
  if (MONGODB_URI && !/^mongodb(\+srv)?:\/\//.test(MONGODB_URI)) {
    throw new Error('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }

  const JWT_SECRET = resolveJwtSecret(base.JWT_SECRET, nodeEnv);

  const AI_SERVICE_URL = base.AI_SERVICE_URL ?? 'http://localhost:8000';
  try {
    new URL(AI_SERVICE_URL);
  } catch {
    throw new Error('AI_SERVICE_URL must be a valid URL.');
  }

  return {
    PORT: base.PORT,
    NODE_ENV: nodeEnv,
    MONGODB_URI,
    JWT_SECRET,
    JWT_EXPIRES_IN: base.JWT_EXPIRES_IN,
    CORS_ORIGINS,
    USE_TRANSACTIONS: base.USE_TRANSACTIONS,
    LOG_LEVEL: base.LOG_LEVEL,
    SEED_DEFAULT_PASSWORD: base.SEED_DEFAULT_PASSWORD,
    AI_SERVICE_URL,
    AI_INTERNAL_KEY: base.AI_INTERNAL_KEY,
    AI_TIMEOUT_MS: base.AI_TIMEOUT_MS,
    AI_CHATBOT_TIMEOUT_MS: base.AI_CHATBOT_TIMEOUT_MS,
  };
}

let cachedEnv = null;

/**
 * Validated environment (cached per process). Throws a clear, secret-free
 * error describing which variables are missing or invalid.
 * @returns {ReturnType<typeof parseEnv>}
 */
export function getEnv() {
  if (cachedEnv) return cachedEnv;
  loadDotEnv();
  try {
    cachedEnv = parseEnv(process.env);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Safe: messages we throw contain no secret values.
    throw new Error(message.replace(/^Invalid environment configuration: /, 'Invalid environment configuration: '));
  }
  return cachedEnv;
}

/** Test helper. */
export function resetEnvCache() {
  cachedEnv = null;
}

/** Whether production checks are active. */
export function isProduction() {
  return (process.env.NODE_ENV ?? 'development') === 'production';
}

/** Currently missing configuration relevant to database connectivity. */
export function missingDatabaseConfiguration() {
  const missing = [];
  let env;
  try {
    env = getEnv();
  } catch {
    env = null;
  }
  if (!env?.MONGODB_URI && !process.env.MONGODB_URI) missing.push('MONGODB_URI');
  return missing;
}
