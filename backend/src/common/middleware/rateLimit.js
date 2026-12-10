/**
 * Rate limiting (express-rate-limit). In-memory store; resets on restart —
 * acceptable for the hackathon. Per-IP. Login: 10 per 15 min. General API:
 * 300 per 15 min. `app.set('trust proxy', 1)` for Render. No incompatible
 * options; built-in `ipKeyGenerator` handles IPv4/IPv6 (checked against
 * express-rate-limit v8). No custom `name` key.
 */
import rateLimit from 'express-rate-limit';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function tooMany(req, res) {
  res.status(429).json({
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
  });
}

/**
 * @param {{windowMs?: number, limit?: number}} [options]
 */
export function createRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? FIFTEEN_MINUTES_MS,
    limit: options.limit ?? 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: tooMany,
    // default keyGenerator = client IP (IPv4 + IPv6 safe `ipKeyGenerator`)
  });
}

/** General API limiter: 300 per 15 minutes per IP. */
export function createGeneralRateLimiter() {
  return createRateLimiter({ limit: 300 });
}

/** Login limiter: 10 attempts per 15 minutes per IP. */
export function createLoginRateLimiter() {
  return createRateLimiter({ limit: 10 });
}

export default createRateLimiter;
