/**
 * MongoDB query-injection sanitization (documented safe alternative to
 * `express-mongo-sanitize`, avoiding version incompatibility on Express 4).
 *
 * Recursively removes object keys that begin with `$` or contain `.` from
 * request body / query / params. Combined with Zod `.strict()` schemas,
 * `mongoose.set('sanitizeFilter', true)`, and never passing raw client objects
 * into filters/updates, operator injection (`{"$ne": null}` etc.) cannot reach
 * MongoDB. Non-plain values (Date, ObjectId, Buffer…) are left untouched.
 * @returns {import('express').RequestHandler}
 */
export function mongoSanitize() {
  return (req, _res, next) => {
    if (req.body) req.body = sanitizeValue(req.body);
    if (req.params) req.params = sanitizeValue(req.params);
    // req.query is a getter in Express 4; reassign safely.
    try {
      const sanitizedQuery = sanitizeValue(req.query ?? {});
      Object.defineProperty(req, 'query', { value: sanitizedQuery, writable: true, configurable: true });
    } catch {
      // Some adapters make req.query read-only; mutating in place instead.
      sanitizeInPlace(req.query);
    }
    next();
  };
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isUnsafeKey(key) {
  return key.startsWith('$') || key.includes('.');
}

/**
 * @param {unknown} value
 * @returns {unknown}
 */
export function sanitizeValue(value) {
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item));
  if (!isPlainObject(value)) return value;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (isUnsafeKey(key)) continue; // drop, don't rename
    out[key] = sanitizeValue(val);
  }
  return out;
}

function sanitizeInPlace(value) {
  if (Array.isArray(value)) {
    for (const item of value) sanitizeInPlace(item);
    return;
  }
  if (!isPlainObject(value)) return;
  for (const key of Object.keys(value)) {
    if (isUnsafeKey(key)) {
      delete value[key];
    } else {
      sanitizeInPlace(value[key]);
    }
  }
}

export default mongoSanitize;
